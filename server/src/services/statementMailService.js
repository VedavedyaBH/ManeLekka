// Statements by email: the monthly and quarterly Report, sent to each person on the day they pick (the 5th by default).
// Each person gets what their role sees in the Report tab: a Super Owner the whole family, a house owner their house
// (or only their own figures, if they choose), everyone else their own accounts. A daily job (Vercel cron, calling
// GET /api/cron/statements) sends whatever is due; MailLog makes sure nothing goes out twice.
import { timingSafeEqual } from "node:crypto";
import { db } from "../db.js";
import { fail } from "../errors.js";
import { config } from "../config.js";
import { mailReady, sendStatement } from "../mailer.js";
import { below, rootOf } from "../utils/tree.js";
import { label } from "../utils/labels.js";
import { access, ADMIN } from "./accessService.js";
import { getReport } from "./reportService.js";
import { insightForMail } from "./insightService.js";

const DEFAULTS = { monthly: true, quarterly: true, day: 5, scope: null };
const IST = 5.5 * 3600 * 1000;
const pad = (n) => String(n).padStart(2, "0");
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Today in India: {y, m (1-12), d}. */
function today(now = new Date()) {
    const t = new Date(now.getTime() + IST);
    return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
/** The month before {y, m}, as "YYYY-MM". */
const lastMonth = ({ y, m }) => (m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`);
/** The last month of the most recent quarter that has ended, as "YYYY-MM". */
function lastQuarterEnd({ y, m }) {
    let [yy, mm] = lastMonth({ y, m }).split("-").map(Number);
    mm -= mm % 3;
    if (mm === 0) [yy, mm] = [yy - 1, 12];
    return `${yy}-${pad(mm)}`;
}

async function prefFor(uid) {
    const row = await db.mailPref.findUnique({ where: { userId: uid } });
    return { ...DEFAULTS, ...(row ? { monthly: row.monthly, quarterly: row.quarterly, day: row.day, scope: row.scope } : {}) };
}

/**
 * Whether the person owns or runs a house (only they can choose the whole house's figures). The empty group everyone
 * gets on registering does not count: only an org with accounts or houses in it.
 */
async function runsAHouse(uid) {
    return !!(await db.membership.findFirst({
        where: { userId: uid, role: { in: ADMIN }, org: { OR: [{ accounts: { some: {} } }, { children: { some: {} } }] } },
    }));
}

/** The settings screen's card. */
export async function getMailPref(uid) {
    const user = await db.user.findUnique({ where: { id: uid } });
    const pref = await prefFor(uid);
    // what the statement covers, by name; orgs with no accounts and no houses (an unused registration group) left out
    const list = await targets(uid, pref.scope);
    const used = await db.org.findMany({
        where: { id: { in: list.map((t) => t.orgId) }, OR: [{ accounts: { some: {} } }, { children: { some: {} } }] },
        select: { id: true },
    });
    const covers = list.filter((t) => used.some((u) => u.id === t.orgId)).map((t) => (t.scope === "mine" ? `your accounts in ${t.name}` : t.name));
    return { ...pref, covers, canHouse: await runsAHouse(uid), ready: mailReady(), email: user.email };
}

/** Saves the person's choices: monthly, quarterly (on/off), day (1-28), scope ("mine", "house" or "" for by role). */
export async function setMailPref(uid, body = {}) {
    const day = Number(body.day ?? DEFAULTS.day);
    if (!Number.isInteger(day) || day < 1 || day > 28) fail(400, "Pick a day from 1 to 28");
    const scope = body.scope === "mine" || body.scope === "house" ? body.scope : null;
    if (scope === "house" && !(await runsAHouse(uid))) fail(403, "Only owners can get the whole house's statement");
    const data = { monthly: body.monthly !== false, quarterly: body.quarterly !== false, day, scope };
    await db.mailPref.upsert({ where: { userId: uid }, create: { userId: uid, ...data }, update: data });
    return { ok: true };
}

/**
 * Which statements a person gets: one per org they belong to, the whole house for owners and house owners (unless
 * they chose their own figures), their own accounts otherwise. An org inside another one already covered with the
 * same scope is left out, so a Super Owner gets one statement for the whole family.
 */
async function targets(uid, scopePref) {
    const { orgs } = await access(uid);
    const ms = await db.membership.findMany({ where: { userId: uid } });
    const list = [];
    for (const m of ms) {
        if (!orgs.some((o) => o.id === m.orgId)) continue;
        const scope = ADMIN.includes(m.role) ? (scopePref ?? "house") : "mine";
        if (!list.some((t) => t.orgId === m.orgId && t.scope === scope)) list.push({ orgId: m.orgId, scope });
    }
    return list
        .filter((t) => !list.some((o) => o !== t && o.scope === t.scope && o.orgId !== t.orgId && below(orgs, o.orgId).includes(t.orgId)))
        .map((t) => ({ ...t, name: orgs.find((o) => o.id === t.orgId)?.name ?? "Your house", currency: rootOf(orgs, t.orgId).currency ?? "INR" }));
}

// ---- the email ----------------------------------------------------------------------------------------------

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// amounts in a currency: "₹1,23,456.00" for rupees (Indian grouping), "$1,234.00" or "AED 1,234.00" otherwise
const fmt = (n, cur) => {
    const v = Number(n || 0);
    const body = new Intl.NumberFormat(cur === "INR" ? "en-IN" : "en-US", { style: "currency", currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(v));
    return (v < 0 ? "−" : "") + body;
};
let home = "INR"; // the home currency of the part being rendered (render is synchronous, so set at its start)
const inr = (n) => fmt(n, home);
const monthName = (key) => {
    const [y, m] = key.split("-").map(Number);
    return `${MONTHS[m - 1]} ${y}`;
};
const quarterName = (key) => {
    const [y, m] = key.split("-").map(Number);
    return `${MONTHS[m - 3]} to ${MONTHS[m - 1]} ${y}`;
};
const dayName = (d) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const TD = 'style="padding:6px 0;border-bottom:1px solid #e6ecea"';
const TDR = 'style="padding:6px 0;border-bottom:1px solid #e6ecea;text-align:right;white-space:nowrap"';
const row = (name, amount, strong, indent) =>
    `<tr><td ${TD}>${indent ? '<span style="display:inline-block;width:16px"></span><span style="color:#5b6b67">' + esc(name) + "</span>" : strong ? `<b>${esc(name)}</b>` : esc(name)}</td>` +
    `<td ${TDR}>${strong ? `<b>${inr(amount)}</b>` : indent ? `<span style="color:#5b6b67">${inr(amount)}</span>` : inr(amount)}</td></tr>`;
const sub = (t) => `<tr><td colspan="2" style="padding:10px 0 2px;font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:#5b6b67">${esc(t)}</td></tr>`;
const table = (rows) => `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:4px 0 16px">${rows.join("")}</table>`;
const h3 = (t) => `<h3 style="margin:18px 0 4px;font-size:15px;color:#1f5f52">${esc(t)}</h3>`;

/** One statement (a month or a quarter) of one org, as HTML and plain text. */
function render(t, part, balance, title, owner) {
    home = t.currency;
    const lines = (dir) => part.lines.filter((l) => l.direction === dir).sort((a, b) => b.amount - a.amount);
    const html = [`<h2 style="margin:28px 0 2px;font-size:18px">${esc(t.name)}${t.scope === "mine" ? " (your accounts)" : ""}</h2>`,
        `<p style="margin:0 0 8px;color:#5b6b67;font-size:13px">${esc(title)}</p>`];
    const text = [`${t.name}${t.scope === "mine" ? " (your accounts)" : ""}: ${title}`];
    html.push(h3(owner || t.scope === "mine" ? "Income statement" : "Expenses"));
    const rows = [];
    if (owner || t.scope === "mine") {
        rows.push(sub("Income"));
        for (const l of lines("in")) rows.push(row(l.category, l.amount));
        rows.push(row("Total income", part.revenue, true));
        text.push(`  Income ${inr(part.revenue)}`);
    }
    if (owner || t.scope === "mine") rows.push(sub("Expenses"));
    for (const l of lines("out")) rows.push(row(l.category, l.amount));
    rows.push(row("Total expenses", part.costs, true));
    text.push(`  Expenses ${inr(part.costs)}`);
    if (owner || t.scope === "mine") {
        rows.push(row(part.net >= 0 ? "Surplus" : "Deficit", Math.abs(part.net), true));
        text.push(`  ${part.net >= 0 ? "Surplus" : "Deficit"} ${inr(Math.abs(part.net))}`);
    }
    html.push(table(rows));
    if (balance) {
        html.push(h3(`Balance sheet at ${dayName(balance.at)}`));
        const b = [row("Cash and bank", balance.cash)];
        // an account in another currency shows its own balance by its name, and its home-currency value as the amount
        for (const a of balance.accounts) b.push(row(a.currency && a.currency !== home ? `${a.name} (${fmt(a.balance, a.currency)})` : a.name, a.value ?? a.balance, false, true));
        for (const h of balance.holdings.filter((x) => x.type === "asset")) b.push(row(`Investment: ${h.name}`, h.value));
        for (const h of balance.holdings.filter((x) => x.type === "liability")) b.push(row(`Borrowing: ${h.name}`, -h.value));
        b.push(row("Net assets (book value)", balance.total, true));
        html.push(table(b));
        text.push(`  Net assets ${inr(balance.total)} (cash ${inr(balance.cash)}, investments ${inr(balance.assets)}, borrowings ${inr(balance.liabilities)})`);
    }
    return { html: html.join(""), text: text.join("\n") };
}

/** The AI's summary of the month (house owners and Super Owners), above the figures. Everything in it is escaped. */
function renderInsight(t, a, title) {
    home = t.currency;
    const whole = (n) => inr(n).replace(/\.00$/, "");
    const item = (x, extra = "") => `<li style="margin:0 0 8px"><b>${esc(x.title)}.</b> ${esc(x.detail)}${extra}</li>`;
    const saves = (x) => (x.saving ? ` Could save about ${whole(x.saving)} a month.` : "");
    const html =
        `<div style="margin:24px 0 0;padding:16px 18px;background:#eef6f3;border-radius:12px;font-size:14px;line-height:1.55">` +
        `<p style="margin:0;font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:#1f5f52">${esc(t.name)}, ${esc(title)}: AI summary</p>` +
        `<h2 style="margin:4px 0 8px;font-size:20px">${esc(a.title)}</h2>` +
        `<p style="margin:0 0 8px"><b>${esc(a.headline)}</b></p><p style="margin:0 0 12px">${esc(a.story)}</p>` +
        (a.highlights.length ? `<p style="margin:0 0 4px;color:#1f5f52"><b>What stood out</b></p><ul style="margin:0 0 12px;padding-left:18px">${a.highlights.map((x) => item(x)).join("")}</ul>` : "") +
        (a.tips.length ? `<p style="margin:0 0 4px;color:#1f5f52"><b>Worth trying</b></p><ul style="margin:0 0 12px;padding-left:18px">${a.tips.map((x) => item(x, `<span style="color:#1f5f52">${esc(saves(x))}</span>`)).join("")}</ul>` : "") +
        `<p style="margin:0"><b>Next month's challenge:</b> ${esc(a.challenge)}</p>` +
        `<p style="margin:12px 0 0;color:#5b6b67;font-size:12px">Written by AI from your figures, so check before acting on it. Card bills count in the month they pay for, so expenses here can differ from the statement below.</p></div>`;
    const text = [
        `${t.name}, ${title}: ${a.title} (AI summary)`,
        `  ${a.headline}`,
        `  ${a.story}`,
        ...a.highlights.map((x) => `  - ${x.title}. ${x.detail}`),
        "  Worth trying:",
        ...a.tips.map((x) => `  - ${x.title}. ${x.detail}${saves(x)}`),
        `  Next month's challenge: ${a.challenge}`,
    ].join("\n");
    return { html, text };
}

/** Everything one person gets for the given periods ("month" and/or "quarter" keys), or null when it is all empty. */
async function build(uid, pref, periods) {
    const parts = [];
    for (const t of await targets(uid, pref.scope)) {
        for (const [kind, key] of periods) {
            const rep = await getReport(uid, t.orgId, key, t.scope);
            const part = rep[kind];
            const balance = rep.balance?.[kind] ?? null;
            const hasSheet = balance && (balance.accounts.length || balance.holdings.length);
            if (!part.revenue && !part.costs && !hasSheet) continue;
            // whole-house statements go to the people who run it, and those come with the month's AI summary
            const summary = kind === "month" && t.scope === "house" && part.costs ? await insightForMail(uid, t.orgId, key) : null;
            if (summary) parts.push(renderInsight(t, summary, monthName(key)));
            parts.push(render(t, part, balance, kind === "month" ? monthName(key) : quarterName(key), rep.owner));
        }
    }
    return parts.length ? parts : null;
}

function subjectFor(periods) {
    const names = periods.map(([kind, key]) => (kind === "month" ? monthName(key) : `the quarter ${quarterName(key)}`));
    return `Your ManeLekka statement for ${names.join(" and ")}`;
}

function compose(user, parts) {
    const link = config.appUrl ? `<p style="font-size:13px"><a href="${esc(config.appUrl)}">Open ManeLekka</a> for the details.</p>` : "";
    const html =
        `<div style="font-family:Arial,Helvetica,sans-serif;color:#17211f;max-width:620px;margin:0 auto">` +
        `<p style="color:#1f8f74;font-weight:700;font-size:16px;margin:0">ManeLekka</p>` +
        `<p>Hi ${esc(label(user))}, here is your statement.</p>` +
        parts.map((p) => p.html).join("") +
        link +
        `<p style="color:#5b6b67;font-size:12px;margin-top:24px">You get this because statements by email are on in your ManeLekka Settings. ` +
        `Turn them off or change the day there.</p></div>`;
    const text =
        `Hi ${label(user)}, here is your statement.\n\n` +
        parts.map((p) => p.text).join("\n\n") +
        (config.appUrl ? `\n\n${config.appUrl}` : "") +
        "\n\nTurn these emails off or change the day in ManeLekka Settings.";
    return { html, text };
}

const mail = (user, periods, parts) => sendStatement({ to: user.email, subject: subjectFor(periods), ...compose(user, parts) });

/** Which statements are due for these settings on `now`: [[kind, "YYYY-MM", logKey]], before checking MailLog. */
export function dueOn(pref, now = new Date()) {
    const t = today(now);
    if (t.d < pref.day) return [];
    const due = [];
    if (pref.monthly) due.push(["month", lastMonth(t), `M${lastMonth(t)}`]);
    if (pref.quarterly && [1, 4, 7, 10].includes(t.m)) due.push(["quarter", lastQuarterEnd(t), `Q${lastQuarterEnd(t)}`]);
    return due;
}

/** The email a person would get for these periods ([[kind, "YYYY-MM"]]), as {subject, html, text}, or null if empty. */
export async function preview(uid, periods) {
    const user = await db.user.findUnique({ where: { id: uid } });
    const parts = await build(uid, await prefFor(uid), periods);
    return parts ? { subject: subjectFor(periods), ...compose(user, parts) } : null;
}

// ---- sending --------------------------------------------------------------------------------------------------

/** The daily job: emails every statement that is due today (or was due earlier this month and is not sent yet). */
export async function sendDue(now = new Date()) {
    if (!mailReady()) return { ok: false, reason: "Email is not set up" };
    const users = await db.user.findMany({ where: { memberships: { some: {} } }, include: { mailPref: true } });
    const result = { ok: true, sent: 0, empty: 0, failed: 0, later: 0 };
    const started = Date.now();
    for (const user of users) {
        const pref = { ...DEFAULTS, ...(user.mailPref ?? {}) };
        const due = dueOn(pref, now);
        if (!due.length) continue;
        const done = await db.mailLog.findMany({ where: { userId: user.id, period: { in: due.map((d) => d[2]) } } });
        const todo = due.filter((d) => !done.some((x) => x.period === d[2]));
        if (!todo.length) continue;
        // AI summaries take a while: stop in good time, and tomorrow's run sends the rest (nothing is logged for them)
        if (Date.now() - started > 180e3) {
            result.later++;
            continue;
        }
        try {
            const periods = todo.map(([kind, key]) => [kind, key]);
            const parts = await build(user.id, pref, periods);
            if (parts) await mail(user, periods, parts);
            await db.mailLog.createMany({ data: todo.map((d) => ({ userId: user.id, period: d[2] })), skipDuplicates: true });
            parts ? result.sent++ : result.empty++;
        } catch (e) {
            result.failed++;
            console.error("statement email failed for one user:", e.message);
        }
    }
    return result;
}

const lastTest = new Map(); // userId -> time of their last test email (this server instance)

/** "Send me one now" from Settings: last month's statement (and last quarter's), straight away. Once a minute. */
export async function sendTest(uid) {
    if (!mailReady()) fail(503, "Email is not set up on this server");
    if (Date.now() - (lastTest.get(uid) ?? 0) < 60000) fail(429, "One test email a minute, please. Try again shortly.");
    lastTest.set(uid, Date.now());
    const user = await db.user.findUnique({ where: { id: uid } });
    const pref = await prefFor(uid);
    const t = today();
    const periods = [["month", lastMonth(t)], ["quarter", lastQuarterEnd(t)]];
    const parts = await build(uid, pref, periods);
    if (!parts) fail(400, "There is nothing to report for last month or last quarter yet");
    try {
        await mail(user, periods, parts);
    } catch {
        fail(502, "The email could not be sent. Try again later.");
    }
    return { ok: true, email: user.email };
}

/** Lets only Vercel's cron (which sends Authorization: Bearer CRON_SECRET) run the daily job. */
export function checkCron(header) {
    if (!config.cronSecret) fail(503, "CRON_SECRET is not set");
    const want = Buffer.from(`Bearer ${config.cronSecret}`);
    const got = Buffer.from(String(header ?? ""));
    if (got.length !== want.length || !timingSafeEqual(got, want)) fail(401, "Not allowed");
}
