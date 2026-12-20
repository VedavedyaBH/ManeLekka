// Exchange rates and home currencies. A family keeps its totals in one home currency (on its root group); an
// account can be in another, and each of its entries stores the rate used, so old totals never move.
// Rates come from a free public rates file (only the currency code and a date are sent) and are kept in FxRate,
// so each day is looked up once. When the lookup fails, people type the rate themselves.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { isCurrency } from "../utils/currencies.js";
import { need, SUPER } from "./accessService.js";
import { rootOf } from "../utils/tree.js";

const SOURCES = [
    (from, date) => `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${date}/v1/currencies/${from}.json`,
    (from, date) => `https://${date}.currency-api.pages.dev/v1/currencies/${from}.json`,
];
const iso = (d) => new Date(d).toISOString().slice(0, 10);
const today = () => iso(Date.now());

/** 1 `from` in `to` on that day (a later day than today means today), or null when no source answers. */
export async function rateOn(from, to, date) {
    if (from === to) return 1;
    let day = iso(date);
    if (day > today()) day = today();
    const kept = await db.fxRate.findUnique({ where: { base_quote_date: { base: from, quote: to, date: new Date(day) } } });
    if (kept) return Number(kept.rate);
    for (const url of SOURCES) {
        try {
            const res = await fetch(url(from.toLowerCase(), day), { signal: AbortSignal.timeout(5000) });
            if (!res.ok) continue;
            const rate = Number((await res.json())?.[from.toLowerCase()]?.[to.toLowerCase()]);
            if (!(rate > 0)) continue;
            const value = Math.round(rate * 1e8) / 1e8;
            await db.fxRate.upsert({
                where: { base_quote_date: { base: from, quote: to, date: new Date(day) } },
                create: { base: from, quote: to, date: new Date(day), rate: value },
                update: {},
            });
            return value;
        } catch {
            // try the next source
        }
    }
    // the newest rate kept before that day, so a balance sheet still shows something when the sources are down
    const older = await db.fxRate.findFirst({ where: { base: from, quote: to, date: { lte: new Date(day) } }, orderBy: { date: "desc" } });
    return older ? Number(older.rate) : null;
}

/** The home currency of the family that org `orgs` (from access) roots in. */
export const homeOf = (orgs, orgId) => rootOf(orgs, orgId).currency ?? "INR";

/** The home currency of the family an org belongs to, read from the database (for callers without access data). */
export async function homeOfOrg(orgId) {
    let org = await db.org.findUnique({ where: { id: orgId }, select: { parentId: true, currency: true } });
    while (org?.parentId) org = await db.org.findUnique({ where: { id: org.parentId }, select: { parentId: true, currency: true } });
    return org?.currency ?? "INR";
}

/** GET /fx?from=USD&to=INR&date=2026-12-01 -> {rate, date}. Any signed-in user; 502 when no source answers. */
export async function lookupRate(query) {
    const from = String(query.from ?? "").toUpperCase();
    const to = String(query.to ?? "").toUpperCase();
    if (!isCurrency(from) || !isCurrency(to)) fail(400, "Choose a currency");
    const date = /^\d{4}-\d{2}-\d{2}$/.test(query.date ?? "") ? query.date : today();
    const rate = await rateOn(from, to, date);
    if (!rate) fail(502, "Could not look up the exchange rate just now. Enter it yourself.");
    return { rate, date };
}

/**
 * The amount to store for an entry: {amount} in the home currency, plus {origAmount, currency, rate} when the
 * account is in another currency. `rate` is the one the person saw or typed; without it, that day's rate is looked up.
 */
export async function convert(amount, accountCurrency, home, date, rate) {
    if (accountCurrency === home) return { amount, origAmount: null, currency: null, rate: null };
    let r = Number(rate);
    if (!(r > 0)) r = await rateOn(accountCurrency, home, date);
    if (!(r > 0 && r < 1e7)) fail(400, `Enter the exchange rate from ${accountCurrency} to ${home}`);
    return {
        amount: (Math.round(Number(amount) * r * 100) / 100).toFixed(2),
        origAmount: Number(amount).toFixed(2),
        currency: accountCurrency,
        rate: Math.round(r * 1e8) / 1e8,
    };
}

/**
 * Sets the family's home currency (Super Owner of the root). Only before the family has entries: every stored
 * amount is in the home currency, so changing it later would make them all wrong. Accounts that were in the old home
 * currency move with it.
 */
export async function setHomeCurrency(uid, orgId, body) {
    const { orgs } = await need(uid, orgId);
    const root = rootOf(orgs, orgId);
    await need(uid, root.id, SUPER);
    const currency = String(body?.currency ?? "").toUpperCase();
    if (!isCurrency(currency)) fail(400, "Choose a currency");
    const ids = orgs.filter((o) => rootOf(orgs, o.id).id === root.id).map((o) => o.id);
    if (await db.txn.count({ where: { account: { orgId: { in: ids } } } }))
        fail(400, "The home currency can only be changed before the family has any entries. Add a separate account in the other currency instead.");
    await db.$transaction([
        db.account.updateMany({ where: { orgId: { in: ids }, currency: root.currency }, data: { currency } }),
        db.org.update({ where: { id: root.id }, data: { currency } }),
    ]);
    return { ok: true };
}
