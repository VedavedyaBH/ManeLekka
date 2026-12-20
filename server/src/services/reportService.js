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

/** Prisma filter: accounts this user may see (not private, or their own). uid = null means "not private only". */
export const visibleTo = (uid) => [
    { sharing: { not: "private" } },
    ...(uid ? [{ ownerId: uid }] : []),
];

/**
 * Revenue, costs and net for a set of orgs (an org plus everything below it), between two dates.
 * Also returns the Prisma `where` used, so callers can reuse the same filter for lists and charts.
 */
export async function totals(ids, uid, [from, to], all) {
    const base = {
        account: { orgId: { in: ids }, OR: visibleTo(uid) },
        date: { gte: from, lt: to },
        kind: { not: "transfer" },
        // Money moving between two houses inside this view cancels out, so it is left out.
        OR: [
            { kind: "normal" },
            { counterOrgId: null },
            { counterOrgId: { notIn: ids } },
        ],
    };
    // Only "see all" users get everyone's income; others see all expenses plus income from their own accounts.
    const where = all
        ? base
        : {
              AND: [
                  base,
                  { OR: [{ direction: "out" }, { account: { ownerId: uid } }] },
              ],
          };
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
export const history = (ids, uid, month, all) =>
    Promise.all(
        lastMonths(month).map(async (m) => {
            const t = await totals(ids, uid, period(m), all);
            return { month: m, costs: t.costs, revenue: t.revenue };
        }),
    );

/** The trend chart by week, month or quarter: [{key, label, tip, costs, revenue}], oldest first. */
export async function getTrend(uid, orgId, month, step) {
    const { orgs, roles } = await need(uid, orgId);
    const all = seesAll(roles, orgId);
    const ids = below(orgs, orgId);
    return Promise.all(
        buckets(month, step).map(async ({ range, ...b }) => {
            const t = await totals(ids, uid, range, all);
            return { ...b, costs: t.costs, revenue: t.revenue };
        }),
    );
}

/** Expenses grouped by category, biggest first. */
export const spendByCategory = async (where) =>
    (
        await db.txn.groupBy({
            by: ["category"],
            _sum: { amount: true },
            where: { AND: [where, { direction: "out" }] },
        })
    )
        .map((r) => ({
            name: r.category || "Other",
            amount: Number(r._sum.amount),
        }))
        .sort((a, b) => b.amount - a.amount);

/** The data behind the Report tab: this month and this quarter, line by line. */
export async function getReport(uid, orgId, month) {
    const { orgs, roles } = await need(uid, orgId);
    const all = seesAll(roles, orgId);
    const ids = below(orgs, orgId);
    const build = async (months) => {
        const range = period(month, months);
        const { where, ...sums } = await totals(ids, uid, range, all);
        const rows = await db.txn.groupBy({
            by: ["category", "direction"],
            _sum: { amount: true },
            where,
        });
        return {
            ...sums,
            from: range[0],
            to: new Date(range[1] - 1),
            lines: rows.map((r) => ({
                category: r.category || "Other",
                direction: r.direction,
                amount: Number(r._sum.amount),
            })),
            people: await contributions(where),
        };
    };
    return {
        owner: all,
        history: await history(ids, uid, month, all),
        month: await build(1),
        quarter: await build(3),
    };
}
