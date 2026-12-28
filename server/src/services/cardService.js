// Credit cards: what was spent on them each month, whenever the bill was paid, with nothing counted twice.
//
// Card spending reaches the app in two ways, and a house can use either or both:
//  * purchases entered (or imported) on an account marked as a credit card, by purchase date;
//  * the bill, paid from a bank account.
// When a bill's purchases are in the app the bill is recorded as a transfer, else as an expense. The app decides which
// (coveredBy) and records it (settleBills) when a statement is imported or an entry is added, so every total in the app
// is right without anyone sorting it out by hand. A person can overrule it for one bill (Txn.billFixed).
//
// A bill paid on 30 December or on 3 January is December's spending either way, but the Overview and the Report go by
// the date money left the bank. spendingByMonth re-reads the same entries by the month of spending, for Insights only.
import { splits } from "./splitService.js";
import { db } from "../db.js";
import { fail } from "../errors.js";
import { below, rootOf } from "../utils/tree.js";
import { lastMonths, period } from "../utils/dates.js";
import { label } from "../utils/labels.js";
import { hasRole, need, seesAll, SUPER, WRITE } from "./accessService.js";
import { usableAccount } from "./accountService.js";
import { totals, visibleTo } from "./reportService.js";

const CUTOFF = 15; // a bill paid up to this day belongs to the month before
const BILLS = "Credit card bill"; // the built-in category
const BILL_CATEGORY = /\bcredit\s*cards?\b|\bcards?\s+(bill|payment|dues?)\b/i;
const BILL_NOTE = /\b(credit\s*)?card\s+(bill|dues?)\b|\bcredit\s*card\s+payment\b|\bcc\s+(bill|payment|dues?)\b/i;

const monthOf = (d) => d.toISOString().slice(0, 7);
/** "2026-12" moved by n months. */
const shift = (month, n) => {
    const d = new Date(month + "-01");
    d.setUTCMonth(d.getUTCMonth() + n);
    return monthOf(d);
};
const add = (map, key, n) => map.set(key, (map.get(key) ?? 0) + n);
const round = (n) => Math.round(n * 100) / 100;

/** The month a bill paid on this date most likely pays for. */
export const guessMonth = (date) => (date.getUTCDate() <= CUTOFF ? shift(monthOf(date), -1) : monthOf(date));
/** The month whose spending a bill pays: what the person chose, else the guess. */
export const billMonth = (t) => t.forMonth ?? guessMonth(t.date);
/** Whether an entry pays a card bill: money out of an account that is not itself a card. */
export const isBill = (t) =>
    t.direction === "out" && t.kind !== "interhouse" && !t.account.card &&
    (!!t.forMonth || BILL_CATEGORY.test(t.category ?? "") || BILL_NOTE.test(t.note ?? ""));

// ---- is a bill's money already counted, as purchases on the card? ----

const DAY = 86400e3;
const CYCLE = 50; // a bill pays for purchases made at most this many days before it
const HISTORY = 25; // the card's entries must begin this long before the bill, or its own month was never entered
const ENOUGH = 0.5; // the purchases found must come to at least this share of the bill
const ISSUERS = ["hdfc", "sbi", "icici", "axis", "kotak", "idfc", "rbl", "indusind", "yes", "amex", "american express", "citi", "hsbc", "federal", "baroda", "bob", "pnb", "canara", "union", "au", "idbi", "standard chartered", "scb", "dbs", "onecard", "karnataka", "south indian"];
const issuersIn = (text) => ISSUERS.filter((w) => new RegExp(`\\b${w}\\b`, "i").test(text ?? ""));
/** The entries worth checking with isBill. */
const MAYBE_BILL = {
    direction: "out",
    account: { card: false },
    OR: [
        { forMonth: { not: null } },
        { category: { contains: "card", mode: "insensitive" } },
        { note: { contains: "card", mode: "insensitive" } },
        { note: { contains: "cc ", mode: "insensitive" } },
        { note: { endsWith: "cc", mode: "insensitive" } },
    ],
};

