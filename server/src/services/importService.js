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

const MAX_ROWS = 500;
const NOTE_MAX = 200;
const KINDS = ["normal", "transfer"]; // between-houses entries are added by hand
const DAY = 86400000;
const NEAR_DAYS = 3; // an alert and a statement line this many days apart can be the same money

/**
 * Adds the approved rows to one account. Rows already in the account (same date, amount and direction)
 * are skipped, so importing the same statement twice adds nothing. The new entries share one ImportBatch, so
 * they show as imported and can be removed together. With `closing` {balance, date} (the statement's closing balance,
 * for the account's holder, or anyone on a joint account) the import also anchors the account's balance: from then on
 * it is that balance plus later entries, until a later statement's closing balance. Removing the import removes that.
 * Returns {ok, added, skipped, importId, balance: {closing, date, was} | null}.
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

    // skip what is already there: each existing entry cancels one matching row (amounts as the bank shows them).
    // Entries from Gmail alerts may carry a date a few days off the statement's, so they are matched within NEAR_DAYS
    // and taken over by this import (its date and description win) rather than added twice.
    const dates = clean.map((r) => r.date).sort();
    const existing = await db.txn.findMany({
        where: {
            accountId: account.id,
            date: { gte: new Date(new Date(dates[0]).getTime() - NEAR_DAYS * DAY), lte: new Date(new Date(dates.at(-1)).getTime() + NEAR_DAYS * DAY) },
        },
        select: { id: true, date: true, amount: true, origAmount: true, direction: true, importId: true, import: { select: { email: true } } },
    });
    const key = (date, amount, direction) => `${date}|${Number(amount).toFixed(2)}|${direction}`;
    const seen = new Map();
    const emailed = []; // entries from alerts, each takes over at most one row
    for (const t of existing) {
        if (t.import?.email) {
            emailed.push(t);
            continue;
        }
        const k = key(t.date.toISOString().slice(0, 10), t.origAmount ?? t.amount, t.direction);
        seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    const adopt = []; // [entry, row]
    const fresh = clean.filter((r) => {
        const k = key(r.date, r.amount, r.direction);
        if (seen.get(k)) {
            seen.set(k, seen.get(k) - 1);
            return false;
        }
        const day = new Date(r.date).getTime();
        const near = emailed
            .filter((t) => t.direction === r.direction && Math.abs(Number(t.origAmount ?? t.amount) - Number(r.amount)) < 0.005 && Math.abs(t.date.getTime() - day) <= NEAR_DAYS * DAY)
            .sort((a, b) => Math.abs(a.date.getTime() - day) - Math.abs(b.date.getTime() - day))[0];
        if (!near) return true;
        emailed.splice(emailed.indexOf(near), 1);
        adopt.push([near, r]);
        return false;
    });

    const closing = readClosing(body.closing, account.mine);
    if (!fresh.length && !adopt.length && !closing) return { ok: true, added: 0, skipped: clean.length, matched: 0, importId: null, balance: null };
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
        const b = await tx.importBatch.create({
            data: { accountId: account.id, userId: uid, source, ...(closing ? { closing: closing.balance.toFixed(2), closingOn: new Date(closing.date) } : {}) },
        });
        if (fresh.length)
            await tx.txn.createMany({
                data: stored.map((r) => ({ ...r, accountId: account.id, date: new Date(r.date), counterOrgId: null, importId: b.id })),
            });
        // emailed entries join this import with the statement's date and description; their category stays
        for (const [t, r] of adopt) await tx.txn.update({ where: { id: t.id }, data: { importId: b.id, date: new Date(r.date), ...(r.note ? { note: r.note } : {}) } });
        const left = [...new Set(adopt.map(([t]) => t.importId))];
        if (left.length) await tx.importBatch.deleteMany({ where: { id: { in: left }, email: true, txns: { none: {} } } });
        return b;
    });
    return {
        ok: true,
        added: fresh.length,
        skipped: clean.length - fresh.length - adopt.length,
        matched: adopt.length, // entries from Gmail alerts this statement took over
        importId: batch.id,
        balance: closing ? { closing: closing.balance, date: closing.date, was } : null,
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
export async function removeImport(uid, id) {
    const batch = await db.importBatch.findUnique({ where: { id } });
    if (!batch) fail(404, "That import is already gone");
    await usableAccount(uid, batch.accountId);
    const [{ count }] = await db.$transaction([
        db.txn.deleteMany({ where: { importId: id } }),
        db.importBatch.delete({ where: { id } }),
    ]);
    return { ok: true, removed: count };
}
