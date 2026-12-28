// The chat on Home. Gemini reads what the person typed (aiService.understand) and says what they want: entries to add,
// or a question about their money. It gets the message and the category names, never a figure, entry or name from the
// app. The answers are worked out and worded here, from the same functions as the other screens, so they match them and
// nobody learns more than they may see. Nothing is saved here: entries come back as drafts for the person to check.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { below, rootOf } from "../utils/tree.js";
import { lastMonths, period } from "../utils/dates.js";
import { isCurrency } from "../utils/currencies.js";
import { need, seesAll } from "./accessService.js";
import { aiReady, understand } from "./aiService.js";
import { categoriesFor } from "./categoryService.js";
import { convert } from "./fxService.js";
import { netWorthFor } from "./netWorthService.js";
import { contributions, linkedCategories, spendByCategory, totals } from "./reportService.js";
import { shares } from "./splitService.js";

const DAY = 86400000;
const iso = (d) => d.toISOString().slice(0, 10);
const round = (n) => Math.round(n * 100) / 100;
const isDate = (s) => /^20\d{2}-\d{2}-\d{2}$/.test(s ?? "") && !Number.isNaN(+new Date(s)) && iso(new Date(s)) === s;
const list = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** What was typed, without email and UPI addresses, card, account and phone numbers. Amounts stay. */
const clean = (text) =>
    String(text ?? "")
        .replace(/\S+@\S+/g, " ")
        .replace(/\+\d{1,3}[ -]?\d{5}[ -]?\d{5}\b|\b\d{4}[ -]\d{4}[ -]\d{4}(?:[ -]\d{1,4})?\b|\d{9,}/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 300);

/** Reads one message. Returns {kind, entries, answers}: drafts to check, or answers {text, rows, entries, source}. */
export async function chat(uid, orgId, { message, earlier, today, month, scope } = {}) {
    const { orgs, roles } = await need(uid, orgId);
    if (!aiReady()) fail(503, "AI is not set up on this server");
    const text = clean(message);
    if (!text) fail(400, "Type a question or something you spent");
    // the person's own date, which may be a day off the server's
    const now = isDate(today) && Math.abs(new Date(today) - Date.now()) < 2 * DAY ? today : iso(new Date());
    const root = rootOf(orgs, orgId);
    const home = root.currency ?? "INR";
    const { out, in: income } = await categoriesFor(root.id);
    const categories = { out, in: income };
    let said;
    try {
        said = await understand({
            message: text,
            earlier: (Array.isArray(earlier) ? earlier : []).slice(-3).map(clean).filter(Boolean),
            today: `${now}, ${new Date(now).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" })}`,
            home_currency: home,
            categories,
        });
    } catch (e) {
        // logged, never passed on: the API's own errors carry a status that the client would misread (401 signs out)
        console.error("chat not understood:", e.status ?? "", e.message);
        fail(502, "The AI is busy just now. Try again in a minute.");
    }
    if (said.kind === "add") {
        const entries = await Promise.all(said.entries.filter((e) => e.amount > 0 && e.amount < 1e11).slice(0, 10).map((e) => draft(e, { categories, now, home })));
        return { kind: entries.length ? "add" : "other", entries, answers: [] };
    }
    if (said.kind !== "ask" || !said.questions.length) return { kind: said.kind === "transfer" ? "transfer" : "other", entries: [], answers: [] };

    const ctx = { uid, orgs, roles, orgId, ids: below(orgs, orgId), all: seesAll(roles, orgId), mine: scope === "mine", categories, now, home, shown: /^20\d{2}-(0[1-9]|1[0-2])$/.test(month ?? "") ? month + "-01" : now, linked: await linkedCategories(orgId) };
    const answers = [];
    for (const q of said.questions.slice(0, 3)) answers.push(await answer(q, ctx));
    return { kind: "ask", entries: [], answers };
}