const ONE_CYCLE = 31; // a payment that differs from the total due is taken to pay a statement at most this old

/** The statements imported to these cards: [{accountId, from, to, due, left}], newest first; the last import of each counts. */
async function statementsOf(cards) {
    const rows = await db.importBatch.findMany({ where: { accountId: { in: cards.map((c) => c.id) }, cardTo: { not: null } }, orderBy: { createdAt: "asc" } });
    const map = new Map();
    for (const b of rows) map.set(`${b.accountId} ${+b.cardTo}`, { accountId: b.accountId, from: +b.cardFrom, to: +b.cardTo, due: Number(b.cardDue), left: Number(b.cardDue) });
    return [...map.values()].sort((a, b) => b.to - a.to);
}

/**
 * For bills (entries with their account): Map(bill id -> {card, statement} or null when its purchases are not in the app).
 * First the statement it pays is looked for: the one whose total due is the amount paid, else, when it is clear which card
 * the bill is for, the newest one before the payment with enough still unpaid. Then the bill is covered when that
 * statement's purchases are counted, and `statement` = {from, to, due, found, missing} says what the entries in the app
 * come to and what is missing from its total. Without a statement, `card` is an estimate from the purchases around it. `family` is every org of the family. The answer is the same whoever asks. A private card only covers
 * its holder's own bills: nobody else can see its purchases. Each purchase pays for one bill only, the oldest first, so
 * every bill since the card's first purchase is worked through in order, whichever ones were asked about.
 */
async function coveredBy(bills, family) {
    const result = new Map(bills.map((t) => [t.id, null]));
    const cards = bills.length ? await db.account.findMany({ where: { orgId: { in: family }, card: true } }) : [];
    if (!cards.length) return result;
    const found = await db.txn.findMany({
        where: { accountId: { in: cards.map((c) => c.id) }, OR: [{ direction: "out", kind: { not: "transfer" } }, { direction: "in" }] },
        select: { accountId: true, date: true, amount: true, direction: true, kind: true },
        orderBy: [{ date: "asc" }, { id: "asc" }],
    });
    const entries = found.map((e) => ({ ...e, date: +e.date, amount: Number(e.amount), left: Number(e.amount) })); // left: not yet paid by a bill
    const purchases = entries.filter((e) => e.direction === "out");
    if (!purchases.length) return result;
    const start = new Map();
    for (const e of purchases) if (!start.has(e.accountId)) start.set(e.accountId, e.date);
    const statements = await statementsOf(cards);
    const within = (s, e) => e.accountId === s.accountId && e.date >= s.from && e.date <= s.to;
    const every = (
        await db.txn.findMany({
            where: { AND: [MAYBE_BILL, { kind: { not: "interhouse" }, date: { gte: new Date(purchases[0].date) }, account: { orgId: { in: family } } }] },
            include: { account: true },
            orderBy: [{ date: "asc" }, { id: "asc" }],
        })
    ).filter(isBill);
    for (const t of every) {
        const paid = +t.date, amount = Number(t.amount);
        let list = cards.filter((c) => c.sharing !== "private" || c.ownerId === t.account.ownerId);
        // the card's own statement shows this very payment arriving
        const received = list.filter((c) =>
            entries.some((e) => e.accountId === c.id && e.direction === "in" && Math.abs(e.amount - amount) < 0.01 && Math.abs(e.date - paid) <= 5 * DAY),
        );
        const named = issuersIn(t.note);
        if (received.length) list = received;
        else if (named.length) {
            // the bill names a bank: that bank's card, or one whose name does not say
            const same = list.filter((c) => issuersIn(c.name).some((w) => named.includes(w)));
            list = same.length ? same : list.filter((c) => !issuersIn(c.name).length);
        }
        const own = list.filter((c) => c.ownerId === t.account.ownerId);
        if (own.length) list = own;
        const open = statements.filter((s) => s.left > 0 && s.to <= paid && s.to >= paid - CYCLE * DAY && list.some((c) => c.id === s.accountId));
        const clear = list.length === 1 && (received.length || named.length || cards.length === 1);
        const s =
            open.find((o) => Math.abs(o.left - amount) < 1) ?? // bills are often paid rounded to the rupee
            (clear ? open.find((o) => o.to >= paid - ONE_CYCLE * DAY && o.left >= amount * ENOUGH) : undefined);
        if (s) {
            s.left = Math.max(0, s.left - amount);
            if (s.left < 1) s.left = 0;
            const bought = purchases.filter((e) => within(s, e));
            if (!bought.length) continue; // its purchases are not counted, so the bill is
            const refunds = entries.filter((e) => within(s, e) && e.direction === "in" && e.kind !== "transfer");
            const found = bought.reduce((n, e) => n + e.amount, 0) - refunds.reduce((n, e) => n + e.amount, 0);
            const missing = round(s.due - found);
            const iso = (d) => new Date(d).toISOString().slice(0, 10);
            if (result.has(t.id))
                result.set(t.id, {
                    card: list.find((c) => c.id === s.accountId),
                    statement: { from: iso(s.from), to: iso(s.to), due: s.due, found: round(found), missing: missing >= 1 ? missing : 0 },
                });
            let pay = amount;
            for (const e of bought) {
                const n = Math.min(e.left, pay);
                e.left -= n;
                pay -= n;
            }
            continue;
        }
        const unpaid = (c) => purchases.filter((e) => e.accountId === c.id && e.left > 0 && e.date <= paid && e.date >= paid - CYCLE * DAY);
        const covering = list
            .map((c) => ({ card: c, sum: unpaid(c).reduce((n, e) => n + e.left, 0) }))
            .filter(({ card, sum }) => start.get(card.id) <= paid - HISTORY * DAY && sum >= amount * ENOUGH)
            .sort((a, b) => Math.abs(a.sum - amount) - Math.abs(b.sum - amount));
        const card = covering[0]?.card ?? null;
        if (result.has(t.id)) result.set(t.id, card && { card, statement: null });
        let rest = card ? amount : 0;
        for (const e of card ? unpaid(card) : []) {
            const n = Math.min(e.left, rest);
            e.left -= n;
            rest -= n;
        }
    }
    return result;
}

