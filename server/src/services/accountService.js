// Bank accounts. Each belongs to a house and to a person (or is joint).
import { db } from "../db.js";
import { fail } from "../errors.js";
import { need, WRITE, SUPER } from "./accessService.js";
import { isCurrency } from "../utils/currencies.js";
import { homeOf } from "./fxService.js";

/**
 * Loads an account the user may act on: their own, a joint one, or (for the Super Owner)
 * a member's account that is not private. Also used by the entry service.
 * Returns the account plus `mine`, and the user's `orgs` and `roles` from accessService.
 */
export async function usableAccount(uid, id) {
    if (!id) fail(400, "Choose an account");
    const account = await db.account.findUnique({ where: { id } });
    if (!account) fail(404, "Account not found");
    const { orgs, roles } = await need(uid, account.orgId, WRITE);
    const mine = !account.ownerId || account.ownerId === uid;
    if (
        !mine &&
        (account.sharing === "private" ||
            !roles.get(account.orgId).includes("owner"))
    )
        fail(403, "Not your account");
    return { ...account, mine, orgs, roles }; // orgs and roles: the access data, so callers need not reload it
}

/** owner: 'me', 'joint', or a user id (Super Owner adding an account for a member). */
/** The number bank alert emails show for an account ("0516"), digits only; null to clear it. */
function readDigits(v) {
    const digits = String(v ?? "").replace(/\D/g, "");
    if (digits && (digits.length < 3 || digits.length > 20)) fail(400, "Enter at least the last 3 digits of the account or card, as alerts show them");
    return digits || null;
}

export async function createAccount(uid, orgId, { name, sharing, owner, currency, alertDigits }) {
    const { orgs } = await need(uid, orgId, WRITE);
    const cur = currency ? String(currency).toUpperCase() : homeOf(orgs, orgId); // the family's, unless chosen
    if (!isCurrency(cur)) fail(400, "Choose a currency");
    const ownerId = owner === "joint" ? null : owner === "me" ? uid : owner;
    if (!String(name || "").trim()) fail(400, "Enter an account name");
    if (ownerId !== uid && sharing === "private")
        fail(400, "Only your own account can be private");
    if (ownerId && ownerId !== uid) {
        await need(uid, orgId, SUPER);
        await need(ownerId, orgId, WRITE); // the member must be able to use the house
    }
    await db.account.create({ data: { orgId, ownerId, name, sharing, currency: cur, alertDigits: readDigits(alertDigits) } });
    return { ok: true };
}

export async function updateAccount(uid, id, body) {
    const account = await usableAccount(uid, id);
    const name = String(body.name || "").trim();
    const sharing = body.sharing || account.sharing;
    if (!name) fail(400, "Enter an account name");
    if (!account.mine && sharing !== account.sharing)
        fail(403, "Only the account holder can change sharing");
    if (!account.ownerId && sharing === "private")
        fail(400, "A joint account cannot be private");
    const data = { name, sharing };
    // for Gmail alerts: only the holder's (or a joint account's) alerts are filed here, so only they set it
    if (body.alertDigits !== undefined && account.mine) data.alertDigits = readDigits(body.alertDigits);
    // the currency only changes while the account is empty: its entries were converted at their own rates
    if (body.currency && body.currency !== account.currency) {
        if (!isCurrency(body.currency)) fail(400, "Choose a currency");
        if (await db.txn.count({ where: { accountId: id } }))
            fail(400, "The currency can only change before the account has entries. Add a new account for the other currency.");
        data.currency = body.currency;
    }
    await db.account.update({ where: { id }, data });
    return { ok: true };
}

/** Sets the balance the account had before its first entry here (for net worth). The holder, or anyone on a joint one. */
export async function setOpening(uid, id, body) {
    const account = await usableAccount(uid, id);
    if (!account.mine) fail(403, "Only the account holder can set this");
    const n = Number(body?.opening);
    if (body?.opening === "" || !Number.isFinite(n) || Math.abs(n) >= 1e12) fail(400, "Enter the starting balance");
    await db.account.update({ where: { id }, data: { opening: Math.round(n * 100) / 100 } });
    return { ok: true };
}

/** Deletes the account and all of its entries. */
export async function removeAccount(uid, id) {
    const account = await usableAccount(uid, id);
    await db.$transaction([
        db.txn.deleteMany({ where: { accountId: account.id } }),
        db.account.delete({ where: { id: account.id } }),
    ]);
    return { ok: true };
}