/** An entry to check before saving. A category that is not on the list becomes null, for the person to choose. */
async function draft(e, { categories, now, home }) {
    const other = e.currency?.toUpperCase();
    const date = isDate(e.date) ? e.date : now;
    let foreign = null; // named in another currency: the amount in both, so the account chosen can decide
    if (other && other !== home && isCurrency(other)) {
        const c = await convert(e.amount, other, home, new Date(date)).catch(() => null);
        foreign = { amount: round(e.amount), currency: other, home: c ? Number(c.amount) : null };
    }
    return {
        amount: round(e.amount),
        direction: e.direction,
        category: categories[e.direction].includes(e.category) ? e.category : null,
        date,
        note: clean(e.description).slice(0, 200),
        account: e.account ? clean(e.account).slice(0, 60) : null,
        foreign,
    };
}

// ---- answers ----

/** Money in the home currency, whole units: ₹1,20,000. */
const moneyOf = (home) => {
    const f = new Intl.NumberFormat(home === "INR" ? "en-IN" : "en-US", { style: "currency", currency: home, maximumFractionDigits: 0 });
    return (n) => f.format(Math.abs(n) < 0.5 ? 0 : n);
};
const short = (s, o = { day: "numeric", month: "short", year: "numeric" }) => new Date(s).toLocaleDateString("en-IN", { ...o, timeZone: "UTC" });
const monthEnd = (s) => iso(new Date(period(s.slice(0, 7))[1] - DAY));
/** The same day n months on, or that month's last day. */
const shift = (s, n) => {
    const m = new Date(s.slice(0, 7) + "-01");
    m.setUTCMonth(m.getUTCMonth() + n);
    const end = monthEnd(iso(m));
    return s === monthEnd(s) || s.slice(8) > end.slice(8) ? end : iso(m).slice(0, 8) + s.slice(8);
};

/** A period in words: "December 2026 so far", "1 Oct 2026 to 15 Oct 2026". Both days are included. */
function named({ from, to }, now) {
    const whole = from.endsWith("-01") && to === monthEnd(to);
    const words =
        whole && from.slice(0, 7) === to.slice(0, 7)
            ? short(from, { month: "long", year: "numeric" })
            : whole
              ? `${short(from, { month: "long", year: "numeric" })} to ${short(to, { month: "long", year: "numeric" })}`
              : from === to
                ? short(from)
                : `${short(from)} to ${short(to)}`;
    return from <= now && now < to ? `${words} so far` : words;
}

const thisMonth = (now) => ({ from: now.slice(0, 8) + "01", to: monthEnd(now) });
const rangeOf = (from, to) => (isDate(from) && isDate(to) && from <= to ? { from, to } : null);

/** Everything counted in a period, and helpers bound to it. */
async function figures(ctx, { from, to }, mine = ctx.mine) {
    const t = await totals(ctx.ids, ctx.uid, [new Date(from), new Date(+new Date(to) + DAY)], ctx.all, mine);
    const by = async (direction, where = t.where) =>
        direction === "out"
            ? spendByCategory(where)
            : (await db.txn.groupBy({ by: ["category"], _sum: { amount: true }, where: { AND: [where, { direction: "in" }] } }))
                  .map((r) => ({ name: r.category || "Other", amount: Number(r._sum.amount) }))
                  .sort((a, b) => b.amount - a.amount);
    return { ...t, by };
}

/** Entries this person may open: on shared accounts and their own (accounts that share totals only are not listed). */
const readable = (ctx, where, direction, more = {}) => ({
    AND: [where, { direction }, { account: { OR: [{ sharing: "shared" }, { ownerId: ctx.uid }] } }, more],
});
const inCategories = (names) =>
    names.length ? { OR: [{ orderItems: { none: {} }, OR: [{ category: { in: names } }, ...(names.includes("Other") ? [{ category: null }] : [])] }, { orderItems: { some: { category: { in: names } } } }] } : {};

