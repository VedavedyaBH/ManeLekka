// All the money maths: totals, per-person contributions, six-month history and the printable report.
//
// Visibility rules live in two places and are applied here for every number:
//  * private accounts are hidden from everyone but their holder (visibleTo)
//  * only people who "see all" get everyone's income; others get expenses plus their own income (totals)
import { db } from "../db.js";
import { below } from "../utils/tree.js";
import { period, lastMonths, buckets } from "../utils/dates.js";
import { label } from "../utils/labels.js";
import { need, seesAll } from "./accessService.js";
import { netWorthFor } from "./netWorthService.js";
import { splits, withSplits } from "./splitService.js";
import { subtreeIds } from "./treeService.js";

// Categories linked to an investment or a loan anywhere in the family. Money filed under them moves between cash and
// the balance sheet, so it is neither income nor expense. Cached for a few seconds: one screen asks many times.
const linkedCache = new Map();
export async function linkedCategories(orgId) {
    const hit = linkedCache.get(orgId);
    if (hit && hit.at > Date.now() - 3000) return hit.list;
    let root = orgId;
    for (let i = 0; i < 20; i++) {
        const o = await db.org.findUnique({ where: { id: root }, select: { parentId: true } });
        if (!o?.parentId) break;
        root = o.parentId;
    }
    const rows = await db.holding.findMany({
        where: { orgId: { in: await subtreeIds(root) }, category: { not: null } },
        select: { category: true },
        distinct: ["category"],
    });
    const list = rows.map((r) => r.category);
    linkedCache.set(orgId, { at: Date.now(), list });
    if (linkedCache.size > 500) linkedCache.delete(linkedCache.keys().next().value);
    return list;
}
/** Forget the cached linked categories (after an investment or loan is added, changed or removed). */
export const forgetLinked = () => linkedCache.clear();

/** Prisma filter: accounts this user may see (not private, or their own). uid = null means "not private only". */
export const visibleTo = (uid) => [
    { sharing: { not: "private" } },
    ...(uid ? [{ ownerId: uid }] : []),
];

/**
 * Revenue, costs and net for a set of orgs (an org plus everything below it), between two dates.
 * Also returns the Prisma `where` used, so callers can reuse the same filter for lists and charts.
 */
export async function totals(ids, uid, [from, to], all, mine = false) {
    const linked = ids.length ? await linkedCategories(ids[0]) : [];
    const listBase = {
        // mine: only accounts this user holds (the "Mine" view), all of whose income they may see
        account: mine ? { orgId: { in: ids }, ownerId: uid } : { orgId: { in: ids }, OR: visibleTo(uid) },
        date: { gte: from, lt: to },
        kind: { not: "transfer" },
        // Money moving between two houses inside this view cancels out, so it is left out.
        OR: [
            { kind: "normal" },
            { counterOrgId: null },
            { counterOrgId: { notIn: ids } },
        ],
    };
    // entries filed under an investment's or a loan's category are balance sheet moves, not income or expense
    const base = linked.length ? { ...listBase, category: { notIn: linked } } : listBase;
    // Only "see all" users get everyone's income; others see all expenses plus income from their own accounts.
    const narrow = (b) => (all || mine ? b : { AND: [b, { OR: [{ direction: "out" }, { account: { ownerId: uid } }] }] });
    const where = narrow(base);
    const rows = await db.txn.groupBy({
        by: ["direction"],
        _sum: { amount: true },
        where,
    });
    const sum = (dir) =>
        Number(rows.find((r) => r.direction === dir)?._sum.amount || 0);
    return {
        revenue: sum("in"),
        costs: sum("out"),
        net: +(sum("in") - sum("out")).toFixed(2),
        where,
        listWhere: narrow(listBase), // the same, but keeping investment and loan entries (for the entries list)
    };
}

