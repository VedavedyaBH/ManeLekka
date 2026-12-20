// The balance sheet for an org (a house, or the whole family): cash and bank, plus investments, minus
// borrowings, giving net assets (book value). The code calls it net worth.
//
//  * Cash: every visible account's starting balance (Account.opening), plus all income, minus all expenses
//    recorded so far (the same filter as the monthly totals, over all time).
//  * Investments and loans are Holdings, each linked to a category. Spending in an investment's category moves
//    money from cash into the investment; paying in a loan's category moves cash into paying the loan off.
//    Entries marked as transfers count here too, and come out of cash (they are left out of the totals).
// Two scopes. "house": the org's accounts as the user may see them, with the house's own investments and loans;
// only people who see everyone's income (owners) get it. "mine": only accounts the user holds, with their personal
// investments and loans (Holding.ownerId); anyone with an account can see their own.
import { db } from "../db.js";
import { homeOfOrg, rateOn } from "./fxService.js";
import { fail } from "../errors.js";
import { below, rootOf } from "../utils/tree.js";
import { label } from "../utils/labels.js";
import { need, seesAll, hasRole, ADMIN, WRITE } from "./accessService.js";
import { totals, visibleTo, linkedCategories, forgetLinked } from "./reportService.js";
import { categoriesFor } from "./categoryService.js";

const EVER = new Date("1900-01-01");
const MAX = 1e12;
const round = (n) => Math.round(n * 100) / 100;
const tomorrow = () => new Date(Date.now() + 86400000);
// The accounts a balance sheet covers: your own (mine), or every account you may see in those orgs (house).
const accountsIn = (uid, mine, orgIds) => (mine ? { orgId: { in: orgIds }, ownerId: uid } : { orgId: { in: orgIds }, OR: visibleTo(uid) });
// net of grouped sums; `native` reads the amounts as the bank shows them (an account in another currency)
const signed = (rows, native = false) =>
    rows.reduce((s, r) => s + (r.direction === "in" ? 1 : -1) * Number((native ? r._sum.origAmount : r._sum.amount) || 0), 0);

/**
 * Each account's balance before `until`, as a Map of id to {balance, statement} (statement: the date of the closing
 * balance it is anchored on, or null). An account whose statement was imported with a
 * closing balance is anchored on the latest one: that balance, plus entries after its date. Others start from the
 * starting balance (Account.opening). Every entry counts here, transfers and between-houses ones included.
 */
export async function balancesFor(accounts, until, skipBatch = null) {
    const out = new Map();
    if (!accounts.length) return out;
    const ids = accounts.map((a) => a.id);
    const home = await homeOfOrg(accounts[0].orgId); // every account here is in one family
    const anchors = await db.importBatch.findMany({
        where: { accountId: { in: ids }, closing: { not: null }, ...(skipBatch ? { id: { not: skipBatch } } : {}) },
        orderBy: [{ closingOn: "desc" }, { createdAt: "desc" }],
        distinct: ["accountId"],
    });
    const sums = { amount: true, origAmount: true };
    const rows = await db.txn.groupBy({ by: ["accountId", "direction"], _sum: sums, where: { accountId: { in: ids }, date: { lt: until } } });
    const lastDay = new Date(until.getTime() - 86400000);
    for (const a of accounts) {
        const currency = a.currency ?? home;
        const native = currency !== home; // its entries keep the bank's amount in origAmount
        const anchor = anchors.find((b) => b.accountId === a.id);
        let start = Number(a.opening);
        if (anchor) {
            // the closing balance, less everything up to and including its date, is the balance the entries build on
            const upTo = await db.txn.groupBy({ by: ["direction"], _sum: sums, where: { accountId: a.id, date: { lte: anchor.closingOn } } });
            start = Number(anchor.closing) - signed(upTo, native);
        }
        const balance = round(start + signed(rows.filter((r) => r.accountId === a.id), native));
        // in the home currency at that day's rate; failing a lookup, the rate of the account's latest entry
        let rate = 1;
        if (native) {
            rate = await rateOn(currency, home, lastDay);
            if (!rate) rate = Number((await db.txn.findFirst({ where: { accountId: a.id, rate: { not: null } }, orderBy: { date: "desc" } }))?.rate ?? 0);
        }
        out.set(a.id, {
            balance, // in the account's currency
            currency,
            value: round(balance * rate), // in the home currency
            rate: native ? rate : null,
            statement: anchor ? anchor.closingOn.toISOString().slice(0, 10) : null,
        });
    }
    return out;
}