/** The entries themselves, for the list under an answer. With categories, an order shows only what belongs to them. */
async function entriesFor(where, names, order = "largest", take = 5) {
    const rows = await db.txn.findMany({
        where,
        orderBy: order === "latest" ? [{ date: "desc" }, { amount: "desc" }] : { amount: "desc" },
        take,
        select: { id: true, date: true, amount: true, category: true, note: true, account: { select: { name: true } }, orderItems: { select: { category: true, amount: true } } },
    });
    return rows.map((t) => {
        const split = t.orderItems.length ? shares(t.orderItems, t.amount, t.category) : [{ name: t.category || "Other", amount: Number(t.amount) }];
        const part = names.length ? split.filter((s) => names.includes(s.name)) : split;
        return { id: t.id, date: iso(t.date), what: t.note || t.category || "Other", category: list(part.map((s) => s.name)), account: t.account.name, amount: round(part.reduce((n, s) => n + s.amount, 0)) };
    });
}

/** One question, answered: {text, rows: [{label, amount}], entries, source}. */
async function answer(q, ctx) {
    const { now, home } = ctx;
    const money = moneyOf(home);
    const direction = q.direction, spent = direction === "out";
    const names = [...new Set(q.categories)].filter((n) => ctx.categories[direction].includes(n));
    const search = clean(q.search).slice(0, 60);
    const mine = ctx.mine || q.only_own_accounts;
    const c = { ...ctx, mine };
    let asked = rangeOf(q.from, q.to);
    if (asked?.from === thisMonth(now).from && asked.to === now) asked = thisMonth(now); // "this month" up to today is the month, as on Home
    const range = asked ?? thisMonth(ctx.shown); // no period named: the month on screen
    const when = named(range, now);
    // whose money the figures cover, said under every answer
    const whose = (own = mine) => (own ? "accounts you hold" : ctx.all ? "the whole house" : spent ? "the house's expenses" : "income in your own accounts");
    const source = (count, own) => `From ${count} ${count === 1 ? "entry" : "entries"}, ${when}, ${whose(own)}.`;
    const nothing = (what = spent ? "expenses" : "income") => ({
        text: `No ${what} recorded for ${when}. That only means nothing is in the app for it.`,
        rows: [],
        entries: [],
        source: `Looked at ${whose()}.`,
    });

    if (q.about === "balance") {
        const own = mine || !ctx.all;
        const b = await netWorthFor(ctx.orgs, ctx.ids, ctx.uid, ctx.roles, own);
        if (!b.accounts.length && !b.holdings.length) return { text: "You hold no accounts here, so there is no balance to show.", rows: [], entries: [], source: "" };
        return {
            text: `Cash and bank come to ${money(b.cash)}.${b.assets || b.liabilities ? ` With ${money(b.assets)} in investments and ${money(b.liabilities)} in borrowings, the book value is ${money(b.total)}.` : ""}`,
            rows: b.accounts.map((a) => ({ label: a.name, amount: a.value })),
            entries: [],
            source: `As of ${short(now)}, ${whose(own)}. Worked out from the entries and the last imported statement balance of each account.`,
        };
    }

    if (q.about === "net") {
        const own = mine || !ctx.all; // others' income is not shown to this person, so only their own accounts add up
        const f = await figures(c, range, own);
        const count = await db.txn.count({ where: f.where });
        if (!count) return nothing("entries");
        return {
            text: `${when}: ${money(f.revenue)} came in and ${money(f.costs)} went out, so ${f.net < 0 ? `spending is ${money(-f.net)} above income` : `${money(f.net)} is left`}.${f.revenue ? "" : " No income is recorded, so this is not a savings figure."}`,
            rows: [{ label: "Income", amount: f.revenue }, { label: "Expenses", amount: f.costs }],
            entries: [],
            source: source(count, own),
        };
    }

    if (q.about === "people") {
        const f = await figures(c, range);
        const count = await db.txn.count({ where: { AND: [f.where, { direction }] } });
        const key = spent ? "expense" : "income";
        const rows = (await contributions(f.where)).filter((p) => p[key] > 0).sort((a, b) => b[key] - a[key]);
        if (!rows.length) return nothing();
        return {
            text: `${rows[0].name} ${spent ? "paid" : "brought in"} the most in ${when}: ${money(rows[0][key])} of ${money(rows.reduce((n, p) => n + p[key], 0))}. This goes by who holds the account.`,
            rows: rows.slice(0, 8).map((p) => ({ label: p.name, amount: p[key] })),
            entries: [],
            source: source(count),
        };
    }

    // money that only moves to an investment or a loan is not spending, but someone may well ask about it by name
    const linked = names.filter((n) => ctx.linked.includes(n));
    const aside = linked.length ? ` ${list(linked)} ${linked.length === 1 ? "is" : "are"} on your balance sheet, so the app does not count ${linked.length === 1 ? "it" : "them"} as ${spent ? "spending" : "income"}.` : "";
    const base = (f) => (linked.length ? f.listWhere : f.where);
    const sum = async (f) => {
        const rows = await f.by(direction, base(f));
        return round((names.length ? rows.filter((r) => names.includes(r.name)) : rows).reduce((n, r) => n + r.amount, 0));
    };
    const what = names.length ? `on ${list(names)}` : "";
    const verb = spent ? "spent" : "received";

    if (search) {
        const period = q.about === "trend" && !asked ? { from: shift(now.slice(0, 8) + "01", -5), to: monthEnd(now) } : range;
        const f = await figures(c, period);
        const where = readable(c, f.listWhere, direction, { note: { contains: search, mode: "insensitive" } });
        const [found, entries] = await Promise.all([db.txn.aggregate({ where, _sum: { amount: true }, _count: true }), entriesFor(where, [], q.order, 8)]);
        const at = named(period, now);
        const src = `Searched the descriptions of entries you can open, ${at}, ${whose()}.`;
        if (!found._count) return { text: `No ${spent ? "expense" : "income"} in ${at} mentions "${search}".`, rows: [], entries: [], source: src };
        return { text: `${money(Number(found._sum.amount))} ${verb} over ${found._count} ${found._count === 1 ? "entry" : "entries"} that mention "${search}" in ${at}.`, rows: [], entries, source: src };
    }

    if (q.about === "trend") {
        const last = asked ? (range.to > monthEnd(now) ? now : range.to) : now;
        const span = asked ? (+last.slice(0, 4) - +range.from.slice(0, 4)) * 12 + (+last.slice(5, 7) - +range.from.slice(5, 7)) + 1 : 6;
        const months = lastMonths(last.slice(0, 7), Math.min(12, Math.max(asked ? 1 : 6, span)));
        const rows = await Promise.all(
            months.map(async (m) => ({ month: m, amount: await sum(await figures(c, { from: m + "-01", to: monthEnd(m + "-01") })) })),
        );
        const label = (m) => short(m + "-01", { month: "long", year: "numeric" });
        const known = rows.filter((r) => r.amount > 0);
        const src = `${label(months[0])} to ${label(months.at(-1))}, ${whose()}. Months with nothing recorded are left out of the average.`;
        if (!known.length) return { text: `Nothing ${verb} ${what} is recorded from ${label(months[0])} to ${label(months.at(-1))}.`.replace("  ", " "), rows: [], entries: [], source: src };
        const top = known.reduce((a, b) => (b.amount > a.amount ? b : a));
        // the month under way is not a full one, so it would pull the average down
        const full = known.filter((r) => r.month !== now.slice(0, 7));
        const average = full.length > 1 ? `The average is ${money(full.reduce((n, r) => n + r.amount, 0) / full.length)} a month over ${full.length} full months. ` : "";
        return { text: `${average}${label(top.month)} is the highest, with ${money(top.amount)} ${verb}${what && ` ${what}`}.${aside}`, rows: rows.map((r) => ({ label: label(r.month), amount: r.amount || null })), entries: [], source: src };
    }

    const f = await figures(c, range);
    const total = await sum(f);
    const counted = { AND: [base(f), { direction }, inCategories(names)] };
    const count = await db.txn.count({ where: counted });
    if (!count) return { ...nothing(names.length ? `${list(names)} ${spent ? "expenses" : "income"}` : undefined) };
    const open = readable(c, base(f), direction, inCategories(names));

    if (q.about === "entries") {
        const entries = await entriesFor(open, names, q.order, 8);
        if (!entries.length) return { text: `There are entries for ${when}, but on accounts that share only their totals, so they can't be listed.`, rows: [], entries: [], source: source(count) };
        const e = entries[0];
        return { text: `The ${q.order === "latest" ? "latest" : "biggest"} ${spent ? "expense" : "income"} ${what} in ${when} is ${e.what}: ${money(e.amount)} on ${short(e.date)}.${aside}`.replace("  ", " "), rows: [], entries, source: source(count) };
    }

    // The earlier period to compare with: the one named, else the month before. A month under way is compared with the
    // same days of the earlier one, never with a full month.
    const oneMonth = range.from.endsWith("-01") && range.to === monthEnd(range.from);
    const underWay = range.from <= now && now < range.to;
    const before = rangeOf(q.compare_from, q.compare_to) ?? (oneMonth ? { from: shift(range.from, -1), to: underWay ? shift(now, -1) : shift(range.to, -1) } : null);
    const sameDays = before && underWay && oneMonth;
    const g = before && (await figures(c, before));
    const earlier = g ? await sum(g) : 0;
    const than = before && (sameDays && !q.compare_from ? `the same days of ${short(before.from, { month: "long" })}` : named(before, now));
    const moves = async () => {
        const [a, b] = await Promise.all([f.by(direction), g.by(direction)]);
        // only categories recorded in both: one that is missing on either side may simply not be entered
        return a.flatMap((x) => { const y = b.find((r) => r.name === x.name); return y ? [{ name: x.name, now: x.amount, was: y.amount, change: round(x.amount - y.amount) }] : []; });
    };

    if (q.about === "compare") {
        const entries = await entriesFor(open, names, "largest", 5);
        if (!earlier) return { text: `You ${verb} ${money(total)} ${what} in ${when}. Nothing is recorded for ${than ?? "an earlier period"}, so there is nothing to compare it with.${aside}`.replace("  ", " "), rows: [], entries, source: source(count) };
        const diff = total - earlier;
        const change = names.length ? [] : (await moves()).filter((m) => Math.abs(m.change) >= 1).sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 3);
        const why = change.length ? ` The biggest changes: ${list(change.map((m) => `${m.name} ${m.change > 0 ? "up" : "down"} ${money(Math.abs(m.change))}`))}.` : "";
        return {
            text: `${money(total)} ${verb} ${what} in ${when}, ${Math.abs(diff) < 1 ? "the same as" : `${money(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than`} ${than} (${money(earlier)}).${why}${aside}`.replace("  ", " "),
            rows: [{ label: when, amount: total }, { label: than[0].toUpperCase() + than.slice(1), amount: earlier }],
            entries,
            source: source(count),
        };
    }

    if (q.about === "total" || names.length) {
        return { text: `You ${verb} ${money(total)} ${what} in ${when}.${aside}`.replace("  ", " "), rows: names.length > 1 ? (await f.by(direction, base(f))).filter((r) => names.includes(r.name)).map((r) => ({ label: r.name, amount: r.amount })) : [], entries: await entriesFor(open, names), source: source(count) };
    }

    // breakdown, and save: where it goes, and what went up
    const rows = await f.by(direction);
    const [top, ...next] = rows;
    const up = earlier ? (await moves()).filter((m) => m.change >= 1).sort((a, b) => b.change - a.change)[0] : null;
    const rise = up ? ` ${up.name} went up the most against ${than}: ${money(up.now)} from ${money(up.was)}.` : "";
    const others = next.slice(0, 2).map((r) => `${r.name} (${money(r.amount)})`);
    return {
        text: `${top.name} is the biggest in ${when}: ${money(top.amount)}, ${Math.round((top.amount * 100) / total)}% of the ${money(total)} ${verb}.${others.length ? ` Next ${others.length > 1 ? "are" : "is"} ${list(others)}.` : ""}${rise}${q.about === "save" ? " For suggestions made from these figures, write a monthly summary in Insights." : ""}`,
        rows: rows.slice(0, 6).map((r) => ({ label: r.name, amount: r.amount })),
        entries: await entriesFor(open, []),
        source: source(count),
    };
}