const familyOf = (orgs, orgId) => below(orgs, rootOf(orgs, orgId).id);
/** What this person may know about the card behind a bill: a private card of someone else keeps its name and figures. */
const seenBy = (uid, { card, statement }) => (card.sharing !== "private" || card.ownerId === uid ? { card: card.name, statement } : { card: "a private card", statement: null });
/** The same rule as usableAccount: whether this person may change entries on the account. */
const mayEdit = (account, uid, roles) =>
    hasRole(roles, account.orgId, WRITE) &&
    (!account.ownerId || account.ownerId === uid || (account.sharing !== "private" && hasRole(roles, account.orgId, SUPER)));

/**
 * Records card bills the way they should count: a transfer when their purchases are in the app, else an expense.
 * Only bills on accounts this person may change, and none whose type someone chose. `which` is a Prisma filter on the
 * entries. Returns {covered, counted}: the bills looked at, each [{id, amount, date, card?, statement?, changed}].
 */
export async function settleBills(uid, { orgs, roles, orgId }, which) {
    const family = familyOf(orgs, orgId);
    const rows = await db.txn.findMany({
        where: { AND: [which, { direction: "out", kind: { not: "interhouse" }, billFixed: false, account: { orgId: { in: family }, card: false, OR: visibleTo(uid) } }] },
        include: { account: true },
    });
    const bills = rows.filter((t) => isBill(t) && mayEdit(t.account, uid, roles));
    const cards = await coveredBy(bills, family);
    const out = { covered: [], counted: [] };
    const change = { transfer: [], normal: [] };
    for (const t of bills) {
        const by = cards.get(t.id), kind = by ? "transfer" : "normal";
        if (t.kind !== kind) change[kind].push(t.id);
        out[by ? "covered" : "counted"].push({ id: t.id, amount: Number(t.amount), date: t.date.toISOString().slice(0, 10), changed: t.kind !== kind, ...(by ? seenBy(uid, by) : {}) });
    }
    for (const [kind, ids] of Object.entries(change))
        if (ids.length) await db.txn.updateMany({ where: { id: { in: ids }, billFixed: false }, data: { kind } });
    return out;
}

