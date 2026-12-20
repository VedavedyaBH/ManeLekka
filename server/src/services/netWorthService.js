// The balance sheet for an org (a house, or the whole family): cash and bank, plus investments, minus
// borrowings, giving net assets (book value). The code calls it net worth.
//
//  * Cash: every visible account's starting balance (Account.opening), plus all income, minus all expenses
//    recorded so far (the same filter as the monthly totals, over all time).
//  * Investments and loans are Holdings, each linked to a category. Spending in an investment's category moves
//    money from cash into the investment; paying in a loan's category moves cash into paying the loan off.
//    Entries marked as transfers count here too, and come out of cash (they are left out of the totals).
// Only people who see everything in the org (owners) see net worth: it reveals everyone's income.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { below, rootOf } from "../utils/tree.js";
import { label } from "../utils/labels.js";
import { need, seesAll, hasRole, ADMIN } from "./accessService.js";
import { totals, visibleTo } from "./reportService.js";
import { categoriesFor } from "./categoryService.js";

const EVER = new Date("1900-01-01");
const MAX = 1e12;
const round = (n) => Math.round(n * 100) / 100;

/** Net worth for org ids `ids` (an org and everything below it). Assumes the caller checked the user sees all. */
export async function netWorthFor(orgs, ids, uid, roles) {
    const until = new Date(Date.now() + 86400000);
    const t = await totals(ids, uid, [EVER, until], true);
    const accountRows = await db.account.findMany({
        where: { orgId: { in: ids }, OR: visibleTo(uid) },
        include: { owner: true },
        orderBy: { name: "asc" },
    });
    const holdingRows = await db.holding.findMany({ where: { orgId: { in: ids } }, orderBy: { createdAt: "asc" } });
    let movedFromCash = 0; // transfers into holdings, which the totals leave out
    const holdings = await Promise.all(
        holdingRows.map(async (h) => {
            let out = 0, inn = 0, transfers = 0;
            if (h.category) {
                const scope = below(orgs, h.orgId).filter((x) => ids.includes(x));
                const rows = await db.txn.groupBy({
                    by: ["direction", "kind"],
                    _sum: { amount: true },
                    where: {
                        category: h.category,
                        kind: { in: ["normal", "transfer"] },
                        account: { orgId: { in: scope }, OR: visibleTo(uid) },
                    },
                });
                for (const r of rows) {
                    const v = Number(r._sum.amount || 0);
                    if (r.direction === "out") out += v;
                    else inn += v;
                    if (r.kind === "transfer") transfers += r.direction === "out" ? v : -v;
                }
            }
            movedFromCash += transfers;
            const value = Number(h.opening) + (h.type === "asset" ? out - inn : inn - out);
            return {
                id: h.id,
                type: h.type,
                name: h.name,
                category: h.category,
                house: orgs.find((o) => o.id === h.orgId)?.name,
                opening: Number(h.opening),
                paid: round(h.type === "asset" ? out - inn : out - inn), // added (asset) or paid off (loan) through entries
                value: round(value),
                canEdit: hasRole(roles, h.orgId, ADMIN),
            };
        }),
    );
    const opening = accountRows.reduce((s, a) => s + Number(a.opening), 0);
    const cash = round(opening + t.revenue - t.costs - movedFromCash);
    const sum = (type) => round(holdings.filter((h) => h.type === type).reduce((s, h) => s + h.value, 0));
    const assets = sum("asset");
    const liabilities = sum("liability");
    return {
        total: round(cash + assets - liabilities),
        cash,
        assets,
        liabilities,
        earned: t.revenue,
        spent: t.costs,
        accounts: accountRows.map((a) => ({
            id: a.id,
            name: a.name,
            owner: a.owner ? label(a.owner) : "Joint",
            opening: Number(a.opening),
            canEdit: !a.ownerId ? hasRole(roles, a.orgId, ["owner", "admin", "member"]) : a.ownerId === uid,
        })),
        holdings,
    };
}

/** The Balance sheet screen. */
export async function getNetWorth(uid, orgId) {
    const { orgs, roles } = await need(uid, orgId);
    if (!seesAll(roles, orgId)) fail(403, "Only owners can see the balance sheet");
    const ids = below(orgs, orgId);
    const cats = await categoriesFor(rootOf(orgs, orgId).id);
    return {
        ...(await netWorthFor(orgs, ids, uid, roles)),
        canManage: hasRole(roles, orgId, ADMIN),
        categories: cats.out,
    };
}

const amount = (v, what, allowNegative = false) => {
    const n = Number(v);
    if (v === "" || v == null || !Number.isFinite(n) || Math.abs(n) >= MAX || (!allowNegative && n < 0))
        fail(400, `Enter ${what}`);
    return round(n);
};

async function checkHolding(orgs, orgId, body) {
    const name = String(body.name ?? "").replace(/\s+/g, " ").trim();
    if (!name || name.length > 60) fail(400, "Enter a name (up to 60 characters)");
    const category = body.category ? String(body.category) : null;
    if (category && !(await categoriesFor(rootOf(orgs, orgId).id)).out.includes(category)) fail(400, "Choose a category");
    return { name, category, opening: amount(body.opening, body.type === "liability" ? "the amount owed" : "the current value") };
}

/** Adds an investment (type asset) or a loan (type liability). House owners only. */
export async function addHolding(uid, orgId, body) {
    const { orgs } = await need(uid, orgId, ADMIN);
    if (!["asset", "liability"].includes(body.type)) fail(400, "Choose investment or loan");
    if ((await db.holding.count({ where: { orgId } })) >= 100) fail(400, "A house can have up to 100 of these");
    await db.holding.create({ data: { orgId, type: body.type, ...(await checkHolding(orgs, orgId, body)) } });
    return { ok: true };
}

/** Renames, re-links or sets the starting value of an investment or loan. */
export async function updateHolding(uid, id, body) {
    const h = await db.holding.findUnique({ where: { id } });
    if (!h) fail(404, "Not found");
    const { orgs } = await need(uid, h.orgId, ADMIN);
    await db.holding.update({ where: { id }, data: await checkHolding(orgs, h.orgId, { ...body, type: h.type }) });
    return { ok: true };
}

export async function removeHolding(uid, id) {
    const h = await db.holding.findUnique({ where: { id } });
    if (!h) fail(404, "Not found");
    await need(uid, h.orgId, ADMIN);
    await db.holding.delete({ where: { id } });
    return { ok: true };
}