// Category names that sound like an investment or a loan, for the "not linked yet" note.
const LOOKS_LINKED = /invest|loan|emi\b|\bsip\b|mutual|deposit|\bfd\b|\brd\b|gold|shares?\b|stocks?\b|\bppf\b|\bnps\b|\bepf\b|bonds?\b/i;

/** Net worth for org ids `ids` (an org and everything below it). For "house", the caller checks the user sees all. */
export async function netWorthFor(orgs, ids, uid, roles, mine = false, asOf = null) {
    // asOf: the balance sheet at the end of that day's previous day (a date the report passes); default: now
    const until = asOf ?? new Date(Date.now() + 86400000);
    const t = await totals(ids, uid, [EVER, until], true, mine);
    const accountsHere = (orgIds) => accountsIn(uid, mine, orgIds);
    const accountRows = await db.account.findMany({
        where: accountsHere(ids),
        include: { owner: true },
        orderBy: { name: "asc" },
    });
    const holdingRows = await db.holding.findMany({
        where: { orgId: { in: ids }, ownerId: mine ? uid : null },
        orderBy: { createdAt: "asc" },
    });
    // Cash and bank is what the accounts hold: each one's balance, from its latest imported closing balance or its
    // starting balance, moved by every entry (transfers between your own accounts cancel out across them).
    const balances = await balancesFor(accountRows, until);
    const holdings = await Promise.all(
        holdingRows.map(async (h) => {
            let out = 0, inn = 0;
            if (h.category) {
                const scope = below(orgs, h.orgId).filter((x) => ids.includes(x));
                const rows = await db.txn.groupBy({
                    by: ["direction", "kind"],
                    _sum: { amount: true },
                    where: {
                        category: h.category,
                        date: { lt: until },
                        kind: { in: ["normal", "transfer"] },
                        account: accountsHere(scope),
                    },
                });
                for (const r of rows) {
                    const v = Number(r._sum.amount || 0);
                    if (r.direction === "out") out += v;
                    else inn += v;
                }
            }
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
                canEdit: mine || hasRole(roles, h.orgId, ADMIN),
            };
        }),
    );
    const cash = round(accountRows.reduce((s, a) => s + balances.get(a.id).value, 0));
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
            ...balances.get(a.id),
            canEdit: !a.ownerId ? hasRole(roles, a.orgId, ["owner", "admin", "member"]) : a.ownerId === uid,
        })),
        holdings,
    };
}

