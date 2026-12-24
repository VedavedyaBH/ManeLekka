// Bank alerts from Gmail: a person connects their Gmail (Google asks them to allow read-only access), and the app
// reads new alert emails from banks and card issuers, turning each into an entry on the matching account.
// Only emails from bank domains are asked for, only the fields an entry needs are kept (never the email itself), and
// the refresh token is stored encrypted. Without GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET the feature is off.
//
// Not counting money twice: an alert whose amount and direction already sit on that account within three days (an
// entry added by hand or from a statement) is skipped; a statement imported later takes over the emailed entries
// instead of adding them again (see importService).
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { db } from "../db.js";
import { fail } from "../errors.js";
import { config } from "../config.js";
import { rootOf } from "../utils/tree.js";
import { access, hasRole, ADMIN, WRITE } from "./accessService.js";
import { categoriesFor } from "./categoryService.js";
import { rulesFor } from "./ruleService.js";
import { convert, homeOf } from "./fxService.js";
import { createEntry } from "./txnService.js";
import { readAlert, sameAccount } from "../../../client/src/statement/alerts.js";
import { firstRule } from "../../../client/src/statement/rules.js";
import { guessCategory } from "../../../client/src/quickAdd.js";

const SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
// Senders asked for: banks and card issuers ("from:" matches part of the address, so a domain covers all its senders)
const SENDERS = [
    "hdfcbank.net", "hdfcbank.com", "icicibank.com", "sbi.co.in", "sbicard.com", "axisbank.com", "axis.bank.in", "kotak.com",
    "idfcfirstbank.com", "ktkbank.com", "yesbank.in", "indusind.com", "bankofbaroda.co.in", "bobcard.co.in", "pnb.co.in",
    "canarabank.com", "unionbankofindia.co.in", "federalbank.co.in", "aubank.in", "rblbank.com", "idbibank.com",
    "southindianbank.com", "kvb.co.in", "bandhanbank.com", "americanexpress.com", "sc.com", "hsbc.co.in", "onecard.app",
];
// Private emails banks also send, left out of the Gmail search so they are never fetched: one-time passwords and
// codes, passwords and PINs, sign-ins and security notices, card details, KYC and account statements (attachments).
const PRIVATE = [
    "otp", '"one time password"', '"one-time password"', '"verification code"', '"security code"', '"secure code"',
    "password", "passcode", "pin", "mpin", "tpin", "cvv", "login", '"log in"', '"sign in"', "signin", "security",
    '"new device"', "registration", "kyc", "beneficiary", "payee", "statement", "e-statement", "authenticate",
    "authentication", '"reset"', "unlock", "blocked",
];
const PRIVATE_QUERY = `-subject:(${PRIVATE.join(" OR ")}) -has:attachment`;
// A last check on the text itself: anything that looks like a code or password email is dropped before reading
const PRIVATE_TEXT = /\b(otp|one[- ]time password|verification code|security code|passcode|cvv|password|m?pin)\b[^\n]{0,60}?\b(is|:)\s*(?=[A-Z0-9]*\d)[A-Z0-9]{4,8}\b|\b\d{4,8}\b[^.\n]{0,20}\b(is your|is the)\b[^.\n]{0,20}\b(otp|code|password|pin)\b/i;
const DAY = 86400000;
const NEAR_DAYS = 3; // an alert and a statement line this many days apart can be the same money

export const gmailReady = () => !!(config.googleClientId && config.googleClientSecret && config.gmailTokenKey && redirectUri());
const redirectUri = () => config.googleRedirectUri || (config.appUrl && `${config.appUrl}/api/gmail/callback`);

// ---- the stored token, encrypted with its own secret (GMAIL_TOKEN_KEY), not the one that signs logins ------------
const key = () => Buffer.from(hkdfSync("sha256", config.gmailTokenKey, "manelekka", "gmail refresh token", 32));
function seal(text) {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", key(), iv);
    const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
    return [iv, c.getAuthTag(), body].map((b) => b.toString("base64url")).join(".");
}
function open(sealed) {
    const [iv, tag, body] = sealed.split(".").map((p) => Buffer.from(p, "base64url"));
    const d = createDecipheriv("aes-256-gcm", key(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(body), d.final()]).toString("utf8");
}