/** After entries dated from..to were added to or removed from an account: the bills they can affect. */
export const billsNear = (account, from, to) =>
    account.card
        ? { date: { gte: new Date(from), lte: new Date(+new Date(to) + CYCLE * DAY) } }
        : { accountId: account.id, date: { gte: new Date(from), lte: new Date(to) } };

/**
 * The six months ending at `month` for a set of orgs, as this user may see them, by the month of spending.
 * Returns { months: [{month, income, paid, spent, card}], categories: Map(month -> Map(category -> amount)), cardCategories, bills,
 * cardAccounts, where }. `paid` is the usual total by date; `spent` moves each bill to its own month.
 */
export async function spendingByMonth(ids, uid, month, all) {
    const keys = lastMonths(month);
    // a bill may be paid up to two months away from the month it is for, on either side
    const from = period(shift(keys[0], -2))[0];
    const range = [from, period(shift(month, 2))[1]];
    const { where } = await totals(ids, uid, range, all);
    const include = { account: { include: { owner: true } } };
    const visible = { orgId: { in: ids }, OR: visibleTo(uid) };
    const [rows, cardRows, counted, moved, cardAccounts, moves] = await Promise.all([
        db.txn.groupBy({ by: ["date", "direction", "category"], _sum: { amount: true }, where }),
        db.txn.groupBy({
            by: ["date", "category"],
            _sum: { amount: true },
            where: { AND: [where, { direction: "out", account: { card: true } }] },
        }),
        db.txn.findMany({ where: { AND: [where, MAYBE_BILL] }, include }),
        // bills recorded as transfers: left out of every total, listed so nothing goes missing unnoticed
        db.txn.findMany({
            where: { AND: [MAYBE_BILL, { kind: "transfer", account: visible, date: { gte: from, lt: range[1] } }] },
            include,
        }),
        db.account.findMany({ where: { ...visible, card: true }, select: { name: true }, orderBy: { name: "asc" } }),
        splits(where),
    ]);

    const income = new Map(), paid = new Map(), spent = new Map(), card = new Map(), purchases = new Map();
    const categories = new Map(), cardCategories = new Map();
    const addTo = (byMonth, m, category, n) => {
        if (!byMonth.has(m)) byMonth.set(m, new Map());
        add(byMonth.get(m), category || "Other", n);
    };
    for (const r of rows) {
        const m = monthOf(r.date), n = Number(r._sum.amount);
        if (r.direction === "in") { add(income, m, n); continue; }
        add(paid, m, n);
        add(spent, m, n);
        addTo(categories, m, r.category, n);
    }
    for (const r of cardRows) {
        const m = monthOf(r.date), n = Number(r._sum.amount);
        add(card, m, n);
        add(purchases, m, n);
        addTo(cardCategories, m, r.category, n);
    }
    // an order's items divide their payment between categories
    for (const x of moves) {
        addTo(categories, monthOf(x.date), x.category, x.amount);
        if (x.card) addTo(cardCategories, monthOf(x.date), x.category, x.amount);
    }
    const bills = [...counted, ...moved].filter(isBill);
    for (const t of bills) {
        if (t.kind === "transfer") continue;
        const n = Number(t.amount), was = monthOf(t.date), m = billMonth(t);
        add(spent, was, -n);
        add(spent, m, n);
        addTo(categories, was, t.category, -n);
        addTo(categories, m, BILLS, n); // one name for all of them, however each was filed
        add(card, m, n);
    }
    const at = (map, m) => round(map.get(m) ?? 0);
    return {
        months: keys.map((m) => ({ month: m, income: at(income, m), paid: at(paid, m), spent: at(spent, m), card: at(card, m), purchases: at(purchases, m) })),
        categories,
        cardCategories,
        bills: bills.sort((a, b) => b.date - a.date),
        cardAccounts: cardAccounts.map((a) => a.name),
        where,
    };
}