/** The Balance sheet screen. scope "mine" (your own) or "house" (owners only). */
export async function getNetWorth(uid, orgId, scope) {
    const mine = scope === "mine";
    const { orgs, roles } = await need(uid, orgId);
    if (!mine && !seesAll(roles, orgId)) fail(403, "Only owners can see the house's balance sheet. Switch to Mine to see yours.");
    const ids = below(orgs, orgId);
    const cats = await categoriesFor(rootOf(orgs, orgId).id);
    // What each category moved on this sheet so far (out minus in): the add form asks for today's value and
    // subtracts this to store the starting value, the same way editing does.
    const rows = await db.txn.groupBy({
        by: ["category", "direction"],
        _sum: { amount: true },
        _count: true,
        where: { category: { in: cats.out }, date: { lt: tomorrow() }, kind: { in: ["normal", "transfer"] }, account: accountsIn(uid, mine, ids) },
    });
    const flows = {};
    for (const r of rows) {
        const f = (flows[r.category] ??= { out: 0, in: 0, count: 0 });
        f[r.direction] = round(f[r.direction] + Number(r._sum.amount || 0));
        f.count += r._count;
    }
    // Investment- or loan-like categories with entries that no investment or loan in the family is linked to yet:
    // those entries still count as expenses (or income), so the screen offers to link them.
    const linked = await linkedCategories(orgId);
    const unlinked = Object.entries(flows)
        .filter(([c]) => !linked.includes(c) && LOOKS_LINKED.test(c))
        .map(([category, f]) => ({ category, ...f, type: /loan|emi\b/i.test(category) ? "liability" : "asset" }));
    return {
        ...(await netWorthFor(orgs, ids, uid, roles, mine)),
        scope: mine ? "mine" : "house",
        canManage: mine ? hasRole(roles, orgId, WRITE) : hasRole(roles, orgId, ADMIN),
        categories: cats.out,
        flows,
        unlinked,
    };
}

/** Personal ones only by their owner; the house's ones by its house owners. */
async function canChange(uid, h) {
    if (h.ownerId) {
        if (h.ownerId !== uid) fail(403, "This belongs to someone else");
        return need(uid, h.orgId);
    }
    return need(uid, h.orgId, ADMIN);
}

const amount = (v, what, allowNegative = false) => {
    const n = Number(v);
    if (v === "" || v == null || !Number.isFinite(n) || Math.abs(n) >= MAX || (!allowNegative && n < 0))
        fail(400, `Enter ${what}`);
    return round(n);
};

async function checkHolding(orgs, orgId, body, ownerId, selfId = null) {
    const name = String(body.name ?? "").replace(/\s+/g, " ").trim();
    if (!name || name.length > 60) fail(400, "Enter a name (up to 60 characters)");
    const category = body.category ? String(body.category) : null;
    if (category && !(await categoriesFor(rootOf(orgs, orgId).id)).out.includes(category)) fail(400, "Choose a category");
    // one investment or loan per category (per balance sheet), or the same entries would count twice
    if (category) {
        const other = await db.holding.findFirst({
            where: { orgId: { in: below(orgs, rootOf(orgs, orgId).id) }, ownerId, category, ...(selfId ? { id: { not: selfId } } : {}) },
        });
        if (other) fail(400, `${category} is already linked to ${other.name}. Add a category for each investment or loan in Settings.`);
    }
    return { name, category, opening: amount(body.opening, body.type === "liability" ? "the amount owed" : "the current value") };
}

/** Adds an investment (type asset) or a loan (type liability): the house's (house owners) or, with scope "mine", your own. */
export async function addHolding(uid, orgId, body) {
    const mine = body.scope === "mine";
    const { orgs } = await need(uid, orgId, mine ? WRITE : ADMIN);
    if (!["asset", "liability"].includes(body.type)) fail(400, "Choose investment or loan");
    if ((await db.holding.count({ where: { orgId } })) >= 100) fail(400, "A house can have up to 100 of these");
    await db.holding.create({ data: { orgId, type: body.type, ownerId: mine ? uid : null, ...(await checkHolding(orgs, orgId, body, mine ? uid : null)) } });
    forgetLinked();
    return { ok: true };
}

/** Renames, re-links or sets the starting value of an investment or loan. */
export async function updateHolding(uid, id, body) {
    const h = await db.holding.findUnique({ where: { id } });
    if (!h) fail(404, "Not found");
    const { orgs } = await canChange(uid, h);
    await db.holding.update({ where: { id }, data: await checkHolding(orgs, h.orgId, { ...body, type: h.type }, h.ownerId, h.id) });
    forgetLinked();
    return { ok: true };
}

export async function removeHolding(uid, id) {
    const h = await db.holding.findUnique({ where: { id } });
    if (!h) fail(404, "Not found");
    await canChange(uid, h);
    await db.holding.delete({ where: { id } });
    forgetLinked();
    return { ok: true };
}
