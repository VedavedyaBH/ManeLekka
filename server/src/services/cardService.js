// Credit cards: what was spent on them each month, whenever the bill was paid.
//
// A card bill paid on 30 December or on 3 January is December's spending either way, but the Overview and the Report
// go by the date money left the bank, so one month can hold two bills and the next none. This service re-reads the
// same entries by the month of spending. It never changes totals: those keep going by date.
//
// Card spending comes from two places, and a house can use either:
//  * purchases entered (or imported) on an account marked as a credit card, by purchase date. The bill payment is
//    then a transfer, as the statement import suggests;
//  * a bill paid from a bank account and recorded as an expense, when nobody enters the purchases.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { below } from "../utils/tree.js";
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
const isBill = (t) =>
    t.direction === "out" && t.kind !== "interhouse" && !t.account.card &&
    (!!t.forMonth || BILL_CATEGORY.test(t.category ?? "") || BILL_NOTE.test(t.note ?? ""));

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
    const maybe = {
        direction: "out",
        account: { card: false },
        OR: [
            { forMonth: { not: null } },
            { category: { contains: "card", mode: "insensitive" } },
            { note: { contains: "card", mode: "insensitive" } },
            { note: { contains: "cc ", mode: "insensitive" } },
        ],
    };
    const include = { account: { include: { owner: true } } };
    const visible = { orgId: { in: ids }, OR: visibleTo(uid) };
    const [rows, cardRows, counted, moved, cardAccounts] = await Promise.all([
        db.txn.groupBy({ by: ["date", "direction", "category"], _sum: { amount: true }, where }),
        db.txn.groupBy({
            by: ["date", "category"],
            _sum: { amount: true },
            where: { AND: [where, { direction: "out", account: { card: true } }] },
        }),
        db.txn.findMany({ where: { AND: [where, maybe] }, include }),
        // bills recorded as transfers: left out of every total, listed so nothing goes missing unnoticed
        db.txn.findMany({
            where: { AND: [maybe, { kind: "transfer", account: visible, date: { gte: from, lt: range[1] } }] },
            include,
        }),
        db.account.findMany({ where: { ...visible, card: true }, select: { name: true }, orderBy: { name: "asc" } }),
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

/** The Credit cards view: spending by month, the bills behind it, and what looks wrong with them. */
export async function getCards(uid, orgId, month) {
    const { orgs, roles } = await need(uid, orgId);
    const ids = below(orgs, orgId);
    const s = await spendingByMonth(ids, uid, month, seesAll(roles, orgId));
    const now = s.months.at(-1);
    const shown = new Set(s.months.map((m) => m.month));
    const inView = s.bills.filter((t) => shown.has(billMonth(t)));
    const forNow = inView.filter((t) => billMonth(t) === month);
    const sum = (list) => round(list.reduce((n, t) => n + Number(t.amount), 0));
    const asExpense = forNow.filter((t) => t.kind !== "transfer");
    const asTransfer = forNow.filter((t) => t.kind === "transfer");
    return {
        months: s.months,
        spend: [...(s.cardCategories.get(month) ?? [])].map(([name, amount]) => ({ name, amount: round(amount) })).sort((a, b) => b.amount - a.amount),
        cardAccounts: s.cardAccounts,
        bills: inView
            .filter((t) => listable(t.account, uid))
            .map((t) => ({
                id: t.id,
                date: t.date.toISOString().slice(0, 10),
                account: t.account.name,
                holder: t.account.owner ? label(t.account.owner) : "Joint",
                note: t.note || t.category,
                amount: Number(t.amount),
                month: billMonth(t),
                guess: guessMonth(t.date),
                counts: t.kind !== "transfer", // recorded as an expense, not as a transfer
                canEdit:
                    hasRole(roles, t.account.orgId, WRITE) &&
                    (!t.account.ownerId || t.account.ownerId === uid || hasRole(roles, t.account.orgId, SUPER)),
            })),
        unlisted: inView.filter((t) => !listable(t.account, uid)).length, // in the figures, but on summary-only accounts
        // the bill counts as an expense and so do purchases on a card: maybe the same money twice
        twice: now.purchases > 0 && asExpense.length > 0 ? { purchases: now.purchases, bills: sum(asExpense) } : null,
        // the bill is a transfer and no purchases are entered: this spending is in no total at all
        missing: now.purchases === 0 && asTransfer.length > 0 ? sum(asTransfer) : 0,
    };
}

/**
 * Corrects a card bill. `month` ("2026-12") is the spending it pays, null goes back to the guess; `counts` says
 * whether it is an expense (true) or a transfer (false: the purchases are entered on the card). Needs the same
 * permission as editing the entry.
 */
export async function setBill(uid, id, body = {}) {
    const entry = await db.txn.findUnique({ where: { id }, include: { account: true } });
    if (!entry) fail(404, "Entry not found");
    await usableAccount(uid, entry.accountId);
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
    if (body.counts !== undefined) data.kind = body.counts ? "normal" : "transfer";
    if (!Object.keys(data).length) fail(400, "Nothing to change");
    await db.txn.update({ where: { id }, data });
    return { ok: true };
}
