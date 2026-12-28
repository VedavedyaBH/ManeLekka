// Statement import: saves the entries a person approved on the import screen, in one go.
// The statement itself is read in the browser (client/src/statement) and never reaches the server;
// only these rows do, and each one gets the same checks as an entry added by hand.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { rootOf } from "../utils/tree.js";
import { hasRole, ADMIN } from "./accessService.js";
import { usableAccount } from "./accountService.js";
import { categoriesFor } from "./categoryService.js";
import { balancesFor } from "./netWorthService.js";
import { convert, homeOf, rateOn } from "./fxService.js";
import { billsNear, settleBills } from "./cardService.js";
import { addedByOrders, matchOrders } from "./orderService.js";

const MAX_ROWS = 500;
const NOTE_MAX = 200;
const KINDS = ["normal", "transfer"]; // between-houses entries are added by hand

/**
 * Adds the approved rows to one account. Rows already in the account (same date, amount and direction)
 * are skipped, so importing the same statement twice adds nothing. The new entries share one ImportBatch, so
 * they show as imported and can be removed together. With `closing` {balance, date} (the statement's closing balance,
 * for the account's holder, or anyone on a joint account) the import also anchors the account's balance: from then on
 * it is that balance plus later entries, until a later statement's closing balance. Removing the import removes that.
 * On a card's statement `count` says what counts as the expense: "purchases" (the default) or "bill". With "bill" the
 * purchases are saved as transfers, so the bill that pays for them is counted. Importing the same statement again with
 * the other answer switches the entries an import added before (`switched`).
 * Card bills are then settled (cardService): one whose purchases are in the app is not counted again.
 * Returns {ok, orders (shop orders that found their payment), added, skipped, importId, switched, balance: {closing, date, was} | null, bills: {covered, counted}}.
 */
export async function importEntries(uid, body) {
    const { accountId, rows } = body ?? {};
    if (!Array.isArray(rows) || !rows.length) fail(400, "Pick at least one entry to add");
    if (rows.length > MAX_ROWS) fail(400, `Add up to ${MAX_ROWS} entries at a time`);
    const account = await usableAccount(uid, accountId);
    const { orgs, roles } = account;
    const canIncome = hasRole(roles, account.orgId, ADMIN);
    const allowed = await categoriesFor(rootOf(orgs, account.orgId).id);

    const clean = rows.map((r, i) => {
        const where = `Entry ${i + 1}: `;
        const direction = r?.direction;
        if (direction !== "in" && direction !== "out") fail(400, where + "choose income or expense");
        if (direction === "in" && !canIncome)
            fail(403, "Only house owners can add income. Untick the income entries and try again.");
        const amount = Math.round(Number(r.amount) * 100) / 100;
        if (!(amount > 0 && amount < 1e12)) fail(400, where + "enter an amount above zero");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date ?? "") || isNaN(new Date(r.date))) fail(400, where + "pick a date");
        const kind = r.kind ?? "normal";
        if (!KINDS.includes(kind)) fail(400, where + "choose a type");
        if (!allowed[direction].includes(r.category)) fail(400, where + "choose a category");
        const note = String(r.note ?? "").replace(/\s+/g, " ").trim().slice(0, NOTE_MAX);
        return { date: r.date, amount: amount.toFixed(2), direction, kind, category: r.category, note: note || null };
    });

    const count = account.card && ["purchases", "bill"].includes(body.count) ? body.count : null;
    if (count === "bill") for (const r of clean) if (r.direction === "out") r.kind = "transfer";

    // skip what is already there: each existing entry cancels one matching row (amounts as the bank shows them)
    const dates = clean.map((r) => r.date).sort();
    const existing = await db.txn.findMany({
        where: { accountId: account.id, date: { gte: new Date(dates[0]), lte: new Date(dates.at(-1)) } },
        select: { id: true, date: true, amount: true, origAmount: true, direction: true, kind: true, importId: true },
    });
    const key = (date, amount, direction) => `${date}|${Number(amount).toFixed(2)}|${direction}`;
    const seen = new Map();
    for (const t of existing) {
        const k = key(t.date.toISOString().slice(0, 10), t.origAmount ?? t.amount, t.direction);
        seen.set(k, [...(seen.get(k) ?? []), t]);
    }
    // expenses added from an order carry the order's date, a few days off the bank's: the same payment, so not added again
    const byOrder = await addedByOrders(account.id, dates);
    const flip = [];
    const fresh = clean.filter((r) => {
        const k = key(r.date, r.amount, r.direction);
        const old = seen.get(k)?.shift();
        if (old) byOrder.drop(old.id);
        if (!old) return !(r.direction === "out" && byOrder.take(r));
        // the other answer this time: imported purchases change sides, with the categories just chosen
        if (count && old.importId && r.direction === "out" && old.kind !== "interhouse" && old.kind !== r.kind) flip.push({ id: old.id, kind: r.kind, category: r.category });
        return false;
    });

    const closing = readClosing(body.closing, account.mine);
    // the period and total due of a card's statement; kept once, however often it is imported
    let paper = account.card && account.currency === homeOf(orgs, account.orgId) ? readCardStatement(body.statement, clean) : null;
    if (paper && !fresh.length && (await db.importBatch.findFirst({ where: { accountId: account.id, ...paper } }))) paper = null;
    if (!fresh.length && !closing && !flip.length && !paper) return { ok: true, added: 0, skipped: clean.length, importId: null, switched: 0, balance: null, bills: null };
    // what the app made the balance on the closing date, with these entries but before this statement's balance
    let was = null;
    if (closing) {
        const end = new Date(closing.date);
        const dayAfter = new Date(end.getTime() + 86400000);
        const before = (await balancesFor([account], dayAfter)).get(account.id).balance;
        const added = fresh.filter((r) => r.date <= closing.date).reduce((s, r) => s + (r.direction === "in" ? 1 : -1) * Number(r.amount), 0);
        was = Math.round((before + added) * 100) / 100;
    }
    // an account in another currency: each day's rate, looked up once per day
    const home = homeOf(orgs, account.orgId);
    const rates = new Map();
    if (account.currency !== home)
        for (const d of new Set(fresh.map((r) => r.date))) {
            const r = await rateOn(account.currency, home, d);
            if (!r) fail(502, `Could not look up ${account.currency} rates just now. Try again in a while.`);
            rates.set(d, r);
        }
    const stored = await Promise.all(
        fresh.map(async (r) => ({ ...r, ...(await convert(r.amount, account.currency, home, r.date, rates.get(r.date))) })),
    );
    const source = String(body.source ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || null; // "HDFC Bank card statement"
    const batch = await db.$transaction(async (tx) => {
        for (const { id, ...data } of flip) await tx.txn.update({ where: { id }, data });
        if (!fresh.length && !closing && !paper) return null; // only switched: no new import to undo
        const b = await tx.importBatch.create({
            data: { accountId: account.id, userId: uid, source, ...(closing ? { closing: closing.balance.toFixed(2), closingOn: new Date(closing.date) } : {}), ...paper },
        });
        if (fresh.length)
            await tx.txn.createMany({
                data: stored.map((r) => ({ ...r, accountId: account.id, date: new Date(r.date), counterOrgId: null, importId: b.id })),
            });
        return b;
    });
    // this statement's own card bills, and on a card's statement the bills that pay for these purchases
    let bills = null;
    if (fresh.length || flip.length || paper) {
        const days = [...(flip.length || paper ? clean : fresh).map((r) => r.date), ...(paper ? [paper.cardTo.toISOString().slice(0, 10)] : [])].sort();
        // the entries are saved by now, so a failure here must not look like a failed import
        bills = await settleBills(uid, account, billsNear(account, days[0], days.at(-1))).catch((e) => (console.error("card bills not settled:", e.message), null));
    }
    // shop orders that were waiting for one of these payments
    const orders = fresh.length ? await matchOrders(uid, { orgs, roles, root: rootOf(orgs, account.orgId) }).catch((e) => (console.error("orders not matched:", e.message), 0)) : 0;
    return {
        ok: true,
        orders,
        added: fresh.length,
        skipped: clean.length - fresh.length,
        importId: batch?.id ?? null,
        switched: flip.length,
        balance: closing ? { closing: closing.balance, date: closing.date, was } : null,
        bills,
    };
}

