// Insights: the AI's monthly summary for the people who run a house (Super Owners and house owners).
//
// Each person gets their own, written only from what they may see, so a summary can never give away a private account
// or someone else's income. It is kept (Insight), shown in the Insights tab and put at the top of the monthly
// statement email. Everyone may ask for one rewrite of a month's summary; app admins (ADMIN_EMAILS) for any number.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { below, rootOf } from "../utils/tree.js";
import { lastMonths, period } from "../utils/dates.js";
import { need, seesAll, ADMIN } from "./accessService.js";
import { aiReady, writeSummary } from "./aiService.js";
import { spendingByMonth, billMonth } from "./cardService.js";
import { creditUse, spendOne, thisMonth } from "./creditService.js";
import { visibleTo } from "./reportService.js";
import { scrub } from "../utils/scrub.js";
import { isAppAdmin } from "./inviteService.js";

const REWRITES = 1; // per person, house and month
const MONTHS_BACK = 12; // how far back a summary can be written
const BUSY = 3 * 60e3; // a summary being written blocks another request for this long at most

const round = (n) => Math.round(n * 100) / 100;

/**
 * Categories of the month against their usual level: [{name, amount, typical, change, seen}], the biggest amount first.
 * `typical` is the average of the earlier months that have an entry in the category. A month without one is unknown (the
 * entry may be missing), never zero. With fewer than two such months there is nothing to call usual, and a category
 * with no entry this month is not compared either. `seen` lists the earlier months: [{month, amount or null}].
 */
function compare(categories, months) {
    const now = months.at(-1).month;
    const before = months.slice(0, -1).filter((m) => m.spent > 0).map((m) => m.month);
    const names = new Set([now, ...before].flatMap((m) => [...(categories.get(m)?.keys() ?? [])]));
    const at = (m, name) => round(categories.get(m)?.get(name) ?? 0);
    return [...names]
        .map((name) => {
            const amount = at(now, name);
            const seen = before.map((m) => ({ month: m, amount: at(m, name) > 0 ? at(m, name) : null }));
            const known = seen.filter((x) => x.amount != null);
            const typical = known.length >= 2 ? round(known.reduce((n, x) => n + x.amount, 0) / known.length) : null;
            return { name, amount, typical, change: typical == null || !(amount > 0) ? null : round(amount - typical), seen };
        })
        .filter((c) => c.amount > 0 || c.typical > 0)
        .sort((a, b) => b.amount - a.amount);
}

/** The month's figures as this person may see them. `s` is spendingByMonth's result, reused for the AI and the screen. */
async function figures(uid, orgId, month) {
    period(month); // checks the format
    const { orgs, roles } = await need(uid, orgId, ADMIN);
    const all = seesAll(roles, orgId);
    const ids = below(orgs, orgId);
    const s = await spendingByMonth(ids, uid, month, all);
    return { s, all, ids, currency: rootOf(orgs, orgId).currency ?? "INR", categories: compare(s.categories, s.months) };
}

/**
 * The reader's own shop orders in the month: the products that cost most, with how often they were ordered and what they
 * came to in earlier months (null = none recorded). Only items attached to a counted payment, so they are part of the
 * expenses. Nobody else's summary has them. null when there are none.
 */
async function ordersFor(uid, month, s) {
    const items = await db.orderItem.findMany({
        where: { order: { userId: uid }, txn: { AND: [s.where, { direction: "out" }] } },
        select: { name: true, quantity: true, amount: true, category: true, orderId: true, txnId: true, txn: { select: { date: true, amount: true } } },
    });
    // charged less than the items come to (a discount): count what was paid
    for (const rows of Map.groupBy(items, (i) => i.txnId).values()) {
        const sum = rows.reduce((n, i) => n + Number(i.amount), 0), paid = Number(rows[0].txn.amount);
        if (sum - paid >= 1) for (const i of rows) i.amount = (Number(i.amount) * paid) / sum;
    }
    const at = (i) => i.txn.date.toISOString().slice(0, 7);
    const now = items.filter((i) => at(i) === month);
    if (!now.length) return null;
    const earlier = s.months.slice(0, -1).map((m) => m.month).filter((m) => items.some((i) => at(i) === m));
    const sum = (rows) => round(rows.reduce((n, i) => n + Number(i.amount), 0));
    const products = Map.groupBy(now, (i) => i.name);
    return {
        orders: new Set(now.map((i) => i.orderId)).size,
        total: sum(now),
        different_products: products.size,
        products: [...products]
            .map(([name, rows]) => ({
                name: scrub(name, 90),
                category: rows[0].category,
                amount: sum(rows),
                times_ordered: new Set(rows.map((i) => i.orderId)).size,
                units: rows.reduce((n, i) => n + i.quantity, 0),
                earlier_months: Object.fromEntries(earlier.map((m) => [m, sum(items.filter((i) => i.name === name && at(i) === m)) || null])),
            }))
            .sort((a, b) => b.amount - a.amount)
            .slice(0, 25),
    };
}