// ---- connecting ----------------------------------------------------------------------------------------------------

/** GET /gmail -> what Settings shows: whether the feature is on, and this person's connection. */
export async function gmailStatus(uid) {
    const link = await db.gmailLink.findUnique({ where: { userId: uid } });
    return {
        ready: gmailReady(),
        connected: !!link,
        email: link?.email ?? null,
        since: link?.since ?? null,
        lastSyncAt: link?.lastSyncAt ?? null,
        error: link?.error ?? null,
        senders: link?.senders ?? [],
        known: SENDERS,
        pending: await db.emailPending.count({ where: { userId: uid } }),
    };
}

/** POST /gmail/connect -> {url}: Google's page asking the person to allow read-only Gmail access. */
export async function connectUrl(uid) {
    if (!gmailReady()) fail(503, "Gmail alerts are not set up on this server yet");
    // the state ties Google's answer to this person, and expires
    const state = jwt.sign({ uid, p: "gmail" }, config.jwtSecret, { expiresIn: "15m" });
    const q = new URLSearchParams({
        client_id: config.googleClientId,
        redirect_uri: redirectUri(),
        response_type: "code",
        scope: SCOPE,
        access_type: "offline",
        prompt: "consent", // always returns a refresh token
        include_granted_scopes: "false",
        state,
    });
    return { url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` };
}

/** GET /gmail/callback (Google sends the person back here): stores the connection. Returns where to send them. */
export async function finishConnect(query) {
    const back = (msg) => `/#settings-gmail=${encodeURIComponent(msg)}`;
    if (query.error) return back(query.error === "access_denied" ? "Gmail was not connected: access was not allowed." : "Gmail was not connected.");
    let uid;
    try {
        const s = jwt.verify(String(query.state ?? ""), config.jwtSecret);
        if (s.p !== "gmail") throw new Error();
        uid = s.uid;
    } catch {
        return back("That link has expired. Choose Connect Gmail again.");
    }
    if (!gmailReady()) return back("Gmail alerts are not set up on this server yet.");
    const tokens = await google("https://oauth2.googleapis.com/token", {
        code: String(query.code ?? ""),
        client_id: config.googleClientId,
        client_secret: config.googleClientSecret,
        redirect_uri: redirectUri(),
        grant_type: "authorization_code",
    });
    if (!tokens?.refresh_token) return back("Google did not allow ongoing access. Try again.");
    // Google lets people untick the Gmail box on its consent page
    if (!String(tokens.scope ?? "").split(" ").includes(SCOPE))
        return back("Tick the box that lets ManeLekka read your email, then try again.");
    const profile = await (await fetch(`${GMAIL}/profile`, { headers: { authorization: `Bearer ${tokens.access_token}` } })).json();
    const email = profile?.emailAddress;
    if (!email) return back("Could not read your Gmail address. Try again.");
    const data = { email, token: seal(tokens.refresh_token), error: null };
    await db.gmailLink.upsert({
        where: { userId: uid },
        create: { userId: uid, ...data, since: new Date(Date.now() - DAY) }, // the last day's alerts too
        update: data, // reconnecting keeps where reading had got to
    });
    return back("connected");
}

/** PATCH /gmail/senders {senders}: the person's own extra bank addresses or domains to read alerts from. */
export async function setSenders(uid, body) {
    const list = [...new Set((Array.isArray(body?.senders) ? body.senders : String(body?.senders ?? "").split(/[\s,;]+/))
        .map((s) => String(s).trim().toLowerCase().replace(/^@/, ""))
        .filter(Boolean))];
    // an address or a domain only, so nothing else can be slipped into the Gmail search
    const bad = list.find((s) => !/^([a-z0-9._%+-]+@)?[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s));
    if (bad) fail(400, `"${bad}" is not an email address or domain`);
    if (list.length > 20) fail(400, "Add at most 20 senders");
    if (!(await db.gmailLink.findUnique({ where: { userId: uid } }))) fail(400, "Connect Gmail first");
    await db.gmailLink.update({ where: { userId: uid }, data: { senders: list } });
    return { ok: true };
}

/** POST /gmail/disconnect: stops reading and asks Google to drop the app's access. */
export async function disconnect(uid) {
    const link = await db.gmailLink.findUnique({ where: { userId: uid } });
    if (!link) return { ok: true };
    try {
        await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(open(link.token))}`, { method: "POST" });
    } catch {
        // gone from here either way; the person can also remove access in their Google account
    }
    await db.gmailLink.delete({ where: { userId: uid } });
    return { ok: true };
}

/** A form POST to Google; null when it refuses. */
async function google(url, form) {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form) });
    const body = await res.json().catch(() => null);
    return res.ok ? body : { error: body?.error ?? res.status };
}

// ---- reading -----------------------------------------------------------------------------------------------------

/** A fresh access token, or null after noting why on the link (Google expired or removed the access). */
async function accessToken(link) {
    const t = await google("https://oauth2.googleapis.com/token", {
        client_id: config.googleClientId,
        client_secret: config.googleClientSecret,
        refresh_token: open(link.token),
        grant_type: "refresh_token",
    });
    if (t?.access_token) return t.access_token;
    const error = t?.error === "invalid_grant" ? "Google ended the connection (it does every 7 days while the app is unverified). Connect Gmail again." : "Could not reach Gmail. It will try again later.";
    await db.gmailLink.update({ where: { userId: link.userId }, data: { error } });
    return null;
}

/** The email's text: the plain part when there is one, else the HTML part without its tags. */
function textOf(payload) {
    const parts = [];
    const walk = (p) => {
        if (!p) return;
        if (p.body?.data) parts.push({ type: p.mimeType, data: Buffer.from(p.body.data, "base64url").toString("utf8") });
        (p.parts || []).forEach(walk);
    };
    walk(payload);
    const plain = parts.find((p) => p.type === "text/plain");
    if (plain) return plain.data;
    const html = parts.find((p) => p.type === "text/html")?.data ?? "";
    return html
        .replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ")
        .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, "\n")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
        .replace(/[ \t]+/g, " ");
}

// India time, for alerts that give no date of their own
const indiaDay = (ms) => new Date(ms + 5.5 * 3600000).toISOString().slice(0, 10);

/** The accounts this person may file alerts into (their own and joint ones), with their family's rules and categories. */
async function targets(uid) {
    const { orgs, roles } = await access(uid);
    const writable = orgs.filter((o) => hasRole(roles, o.id, WRITE)).map((o) => o.id);
    const accounts = await db.account.findMany({
        where: { orgId: { in: writable }, alertDigits: { not: null }, OR: [{ ownerId: uid }, { ownerId: null }] },
    });
    const families = new Map();
    for (const a of accounts) {
        const root = rootOf(orgs, a.orgId);
        if (!families.has(root.id)) families.set(root.id, { rules: await rulesFor(root.id), categories: await categoriesFor(root.id) });
        Object.assign(a, { family: families.get(root.id), home: homeOf(orgs, a.orgId), canIncome: hasRole(roles, a.orgId, ADMIN) });
    }
    return accounts;
}

/** A category for an alert on this account: the account's rules, then the family's, then a guess, then Other. */
function categorise(alert, account) {
    const { rules, categories } = account.family;
    const list = [...rules.filter((r) => r.accountId === account.id), ...rules.filter((r) => !r.accountId)];
    const rule = firstRule(list, { texts: [alert.original, alert.description], amount: alert.amount, direction: alert.direction });
    const names = categories[alert.direction];
    if (rule && names.includes(rule.category)) return { category: rule.category, kind: rule.kind === "transfer" ? "transfer" : alert.transfer ? "transfer" : "normal" };
    const guess = guessCategory(`${alert.description} ${alert.original}`, names, alert.direction);
    return { category: guess ?? (names.includes("Other") ? "Other" : names[0]), kind: alert.transfer ? "transfer" : "normal" };
}

/**
 * Reads this person's new alert emails and files them. Returns {added, review, duplicates, read}.
 * `force` skips the two-minute pause between checks (the Check now button and the daily job pass it).
 */
export async function syncGmail(uid, force = false) {
    const link = await db.gmailLink.findUnique({ where: { userId: uid } });
    if (!link || !gmailReady()) return { added: 0, review: 0, duplicates: 0, read: 0 };
    if (!force && link.lastSyncAt && Date.now() - link.lastSyncAt.getTime() < 2 * 60000) return { added: 0, review: 0, duplicates: 0, read: 0, recent: true };
    const token = await accessToken(link);
    if (!token) return { added: 0, review: 0, duplicates: 0, read: 0, error: true };
    const started = new Date();
    // from the last check (less a day, as Gmail's "after:" counts whole seconds and mail can arrive late)
    const from = Math.floor(Math.max(link.since.getTime(), (link.lastSyncAt?.getTime() ?? 0) - DAY) / 1000);
    const q = `from:(${[...SENDERS, ...link.senders].join(" OR ")}) ${PRIVATE_QUERY} after:${from}`;
    const get = async (url) => {
        const res = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
        if (!res.ok) throw Object.assign(new Error("gmail"), { status: res.status });
        return res.json();
    };
    let ids = [];
    try {
        let page = null;
        do {
            const r = await get(`${GMAIL}/messages?${new URLSearchParams({ q, maxResults: "100", ...(page ? { pageToken: page } : {}) })}`);
            ids.push(...(r.messages ?? []).map((m) => m.id));
            page = r.nextPageToken;
        } while (page && ids.length < 300);
    } catch {
        await db.gmailLink.update({ where: { userId: uid }, data: { error: "Could not read Gmail. It will try again later." } });
        return { added: 0, review: 0, duplicates: 0, read: 0, error: true };
    }
    const seen = new Set((await db.emailSeen.findMany({ where: { userId: uid, messageId: { in: ids } }, select: { messageId: true } })).map((s) => s.messageId));
    ids = ids.filter((id) => !seen.has(id)).reverse(); // oldest first
    const accounts = await targets(uid);
    const out = { added: 0, review: 0, duplicates: 0, read: ids.length };
    const batches = new Map(); // account id -> the ImportBatch this check's entries join
    for (const id of ids) {
        let result = "ignored";
        // claim it first, so a check running at the same time can't add it too
        try {
            await db.emailSeen.create({ data: { userId: uid, messageId: id, result: "reading" } });
        } catch {
            continue;
        }
        try {
            const m = await get(`${GMAIL}/messages/${id}?format=full`);
            const header = (n) => m.payload?.headers?.find((h) => h.name.toLowerCase() === n)?.value ?? "";
            const subject = header("subject"), text = textOf(m.payload);
            const alert = PRIVATE_TEXT.test(`${subject}\n${text}`) ? null : readAlert({ subject, text });
            if (alert) {
                alert.date ??= indiaDay(Number(m.internalDate));
                result = await file(uid, id, alert, accounts, batches);
                if (result === "added") out.added++;
                else if (result === "review") out.review++;
                else if (result === "duplicate") out.duplicates++;
            }
        } catch {
            await db.emailSeen.delete({ where: { userId_messageId: { userId: uid, messageId: id } } }).catch(() => {});
            continue; // the next check tries it again
        }
        await db.emailSeen.update({ where: { userId_messageId: { userId: uid, messageId: id } }, data: { result } });
    }
    await db.gmailLink.update({ where: { userId: uid }, data: { lastSyncAt: started, error: null } });
    return out;
}

/** Files one alert: an entry, a duplicate to skip, or a line in the review list. Returns "added" | "duplicate" | "review" | "ignored". */
async function file(uid, messageId, alert, accounts, batches) {
    const matches = accounts.filter((a) => sameAccount(a.alertDigits, alert.digits));
    const account = matches.length === 1 ? matches[0] : null;
    const review = async (reason) => {
        await db.emailPending.upsert({
            where: { userId_messageId: { userId: uid, messageId } },
            create: {
                userId: uid, messageId, reason, date: new Date(alert.date), amount: alert.amount.toFixed(2), direction: alert.direction,
                kind: alert.transfer ? "transfer" : "normal", description: alert.description, digits: alert.digits,
            },
            update: {},
        });
        return "review";
    };
    if (!account)
        return review(matches.length ? `More than one account uses the number ${alert.digits}` : `No account uses the number ${alert.digits} yet`);
    // only house owners record income (a member's salary alert is theirs to keep out of the family books)
    if (alert.direction === "in" && !account.canIncome) return "ignored";
    // already there (added by hand or from a statement): the same amount, same direction, within a few days
    const day = new Date(alert.date);
    const near = await db.txn.findMany({
        where: {
            accountId: account.id,
            direction: alert.direction,
            date: { gte: new Date(day.getTime() - NEAR_DAYS * DAY), lte: new Date(day.getTime() + NEAR_DAYS * DAY) },
            OR: [{ importId: null }, { import: { email: false } }],
        },
        select: { amount: true, origAmount: true },
    });
    if (near.some((t) => Math.abs(Number(t.origAmount ?? t.amount) - alert.amount) < 0.005)) return "duplicate";
    const { category, kind } = categorise(alert, account);
    const money = await convert(alert.amount, account.currency, account.home, alert.date);
    if (!batches.has(account.id))
        batches.set(account.id, (await db.importBatch.create({ data: { accountId: account.id, userId: uid, source: "Gmail alerts", email: true } })).id);
    await db.txn.create({
        data: { accountId: account.id, date: day, ...money, direction: alert.direction, kind, category, note: alert.description, importId: batches.get(account.id) },
    });
    return "added";
}

/** The daily job: checks every connected Gmail. */
export async function syncAll() {
    const links = await db.gmailLink.findMany({ select: { userId: true } });
    let added = 0;
    for (const { userId } of links) {
        try {
            added += (await syncGmail(userId, true)).added;
        } catch {
            // one person's failure doesn't stop the rest
        }
    }
    return { gmail: links.length, added };
}

// ---- the review list ---------------------------------------------------------------------------------------------

/** Alerts waiting for this person, newest first. */
export const pendingAlerts = async (uid) =>
    (await db.emailPending.findMany({ where: { userId: uid }, orderBy: { date: "desc" }, take: 100 })).map((p) => ({
        id: p.id,
        date: p.date.toISOString().slice(0, 10),
        amount: Number(p.amount),
        direction: p.direction,
        kind: p.kind,
        description: p.description,
        digits: p.digits,
        reason: p.reason,
    }));

/** POST /gmail/alerts/:id {accountId, category}: adds a waiting alert as an entry, with the usual checks. */
export async function addPending(uid, id, body) {
    const p = await db.emailPending.findUnique({ where: { id } });
    if (!p || p.userId !== uid) fail(404, "That alert is gone");
    await createEntry(uid, {
        accountId: body.accountId,
        direction: p.direction,
        amount: Number(p.amount),
        date: p.date.toISOString().slice(0, 10),
        kind: p.kind,
        category: body.category,
        note: p.description,
    });
    await db.emailPending.delete({ where: { id } });
    await db.emailSeen.updateMany({ where: { userId: uid, messageId: p.messageId }, data: { result: "added" } });
    return { ok: true };
}

/** DELETE /gmail/alerts/:id: drops a waiting alert. */
export async function dismissPending(uid, id) {
    const p = await db.emailPending.findUnique({ where: { id } });
    if (!p || p.userId !== uid) fail(404, "That alert is gone");
    await db.emailPending.delete({ where: { id } });
    return { ok: true };
}