/** True if this user may see an entry line by line (the same rule as the Overview's list). */
export const listable = (account, uid) => account.sharing === "shared" || account.ownerId === uid;

/** The Credit cards view: spending by month, and each bill with whether its purchases are already counted. */
export async function getCards(uid, orgId, month) {
    const { orgs, roles } = await need(uid, orgId);
    const ids = below(orgs, orgId);
    const s = await spendingByMonth(ids, uid, month, seesAll(roles, orgId));
    const cards = await coveredBy(s.bills, familyOf(orgs, orgId));
    const shown = new Set(s.months.map((m) => m.month));
    const inView = s.bills.filter((t) => shown.has(billMonth(t)));
    const bills = inView
        .filter((t) => listable(t.account, uid))
        .map((t) => {
            const by = cards.get(t.id), counts = t.kind !== "transfer";
            return {
                id: t.id,
                date: t.date.toISOString().slice(0, 10),
                account: t.account.name,
                holder: t.account.owner ? label(t.account.owner) : "Joint",
                note: t.note || t.category,
                amount: Number(t.amount),
                month: billMonth(t),
                guess: guessMonth(t.date),
                counts, // recorded as an expense, not as a transfer
                ...(by ? seenBy(uid, by) : { card: null, statement: null }), // where its purchases are, and the statement it pays
                fixed: t.billFixed, // a person chose
                wrong: !t.billFixed && counts === !!by, // recorded before the app sorted these out
                canEdit: mayEdit(t.account, uid, roles),
            };
        });
    return {
        months: s.months,
        spend: [...(s.cardCategories.get(month) ?? [])].map(([name, amount]) => ({ name, amount: round(amount) })).filter((c) => c.amount > 0).sort((a, b) => b.amount - a.amount),
        cardAccounts: s.cardAccounts,
        bills,
        unlisted: inView.length - bills.length, // in the figures, but on summary-only accounts
    };
}

/** Corrects the bills on this screen that were recorded before the app sorted them out by itself. */
export async function settleShown(uid, orgId, month) {
    const { orgs, roles } = await need(uid, orgId, WRITE);
    const { bills } = await getCards(uid, orgId, month);
    const ids = bills.filter((b) => b.wrong && b.canEdit).map((b) => b.id);
    if (ids.length) await settleBills(uid, { orgs, roles, orgId }, { id: { in: ids } });
    return { ok: true, changed: ids.length };
}

/**
 * Corrects one card bill. `month` ("2026-12") is the spending it pays, null goes back to the guess; `counts` says
 * whether it is an expense (true) or not counted (false), null lets the app decide again. Needs the same permission as
 * editing the entry.
 */
export async function setBill(uid, id, body = {}) {
    const entry = await db.txn.findUnique({ where: { id }, include: { account: true } });
    if (!entry) fail(404, "Entry not found");
    const access = await usableAccount(uid, entry.accountId);
    if (!isBill(entry)) fail(400, "That entry is not a credit card bill");
    const data = {};
    if (body.month !== undefined) {
        if (body.month !== null) {
            period(body.month); // checks the format
            const paid = monthOf(entry.date);
            if (body.month < shift(paid, -2) || body.month > shift(paid, 2)) fail(400, "Pick a month within two months of the payment");
        }
        data.forMonth = body.month;
    }
    if (body.counts === null) data.billFixed = false;
    else if (body.counts !== undefined) Object.assign(data, { kind: body.counts ? "normal" : "transfer", billFixed: true });
    if (!Object.keys(data).length) fail(400, "Nothing to change");
    await db.txn.update({ where: { id }, data });
    if (body.counts === null) await settleBills(uid, access, { id });
    return { ok: true };
}