/** What is sent to the AI: amounts, category names and the largest entries' descriptions. No names of people or houses. */
async function factsFor(uid, month, { s, all, ids, currency, categories }) {
    const [from, to] = period(month);
    const bills = new Set(s.bills.map((t) => t.id));
    const top = await db.txn.findMany({
        // only entries this person can open in the app
        where: { AND: [s.where, { date: { gte: from, lt: to }, direction: "out", account: { orgId: { in: ids }, OR: visibleTo(uid) } }, { account: { OR: [{ sharing: "shared" }, { ownerId: uid }] } }] },
        orderBy: { amount: "desc" },
        take: 20,
        select: { id: true, date: true, amount: true, category: true, note: true, orderItems: { select: { category: true } } },
    });
    const shop = await ordersFor(uid, month, s);
    const now = s.months.at(-1);
    const hadCards = s.months.slice(0, -1).filter((m) => m.card > 0).length >= 2;
    const seen = s.months.findIndex((m) => m.income || m.spent); // leave out empty months before the first entry
    return {
        month,
        currency,
        month_in_progress: month === thisMonth(),
        income_covers: all ? "the whole house" : "the reader's own accounts only",
        card_bill_missing: hadCards && now.card === 0 && !s.bills.some((t) => billMonth(t) === month),
        months: s.months.slice(Math.max(0, seen)).map((m) => ({
            month: m.month,
            income: m.income,
            expenses: m.spent,
            expenses_by_payment_date: m.paid,
            credit_card_spending: m.card,
        })),
        categories: categories.slice(0, 25).map((c) => ({
            name: c.name,
            amount: c.amount > 0 ? c.amount : null,
            typical: c.typical,
            change: c.change,
            earlier_months: Object.fromEntries(c.seen.map((x) => [x.month, x.amount])),
        })),
        ...(shop ? { shop_orders: shop } : {}),
        notable_entries: top
            .filter((t) => !bills.has(t.id))
            .slice(0, 15)
            .map((t) => ({
                date: t.date.toISOString().slice(0, 10),
                category: [...new Set(t.orderItems.map((i) => i.category))].join(", ") || t.category, // an order can cover several
                description: scrub(t.note),
                amount: Number(t.amount),
            })),
    };
}

/** The model's answer, cut to size, with savings that could not be true removed. */
function tidy(a, categories) {
    const text = (s, max) => String(s ?? "").replace(/\p{Extended_Pictographic}|\uFE0F/gu, "").replace(/\s+/g, " ").trim().slice(0, max);
    return {
        title: text(a.title, 80),
        headline: text(a.headline, 300),
        story: text(a.story, 900),
        highlights: a.highlights.slice(0, 4).map((h) => ({ title: text(h.title, 80), detail: text(h.detail, 400), tone: h.tone })),
        tips: a.tips.slice(0, 4).map((t) => {
            const c = categories.find((x) => x.name === t.category);
            const most = c ? Math.max(c.amount, c.typical ?? 0) : 0; // you cannot save more than you spend
            const ok = c && t.monthly_saving > 0 && t.monthly_saving <= most;
            return { title: text(t.title, 100), detail: text(t.detail, 400), category: c?.name ?? null, saving: ok ? Math.round(t.monthly_saving) : null };
        }),
        challenge: text(a.challenge, 300),
    };
}

const keyOf = (uid, orgId, month) => ({ userId: uid, orgId, month });
const find = (uid, orgId, month) => db.insight.findUnique({ where: { userId_orgId_month: keyOf(uid, orgId, month) } });
/** Written before the month was over, and the month has ended since: the next version is not counted as a rewrite. */
const isEarly = (row, month) => !!row?.writtenAt && row.writtenAt < period(month)[1] && month < thisMonth();