/** Income and expense per account holder, using the same filter as the totals. */
export async function contributions(where) {
    const rows = await db.txn.groupBy({
        by: ["accountId", "direction"],
        _sum: { amount: true },
        where,
    });
    const accounts = await db.account.findMany({
        where: { id: { in: rows.map((r) => r.accountId) } },
        include: { owner: true },
    });
    const people = {};
    for (const r of rows) {
        const { owner } = accounts.find((a) => a.id === r.accountId);
        const key = owner?.id || "joint";
        people[key] ??= {
            name: owner ? label(owner) : "Joint accounts",
            income: 0,
            expense: 0,
        };
        people[key][r.direction === "in" ? "income" : "expense"] += Number(
            r._sum.amount,
        );
    }
    return Object.values(people).sort((a, b) => a.name.localeCompare(b.name));
}

/** Month-by-month costs and revenue for the six months ending at `month`. ids as for totals. */
export const history = (ids, uid, month, all, mine = false) =>
    Promise.all(
        lastMonths(month).map(async (m) => {
            const t = await totals(ids, uid, period(m), all, mine);
            return { month: m, costs: t.costs, revenue: t.revenue };
        }),
    );

/** The trend chart by week, month or quarter: [{key, label, tip, costs, revenue}], oldest first. */
export async function getTrend(uid, orgId, month, step, scope) {
    const { orgs, roles } = await need(uid, orgId);
    const all = seesAll(roles, orgId);
    const ids = below(orgs, orgId);
    return Promise.all(
        buckets(month, step).map(async ({ range, ...b }) => {
            const t = await totals(ids, uid, range, all, scope === "mine");
            return { ...b, costs: t.costs, revenue: t.revenue };
        }),
    );
}

/** Expenses grouped by category, biggest first. An order's items divide the payment they belong to. */
export const spendByCategory = async (where) =>
    withSplits(
        (await db.txn.groupBy({
            by: ["category"],
            _sum: { amount: true },
            where: { AND: [where, { direction: "out" }] },
        })).map((r) => ({ name: r.category || "Other", amount: Number(r._sum.amount) })),
        await splits(where),
    ).sort((a, b) => b.amount - a.amount);

/** The data behind the Report tab: this month and this quarter, line by line. */
export async function getReport(uid, orgId, month, scope) {
    const { orgs, roles } = await need(uid, orgId);
    const all = seesAll(roles, orgId);
    const mine = scope === "mine";
    const ids = below(orgs, orgId);
    const build = async (months) => {
        const range = period(month, months);
        const { where, listWhere, ...sums } = await totals(ids, uid, range, all, mine);
        const rows = await db.txn.groupBy({
            by: ["category", "direction"],
            _sum: { amount: true },
            where: { AND: [where, { direction: "in" }] },
        });
        return {
            ...sums,
            from: range[0],
            to: new Date(range[1] - 1),
            lines: [
                ...(await spendByCategory(where)).map((r) => ({ category: r.name, direction: "out", amount: r.amount })),
                ...rows.map((r) => ({ category: r.category || "Other", direction: r.direction, amount: Number(r._sum.amount) })),
            ],
            people: await contributions(where),
        };
    };
    // the balance sheet at the end of the month and of the quarter (or today, if that comes first)
    const sheetAt = async (months) => {
        const tomorrow = new Date(new Date().toISOString().slice(0, 10)); // midnight UTC today...
        tomorrow.setUTCDate(tomorrow.getUTCDate() + 1); // ...plus a day, so today's entries count
        const end = new Date(Math.min(period(month, months)[1], tomorrow));
        const nw = await netWorthFor(orgs, ids, uid, roles, mine, end);
        return { at: new Date(end - 86400000), ...nw };
    };
    return {
        owner: all,
        scope: mine ? "mine" : "house",
        balance: all || mine ? { month: await sheetAt(1), quarter: await sheetAt(3) } : null,
        history: await history(ids, uid, month, all, mine),
        month: await build(1),
        quarter: await build(3),
    };
}
