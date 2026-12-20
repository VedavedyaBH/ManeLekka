// Passwords: change while signed in, reset with an emailed code ("Forgot password"), and
// one-time reset codes a Super Owner creates for a family member.
//
// Codes are stored only as an HMAC (keyed with JWT_SECRET), work once, expire, and allow
// MAX_TRIES wrong guesses. Any change or reset sets passwordChangedAt, which signs the user
// out everywhere else (see middleware/auth.js).
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { config } from "../config.js";
import { db } from "../db.js";
import { fail } from "../errors.js";
import { mailReady, sendResetEmail } from "../mailer.js";
import { label } from "../utils/labels.js";
import { below, rootOf } from "../utils/tree.js";
import { access, hasRole, SUPER } from "./accessService.js";
import { tokenFor } from "./authService.js";

const EMAIL_TTL = 10 * 60e3; // emailed codes last 10 minutes
const OWNER_TTL = 24 * 3600e3; // codes from a Super Owner last 24 hours
const RESEND_AFTER = 60e3; // at most one email a minute per account
const MAX_TRIES = 5;
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L: easy to read aloud

const hmac = (code) =>
    crypto.createHmac("sha256", config.jwtSecret).update(code).digest("hex");
const sameHash = (a, b) =>
    a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const cleanEmail = (email) => String(email || "").trim().toLowerCase();
/** Codes are compared without spaces or dashes and in upper case, so "k7m2-qx9p" works. */
const cleanCode = (code) => String(code || "").replace(/[\s-]/g, "").toUpperCase();

function checkNew(password) {
    // bcrypt only uses the first 72 bytes, so longer passwords would be silently cut.
    if (typeof password !== "string" || password.length < 10 || password.length > 72)
        fail(400, "Use a password of 10 to 72 characters");
}

/** Saves the new password, drops every reset code, signs out other sessions, and signs this one in. */
async function setPassword(userId, password) {
    const pass = await bcrypt.hash(password, 12);
    await db.$transaction([
        db.user.update({
            where: { id: userId },
            data: { pass, passwordChangedAt: new Date() },
        }),
        db.resetCode.deleteMany({ where: { userId } }),
    ]);
    return tokenFor(userId);
}

/** Signed in: change your own password. Needs the current one. */
export async function changePassword(uid, { current, password }) {
    const user = await db.user.findUnique({ where: { id: uid } });
    if (!(await bcrypt.compare(String(current || ""), user.pass)))
        fail(400, "Your current password is wrong");
    checkNew(password);
    return setPassword(uid, password);
}

/** Forgot password: email a 6-digit code. Replies the same whether or not the email is registered. */
export async function requestEmailCode({ email }) {
    if (!mailReady())
        fail(503, "Email reset isn't set up yet. Ask your Super Owner for a reset code.");
    const reply = {
        ok: true,
        message: "If that email is registered, a code is on its way. It works for 10 minutes.",
    };
    const user = await db.user.findUnique({ where: { email: cleanEmail(email) } });
    if (!user) return reply;
    const key = { userId_purpose: { userId: user.id, purpose: "email" } };
    const last = await db.resetCode.findUnique({ where: key });
    if (last && Date.now() - last.createdAt < RESEND_AFTER) return reply; // the earlier code still works
    const code = String(crypto.randomInt(0, 1e6)).padStart(6, "0");
    const data = {
        codeHash: hmac(code),
        expiresAt: new Date(Date.now() + EMAIL_TTL),
        attempts: 0,
        createdAt: new Date(),
    };
    await db.resetCode.upsert({
        where: key,
        create: { userId: user.id, purpose: "email", ...data },
        update: data,
    });
    try {
        await sendResetEmail(user.email, code);
    } catch (e) {
        console.error("Reset email failed:", e.message);
        await db.resetCode.delete({ where: key });
        fail(502, "Couldn't send the email. Try again in a few minutes.");
    }
    return reply;
}

/** Sets a new password with an emailed code or a code from the Super Owner, then signs in. */
export async function resetPassword({ email, code, password }) {
    checkNew(password);
    const wrong = () => fail(400, "That code is wrong or has expired");
    const user = await db.user.findUnique({ where: { email: cleanEmail(email) } });
    if (!user) wrong();
    const live = (
        await db.resetCode.findMany({ where: { userId: user.id } })
    ).filter((c) => c.expiresAt > new Date() && c.attempts < MAX_TRIES);
    const hash = hmac(cleanCode(code));
    if (!live.some((c) => sameHash(c.codeHash, hash))) {
        // Every wrong guess uses up a try on all of this user's codes.
        await db.resetCode.updateMany({
            where: { userId: user.id },
            data: { attempts: { increment: 1 } },
        });
        wrong();
    }
    return setPassword(user.id, password);
}

/**
 * Super Owner: a one-time code for a member of their family who can't reset by email.
 * Refused for anyone who also uses ManeLekka outside this family (other than their own empty
 * registration group): resetting them would open data the Super Owner has no right to see.
 */
export async function createOwnerCode(uid, orgId, userId) {
    const { orgs, roles } = await access(uid);
    if (!orgs.some((o) => o.id === orgId)) fail(403, "You do not have access");
    const root = rootOf(orgs, orgId);
    if (!hasRole(roles, root.id, SUPER))
        fail(403, "Only the Super Owner can create reset codes");
    if (userId === uid)
        fail(400, "Change your own password under Settings → Your account");

    const family = new Set(below(orgs, root.id));
    const [user, memberships, grants] = await Promise.all([
        db.user.findUnique({ where: { id: userId } }),
        db.membership.findMany({ where: { userId }, include: { org: true } }),
        db.grant.findMany({ where: { userId } }),
    ]);
    if (!user || !memberships.some((m) => family.has(m.orgId)))
        fail(404, "They aren't in this family");
    if (memberships.some((m) => family.has(m.orgId) && m.role === "owner"))
        fail(403, "A Super Owner resets their own password by email");
    const outside = `${label(user)} also uses ManeLekka outside this family, so they need to reset by email`;
    if (grants.some((g) => !family.has(g.orgId))) fail(403, outside);
    for (const m of memberships.filter((m) => !family.has(m.orgId))) {
        const ownGroup = m.role === "owner" && m.org.type === "group" && !m.org.parentId;
        const [houses, accounts, people] = ownGroup
            ? await Promise.all([
                  db.org.count({ where: { parentId: m.orgId } }),
                  db.account.count({ where: { orgId: m.orgId } }),
                  db.membership.count({ where: { orgId: m.orgId } }),
              ])
            : [1, 1, 1];
        if (!ownGroup || houses || accounts || people > 1) fail(403, outside);
    }

    const code = Array.from({ length: 8 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join("");
    const data = {
        codeHash: hmac(code),
        expiresAt: new Date(Date.now() + OWNER_TTL),
        attempts: 0,
        createdAt: new Date(),
    };
    await db.resetCode.upsert({
        where: { userId_purpose: { userId, purpose: "owner" } },
        create: { userId, purpose: "owner", ...data },
        update: data,
    });
    return { code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt: data.expiresAt };
}
