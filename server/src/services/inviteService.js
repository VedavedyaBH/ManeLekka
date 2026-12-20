// Invitations: visitors ask to join from the landing page, an app admin (ADMIN_EMAILS) approves or
// rejects, and approval creates a personal one-time invite code for that email address.
// The shared INVITE_CODE keeps working too (for family members you invite yourself).
import { config } from "../config.js";
import { db } from "../db.js";
import { fail } from "../errors.js";
import { mailReady, sendInviteCode, sendInviteRequestNotice } from "../mailer.js";
import { cleanCode, hmac, newCode, sameHash } from "../utils/codes.js";

const CODE_DAYS = 14;
const MAX_PENDING = 200; // stop accepting requests if this many are waiting (spam guard)
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;
const NAME = /^[\p{L}][\p{L} .'-]{0,59}$/u; // letters, spaces and . ' - only: nothing that looks like a link

const reply = {
    ok: true,
    message: "Thanks. If your request is approved, you'll get an invite code by email.",
};

/** Landing page: ask for an invite. The reply is the same whatever happened, so it reveals nothing. */
export async function requestInvite({ name, email, message, website }) {
    if (website) return reply; // hidden field that only bots fill in
    name = String(name || "").trim().replace(/\s+/g, " ");
    email = String(email || "").trim().toLowerCase();
    message = String(message || "").trim().slice(0, 500) || null;
    if (!NAME.test(name)) fail(400, "Enter your name (letters only, up to 60)");
    if (!EMAIL.test(email)) fail(400, "Enter a valid email address");

    if (await db.user.findUnique({ where: { email } })) return reply; // already has an account
    const existing = await db.inviteRequest.findUnique({ where: { email } });
    if (existing?.status === "pending" || existing?.status === "used") return reply;
    if (existing?.status === "approved" && existing.expiresAt > new Date()) return reply; // code still valid
    if ((await db.inviteRequest.count({ where: { status: "pending" } })) >= MAX_PENDING)
        fail(503, "We're not taking new requests right now. Please try again later.");

    const data = { name, message, status: "pending", codeHash: null, expiresAt: null, decidedAt: null, createdAt: new Date() };
    await db.inviteRequest.upsert({ where: { email }, create: { email, ...data }, update: data });
    if (mailReady())
        await sendInviteRequestNotice({ name, email, message }).catch((e) =>
            console.error("Invite notice email failed:", e.message),
        ); // the request is saved either way and shows under Invitations
    return reply;
}

/** True if this user is an app admin (their email is in ADMIN_EMAILS). */
export async function isAppAdmin(uid) {
    if (!config.adminEmails.length) return false;
    const user = await db.user.findUnique({ where: { id: uid }, select: { email: true } });
    return !!user && config.adminEmails.includes(user.email);
}

async function needAdmin(uid) {
    if (!(await isAppAdmin(uid))) fail(403, "Only app admins can see invitations");
}

/** Admin: requests, waiting ones first, then the most recent. */
export async function listInvites(uid) {
    await needAdmin(uid);
    const rows = await db.inviteRequest.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
    const order = { pending: 0, approved: 1, used: 2, rejected: 3 };
    return {
        emailReady: mailReady(),
        requests: rows
            .sort((a, b) => order[a.status] - order[b.status])
            .map((r) => ({
                id: r.id,
                name: r.name,
                email: r.email,
                message: r.message,
                status: r.status,
                createdAt: r.createdAt,
                expiresAt: r.expiresAt,
                expired: r.status === "approved" && r.expiresAt <= new Date(),
            })),
    };
}

/** Admin: approve (or send a fresh code for an approved one). Emails the code when Gmail is set up. */
export async function approveInvite(uid, id) {
    await needAdmin(uid);
    const request = await db.inviteRequest.findUnique({ where: { id } });
    if (!request) fail(404, "Request not found");
    if (request.status === "used") fail(400, "They have already registered");
    if (await db.user.findUnique({ where: { email: request.email } }))
        fail(400, "Someone with this email has already registered");
    const { code, hash } = newCode();
    const expiresAt = new Date(Date.now() + CODE_DAYS * 86400e3);
    await db.inviteRequest.update({
        where: { id },
        data: { status: "approved", codeHash: hash, expiresAt, decidedAt: new Date() },
    });
    let emailed = false;
    if (mailReady()) {
        try {
            await sendInviteCode({ name: request.name, email: request.email, code, days: CODE_DAYS });
            emailed = true;
        } catch (e) {
            console.error("Invite code email failed:", e.message);
        }
    }
    return { code, expiresAt, emailed };
}

/** Admin: reject. They can ask again later. */
export async function rejectInvite(uid, id) {
    await needAdmin(uid);
    const { count } = await db.inviteRequest.updateMany({
        where: { id, status: { in: ["pending", "approved"] } },
        data: { status: "rejected", codeHash: null, expiresAt: null, decidedAt: new Date() },
    });
    if (!count) fail(404, "Request not found");
    return { ok: true };
}

/**
 * Registration check. Accepts the shared INVITE_CODE, or this email's own approved, unexpired code.
 * Returns the invite request id to mark as used once the account exists (null for the shared code).
 */
export async function checkInviteCode(email, code) {
    if (code && code === config.inviteCode) return null;
    const request = await db.inviteRequest.findUnique({ where: { email } });
    const valid =
        request?.status === "approved" &&
        request.expiresAt > new Date() &&
        sameHash(request.codeHash, hmac(cleanCode(code)));
    if (!valid) fail(403, "Wrong invite code");
    return request.id;
}

export const markInviteUsed = (id) =>
    id && db.inviteRequest.update({ where: { id }, data: { status: "used", codeHash: null } });
