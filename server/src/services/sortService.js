// "Sort with AI", on the statement import and on the entries already saved (Overview): suggests a category for each
// entry, from the family's own list (built-in and custom names). It never saves anything. Only the
// descriptions (cleaned of numbers and addresses), amounts and category names are sent. The person still checks the
// list, and only what they approve is saved, by importService or txnService.recategorise.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { below, rootOf } from "../utils/tree.js";
import { lastMonths, period } from "../utils/dates.js";
import { scrub } from "../utils/scrub.js";
import { hasRole, need, SUPER, WRITE } from "./accessService.js";
import { aiReady, sortEntries, sortEstimate } from "./aiService.js";
import { categoriesFor } from "./categoryService.js";
import { creditUse, spendOne, thisMonth } from "./creditService.js";
import { isAppAdmin } from "./inviteService.js";

const MAX_ROWS = 500;
const EARLIER = 80; // different descriptions from the past months, at most
const ENOUGH = 3; // entries that must share a purpose before a new category is suggested

/**
 * What still sits under "Other" in the six months up to `month`, on accounts whose entries this person may read, the
 * same description counted once: [{id, direction, text, amount, times, months}]. `skip` is a month already in the request.
 */
async function earlierOthers(uid, ids, month, skip) {
    const months = lastMonths(month);
    const rows = await db.txn.findMany({
        where: {
            category: "Other",
            kind: "normal",
            note: { not: null },
            date: { gte: period(months[0])[0], lt: period(month)[1] },
            account: { orgId: { in: ids }, OR: [{ sharing: "shared" }, { ownerId: uid }] },
        },
        orderBy: { date: "desc" },
        take: 1500,
        select: { date: true, amount: true, direction: true, note: true },
    });
    const byText = new Map();
    for (const t of rows) {
        const m = t.date.toISOString().slice(0, 7), text = scrub(t.note, 80);
        if (m === skip || !text) continue;
        const key = `${t.direction}|${text}`.toLowerCase();
        const e = byText.get(key) ?? { direction: t.direction, text, amount: 0, times: 0, months: new Set() };
        e.amount += Number(t.amount);
        e.times += 1;
        e.months.add(m);
        byText.set(key, e);
    }
    return [...byText.values()].sort((a, b) => b.times - a.times || b.amount - a.amount).slice(0, EARLIER).map((e, id) => ({ id, ...e }));
}

/** The AI's ideas for new categories, checked and counted here: only new names, with enough entries behind them. */
function checkIdeas(ideas, { names, entries, rows, rowIds, earlier, month }) {
    const merged = new Map();
    for (const idea of ideas) {
        const name = String(idea.name ?? "").replace(/\p{Extended_Pictographic}|\uFE0F/gu, "").replace(/\s+/g, " ").trim();
        if (!name || name.length > 30 || names[idea.direction].some((n) => n.toLowerCase() === name.toLowerCase())) continue;
        const key = `${idea.direction}|${name.toLowerCase()}`;
        const m = merged.get(key) ?? { name, direction: idea.direction, ids: new Set(), earlier: new Set() };
        for (const id of idea.ids) if (entries[id]?.direction === idea.direction) m.ids.add(id);
        for (const id of idea.earlier_ids) if (earlier[id]?.direction === idea.direction) m.earlier.add(id);
        merged.set(key, m);
    }
    return [...merged.values()]
        .map((m) => {
            const mine = rowIds.flatMap((id, i) => (m.ids.has(id) ? [i] : []));
            const past = [...m.earlier].map((id) => earlier[id]);
            const months = new Set([...past.flatMap((e) => [...e.months]), ...mine.map((i) => (/^\d{4}-\d{2}/.test(rows[i].date ?? "") ? rows[i].date.slice(0, 7) : month))]);
            return {
                name: m.name,
                direction: m.direction,
                rows: mine, // positions in the rows that were sent
                count: mine.length + past.reduce((n, e) => n + e.times, 0),
                amount: Math.round(mine.reduce((n, i) => n + (Number(rows[i].amount) || 0), 0) + past.reduce((n, e) => n + e.amount, 0)),
                months: months.size,
            };
        })
        .filter((m) => m.rows.length > 0 && m.count >= ENOUGH)
        .sort((a, b) => b.count - a.count)
        .slice(0, 3);
}

/** Whether sorting is available and, for app admins, what sorting `count` entries will cost and has cost so far. */
export async function sortInfo(uid, orgId, count) {
    const { orgs } = await need(uid, orgId, WRITE);
    if (!aiReady()) return { ready: false, cost: null };
    if (!(await isAppAdmin(uid))) return { ready: true, cost: null };
    const n = Math.min(MAX_ROWS, Math.max(0, Math.floor(Number(count)) || 0));
    return { ready: true, cost: { ...(await creditUse(rootOf(orgs, orgId).currency ?? "INR")), estimate: sortEstimate(n) } };
}

/**
 * rows: [{direction, amount, text, original, date?}]; `month` when they are that month's saved entries. Returns
 * {categories: [name or null, one per row], ideas, used?}. `ideas` are new categories worth adding, only for the Super
 * Owner, who can add them: [{name, direction, rows, count, amount, months}].
 */
export async function sortRows(uid, orgId, rows, month) {
    const { orgs, roles } = await need(uid, orgId, WRITE);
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
    if (!entries.length) return { categories: rows.map(() => null), ideas: [] };

    if (month) period(month); // checks the format
    const upTo = month || thisMonth();
    const root = rootOf(orgs, orgId);
    const earlier = hasRole(roles, root.id, SUPER) ? await earlierOthers(uid, below(orgs, root.id), upTo, month) : null;

    const useMonth = await spendOne();
    let used = 0, billed = false;
    let found, ideas;
    try {
        const past = earlier?.map(({ months, ...e }) => ({ ...e, amount: Math.round(e.amount) }));
        ({ found, ideas } = await sortEntries(entries, { out, in: income }, past, async (cost) => {
            used += cost;
            const first = !billed;
            billed = true;
            await db.aiUse.update({ where: { month: useMonth }, data: { sortCost: { increment: cost.toFixed(6) }, ...(first ? { sorts: { increment: 1 } } : {}) } });
        }));
    } catch (e) {
        // logged, never passed on: the API's own errors carry a status that the client would misread (401 signs out)
        console.error("AI sorting failed:", e.status ?? "", e.message);
        fail(502, "The entries could not be sorted just now. You can still choose the categories yourself.");
    }
    return {
        categories: rowIds.map((id) => found.get(id) ?? null),
        ideas: earlier ? checkIdeas(ideas, { names: { out, in: income }, entries, rows, rowIds, earlier, month: upTo }) : [],
        ...((await isAppAdmin(uid)) ? { used } : {}),
    };
}
