// Statement import: saves the entries a person approved on the import screen, in one go.
// The statement itself is read in the browser (client/src/statement) and never reaches the server;
// only these rows do, and each one gets the same checks as an entry added by hand.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { rootOf } from "../utils/tree.js";
import { hasRole, ADMIN } from "./accessService.js";
import { usableAccount } from "./accountService.js";
import { categoriesFor } from "./categoryService.js";

const MAX_ROWS = 500;
const NOTE_MAX = 200;
const KINDS = ["normal", "transfer"]; // between-houses entries are added by hand

/**
 * Adds the approved rows to one account. Rows already in the account (same date, amount and direction)
 * are skipped, so importing the same statement twice adds nothing. The new entries share one ImportBatch, so
 * they show as imported and can be removed together. Returns {ok, added, skipped, importId}.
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

    // skip what is already there: each existing entry cancels one matching row
    const dates = clean.map((r) => r.date).sort();
    const existing = await db.txn.findMany({
        where: { accountId: account.id, date: { gte: new Date(dates[0]), lte: new Date(dates.at(-1)) } },
        select: { date: true, amount: true, direction: true },
    });
    const key = (date, amount, direction) => `${date}|${Number(amount).toFixed(2)}|${direction}`;
    const seen = new Map();
    for (const t of existing) {
        const k = key(t.date.toISOString().slice(0, 10), t.amount, t.direction);
        seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    const fresh = clean.filter((r) => {
        const k = key(r.date, r.amount, r.direction);
        if (!seen.get(k)) return true;
        seen.set(k, seen.get(k) - 1);
        return false;
    });

    if (!fresh.length) return { ok: true, added: 0, skipped: clean.length, importId: null };
    const source = String(body.source ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || null; // "HDFC Bank card statement"
    const batch = await db.$transaction(async (tx) => {
        const b = await tx.importBatch.create({ data: { accountId: account.id, userId: uid, source } });
        await tx.txn.createMany({
            data: fresh.map((r) => ({ ...r, accountId: account.id, date: new Date(r.date), counterOrgId: null, importId: b.id })),
        });
        return b;
    });
    return { ok: true, added: fresh.length, skipped: clean.length - fresh.length, importId: batch.id };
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