/** The statement's closing balance {balance, date}, or null when there is none or the user may not set it. */
function readClosing(c, mine) {
    if (!c || !mine) return null;
    const balance = Math.round(Number(c.balance) * 100) / 100;
    if (!Number.isFinite(balance) || Math.abs(balance) >= 1e12) fail(400, "The closing balance does not look right");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date ?? "") || isNaN(new Date(c.date))) fail(400, "The closing balance needs a date");
    return { balance, date: c.date };
}

/** Removes everything one import added. Same permission as deleting an entry in that account. */
/** Checks a card statement's {from?, to, due}: the columns to store, or null when it has none. */
function readCardStatement(s, rows) {
    if (!s) return null;
    const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d ?? "") && !isNaN(new Date(d));
    const due = Math.round(Number(s.due) * 100) / 100;
    if (!(due > 0 && due < 1e12)) fail(400, "The statement's total due does not look right");
    if (!isDate(s.to)) fail(400, "The statement needs its date");
    // its own first day, or its earliest entry when that is older (or all there is to go by)
    const from = [isDate(s.from) ? s.from : s.to, ...rows.map((r) => r.date)].sort()[0];
    if (rows.some((r) => r.date > s.to)) fail(400, "The statement date is before its last entry");
    if (new Date(s.to) - new Date(from) > 100 * 86400000) fail(400, "The statement date is too far from its entries");
    return { cardFrom: new Date(from), cardTo: new Date(s.to), cardDue: due.toFixed(2) };
}

export async function removeImport(uid, id) {
    const batch = await db.importBatch.findUnique({ where: { id } });
    if (!batch) fail(404, "That import is already gone");
    const account = await usableAccount(uid, batch.accountId);
    const span = await db.txn.aggregate({ where: { importId: id }, _min: { date: true }, _max: { date: true } });
    const [{ count }] = await db.$transaction([
        db.txn.deleteMany({ where: { importId: id } }),
        db.importBatch.delete({ where: { id } }),
    ]);
    // without its purchases, a bill counts as an expense again
    const first = span._min.date ?? batch.cardFrom, last = batch.cardTo ?? span._max.date;
    if (account.card && first) await settleBills(uid, account, billsNear(account, first, last)).catch((e) => console.error("card bills not settled:", e.message));
    return { ok: true, removed: count };
}
