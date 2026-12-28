// "Sort with AI", on the statement import and on the entries already saved (Overview): suggests a category for each
// entry, from the family's own list (built-in and custom names). It never saves anything. Only the
// descriptions (cleaned of numbers and addresses), amounts and category names are sent. The person still checks the
// list, and only what they approve is saved, by importService or txnService.recategorise.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { rootOf } from "../utils/tree.js";
import { scrub } from "../utils/scrub.js";
import { need, WRITE } from "./accessService.js";
import { aiReady, sortEntries, sortEstimate } from "./aiService.js";
import { categoriesFor } from "./categoryService.js";
import { creditUse, spendOne } from "./creditService.js";
import { isAppAdmin } from "./inviteService.js";

const MAX_ROWS = 500;

/** Whether sorting is available and, for app admins, what sorting `count` entries will cost and has cost so far. */
export async function sortInfo(uid, orgId, count) {
    const { orgs } = await need(uid, orgId, WRITE);
    if (!aiReady()) return { ready: false, cost: null };
    if (!(await isAppAdmin(uid))) return { ready: true, cost: null };
    const n = Math.min(MAX_ROWS, Math.max(0, Math.floor(Number(count)) || 0));
    return { ready: true, cost: { ...(await creditUse(rootOf(orgs, orgId).currency ?? "INR")), estimate: sortEstimate(n) } };
}

/** rows: [{direction, amount, text, original}]. Returns {categories: [name or null, one per row], used?}. */
export async function sortRows(uid, orgId, rows) {
    const { orgs } = await need(uid, orgId, WRITE);
    if (!aiReady()) fail(503, "AI is not set up on this server");
    if (!Array.isArray(rows) || !rows.length) fail(400, "There is nothing to sort");
    if (rows.length > MAX_ROWS) fail(400, `Sort up to ${MAX_ROWS} entries at a time`);
    const { out, in: income } = await categoriesFor(rootOf(orgs, orgId).id);

    // the same shop many times over is asked once
    const entries = [], ids = new Map();
    const rowIds = rows.map((r) => {
        const direction = r?.direction === "in" ? "in" : "out";
        const text = scrub(r?.text, 120), bank_text = scrub(r?.original, 160);
        if (!text && !bank_text) return null;
        const key = `${direction}|${text}|${bank_text}`.toLowerCase();
        if (!ids.has(key)) {
            ids.set(key, entries.length);
            entries.push({ id: entries.length, direction, amount: Number(r.amount) || 0, text, bank_text });
        }
        return ids.get(key);
    });
    if (!entries.length) return { categories: rows.map(() => null) };

    const month = await spendOne();
    let used = 0, billed = false;
    let found;
    try {
        found = await sortEntries(entries, { out, in: income }, async (cost) => {
            used += cost;
            const first = !billed;
            billed = true;
            await db.aiUse.update({ where: { month }, data: { sortCost: { increment: cost.toFixed(6) }, ...(first ? { sorts: { increment: 1 } } : {}) } });
        });
    } catch (e) {
        // logged, never passed on: the API's own errors carry a status that the client would misread (401 signs out)
        console.error("AI sorting failed:", e.status ?? "", e.message);
        fail(502, "The entries could not be sorted just now. You can still choose the categories yourself.");
    }
    return { categories: rowIds.map((id) => found.get(id) ?? null), ...((await isAppAdmin(uid)) ? { used } : {}) };
}
