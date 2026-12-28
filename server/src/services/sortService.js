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
import { aiReady, findNewCategories, sortAllEstimate, sortEntries, sortEstimate, sortSurely } from "./aiService.js";
import { categoriesFor } from "./categoryService.js";
import { creditUse, spendOne, thisMonth } from "./creditService.js";
import { isAppAdmin } from "./inviteService.js";
import { linkedCategories } from "./reportService.js";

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
            orderItems: { none: {} }, // an order already divides it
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

// ---- every month at once ----

const SURE = 70; // per cent: only answers above this are used
const MAX_ALL = 1200; // different descriptions in one run; the rest are left for another
const MAX_NEW = 300; // unsorted descriptions looked at for new categories
const cleanName = (s) => String(s ?? "").replace(/\p{Extended_Pictographic}|\uFE0F/gu, "").replace(/\s+/g, " ").trim();

/** Every expense in the family still under "Other", on accounts whose entries this person can read, grouped by description. */
async function allOthers(uid, root, orgs) {
    const rows = await db.txn.findMany({
        where: {
            direction: "out",
            kind: "normal",
            OR: [{ category: "Other" }, { category: null }],
            orderItems: { none: {} },
            account: { orgId: { in: below(orgs, root.id) }, AND: [{ OR: [{ sharing: "shared" }, { ownerId: uid }] }] },
        },
        orderBy: { date: "desc" },
        select: { id: true, amount: true, note: true },
    });
    const groups = new Map();
    for (const t of rows) {
        const text = scrub(t.note, 120);
        if (!text) continue;
        const g = groups.get(text.toLowerCase()) ?? { text, amount: Number(t.amount), ids: [] };
        g.ids.push(t.id);
        groups.set(text.toLowerCase(), g);
    }
    return { total: rows.length, groups: [...groups.values()].sort((a, b) => b.ids.length - a.ids.length).slice(0, MAX_ALL) };
}

/** Before the run: how many expenses it covers and, for app admins, what it costs. Super Owner of the family only. */
export async function sortAllInfo(uid, orgId) {
    const { orgs } = await need(uid, orgId);
    const root = rootOf(orgs, orgId);
    await need(uid, root.id, SUPER);
    const { total, groups } = await allOthers(uid, root, orgs);
    const cost = aiReady() && (await isAppAdmin(uid)) ? { ...(await creditUse(root.currency ?? "INR")), estimate: sortAllEstimate(groups.length) } : null;
    return { ready: aiReady(), total, readable: groups.reduce((n, g) => n + g.ids.length, 0), cost };
}

/**
 * Works out a category for every expense under "Other", in all months. Changes nothing itself: the app applies the
 * answer, so it can keep what it needs to undo it. Only answers more than SURE per cent sure are returned. Returns
 * {moves: [{id, category}], create: [name], total, used?}. Balance sheet categories are never used, because moving an
 * expense there takes it out of the totals.
 */
export async function sortAll(uid, orgId) {
    if (!aiReady()) fail(503, "AI is not set up on this server");
    const { orgs } = await need(uid, orgId);
    const root = rootOf(orgs, orgId);
    await need(uid, root.id, SUPER);
    const { total, groups } = await allOthers(uid, root, orgs);
    if (!groups.length) fail(400, "No expenses under Other have a description to go by");
    const [{ out }, linked] = await Promise.all([categoriesFor(root.id), linkedCategories(root.id)]);
    const names = out.filter((n) => n !== "Other" && !linked.includes(n));

    const month = await spendOne();
    let used = 0, billed = false;
    const onCost = async (cost) => {
        used += cost;
        const first = !billed;
        billed = true;
        await db.aiUse.update({ where: { month }, data: { sortCost: { increment: cost.toFixed(6) }, ...(first ? { sorts: { increment: 1 } } : {}) } });
    };
    const chosen = new Map(); // group position -> category
    try {
        const found = await sortSurely(groups.map((g, id) => ({ id, direction: "out", amount: g.amount, text: g.text })), names, onCost);
        for (const [id, a] of found) if (a.confidence > SURE) chosen.set(id, a.category);
    } catch (e) {
        console.error("AI sorting failed:", e.status ?? "", e.message);
        fail(502, "The entries could not be sorted just now. Nothing was changed.");
    }
    // what is left may deserve a category of its own
    const create = [];
    const rest = groups.map((g, id) => ({ id, text: g.text, amount: g.amount, times: g.ids.length })).filter((g) => !chosen.has(g.id)).slice(0, MAX_NEW);
    if (rest.length) {
        const open = new Set(rest.map((g) => g.id));
        const ideas = await findNewCategories(rest, out, onCost).catch((e) => (console.error("no new categories:", e.status ?? "", e.message), []));
        for (const idea of ideas.sort((a, b) => b.confidence - a.confidence)) {
            const name = cleanName(idea.name);
            const ids = [...new Set(idea.ids)].filter((id) => open.has(id));
            const count = ids.reduce((n, id) => n + groups[id].ids.length, 0);
            if (!(idea.confidence > SURE) || count < ENOUGH || !name || name.length > 30 || create.length >= 6) continue;
            if ([...out, ...create].some((n) => n.toLowerCase() === name.toLowerCase())) continue;
            create.push(name);
            for (const id of ids) chosen.set(id, name), open.delete(id);
        }
    }
    return {
        moves: [...chosen].flatMap(([id, category]) => groups[id].ids.map((entry) => ({ id: entry, category }))),
        create,
        total,
        ...((await isAppAdmin(uid)) ? { used } : {}),
    };
}