/** The Insights tab: the figures, the summary if there is one, and what this person may still ask for. */
export async function getInsight(uid, orgId, month) {
    const f = await figures(uid, orgId, month);
    const [row, unlimited] = await Promise.all([find(uid, orgId, month), isAppAdmin(uid)]);
    const now = f.s.months.at(-1);
    return {
        ready: aiReady(),
        hasSpending: now.spent > 0,
        inRange: lastMonths(thisMonth(), MONTHS_BACK).includes(month),
        inProgress: month === thisMonth(),
        summary: row?.content ?? null,
        writtenAt: row?.content ? row.writtenAt : null,
        early: isEarly(row, month),
        busy: !!row?.busyUntil && row.busyUntil > new Date(),
        rewritesLeft: unlimited ? null : Math.max(0, REWRITES - (row?.rewrites ?? 0)), // null: any number
        cost: unlimited && aiReady() ? await creditUse(f.currency) : null, // app admins pay for it, so only they see it
        months: f.s.months,
        // the biggest moves against the usual level, for the chart next to the text
        movers: f.categories
            .filter((c) => c.change != null && Math.abs(c.change) >= 1)
            .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
            .slice(0, 6)
            .map(({ seen, ...c }) => ({ ...c, months: seen.filter((x) => x.amount != null).length })),
    };
}

/** Writes the month's summary, or a new version of it. A failed attempt does not use up the rewrite. */
export async function writeInsight(uid, orgId, month) {
    if (!aiReady()) fail(503, "AI summaries are not set up on this server");
    if (!lastMonths(thisMonth(), MONTHS_BACK).includes(month)) fail(400, "Summaries cover the last 12 months");
    const f = await figures(uid, orgId, month);
    if (!(f.s.months.at(-1).spent > 0)) fail(400, "There is no spending in this month to summarise yet");

    await db.insight.createMany({ data: [keyOf(uid, orgId, month)], skipDuplicates: true });
    const row = await find(uid, orgId, month);
    const early = isEarly(row, month);
    const isRewrite = !!row.content && !early;
    if (isRewrite && row.rewrites >= REWRITES && !(await isAppAdmin(uid)))
        fail(403, "You have used your rewrite for this month's summary");
    // claim it: of two requests at once, only one goes on
    const now = new Date();
    const { count } = await db.insight.updateMany({
        where: { ...keyOf(uid, orgId, month), rewrites: row.rewrites, writtenAt: row.writtenAt, OR: [{ busyUntil: null }, { busyUntil: { lt: now } }] },
        data: { busyUntil: new Date(now.getTime() + BUSY) },
    });
    if (!count) fail(409, "This summary is being written. Give it a minute.");

    const where = { userId_orgId_month: keyOf(uid, orgId, month) };
    const release = () => db.insight.update({ where, data: { busyUntil: null } }).catch(() => {});
    let used = 0; // US dollars, for the reply
    let useMonth;
    try {
        useMonth = await spendOne();
    } catch (e) {
        await release();
        throw e;
    }
    try {
        const facts = await factsFor(uid, month, f);
        const content = tidy(
            await writeSummary(facts, async (cost) => {
                used = cost;
                await db.aiUse.update({ where: { month: useMonth }, data: { cost: { increment: cost.toFixed(6) }, billed: { increment: 1 } } });
            }),
            f.categories,
        );
        await db.insight.update({
            where,
            data: { content, writtenAt: new Date(), busyUntil: null, rewrites: isRewrite ? { increment: 1 } : early ? 0 : row.rewrites },
        });
        return { ok: true, ...((await isAppAdmin(uid)) ? { used } : {}) };
    } catch (e) {
        await release();
        // logged, never passed on: the API's own errors carry a status that the client would misread (401 signs out)
        console.error("AI summary failed:", e.status ?? "", e.message);
        fail(502, "The summary could not be written just now. Try again in a while.");
    }
}

/** For the statement email: the month's summary, written now if there is none yet. Null when there cannot be one. */
export async function insightForMail(uid, orgId, month) {
    try {
        const row = await find(uid, orgId, month);
        if (row?.content && !isEarly(row, month)) {
            await need(uid, orgId, ADMIN); // may have lost the role since
            return row.content;
        }
        if (!aiReady()) return null;
        await writeInsight(uid, orgId, month);
        return (await find(uid, orgId, month))?.content ?? null;
    } catch (e) {
        console.error("no summary for one statement email:", e.message);
        return null; // the statement goes out without it
    }
}
