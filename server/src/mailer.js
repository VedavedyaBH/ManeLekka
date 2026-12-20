// Sends email through Gmail with an app password (GMAIL_USER and GMAIL_APP_PASSWORD).
// Without both, email features are switched off and callers should say so.
import nodemailer from "nodemailer";
import { config } from "./config.js";

let transport;

/** True when Gmail is configured. */
export const mailReady = () => !!(config.gmailUser && config.gmailAppPassword);

/** Emails a password reset code. Throws if Gmail rejects the message. */
export async function sendResetEmail(to, code) {
    await send({
        to,
        subject: `Your ManeLekka code: ${code}`,
        text:
            `Your ManeLekka password reset code is ${code}.\n\n` +
            "It works once, for the next 10 minutes. " +
            "If you didn't ask for it, ignore this email: your password stays the same.",
        html:
            `<p>Your ManeLekka password reset code is</p>` +
            `<p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p>` +
            "<p>It works once, for the next 10 minutes. If you didn't ask for it, " +
            "ignore this email: your password stays the same.</p>",
    });
}

const send = (message) => {
    transport ??= nodemailer.createTransport({
        service: "gmail",
        auth: { user: config.gmailUser, pass: config.gmailAppPassword },
    });
    return transport.sendMail({ from: `"ManeLekka" <${config.gmailUser}>`, ...message });
};
const visit = () => (config.appUrl ? `\n\n${config.appUrl}` : "");

/**
 * Tells the app's own mailbox (GMAIL_USER) about a new invite request. Plain text only: the
 * visitor typed the name and note, so nothing they wrote is rendered as HTML or becomes a link.
 */
export const sendInviteRequestNotice = ({ name, email, message }) =>
    send({
        to: config.gmailUser,
        subject: `Invite request from ${name}`,
        text:
            `${name} <${email}> asked to join ManeLekka.\n\n` +
            (message ? `Their note:\n${message}\n\n` : "") +
            "Approve or reject it in ManeLekka: sign in as an app admin, then open Invitations." +
            visit(),
    });

/** Sends an approved person their personal invite code. */
export const sendInviteCode = ({ name, email, code, days }) =>
    send({
        to: email,
        subject: "Your ManeLekka invite",
        text:
            `Hi ${name},\n\nYou're invited to ManeLekka. Your invite code is:\n\n    ${code}\n\n` +
            `It works once, only with this email address (${email}), for the next ${days} days. ` +
            'Open ManeLekka, choose "Sign in", then "Create an account", and enter it as the invite code.' +
            visit(),
    });

/** A monthly or quarterly statement (built in statementMailService; every name in it is escaped there). */
export const sendStatement = ({ to, subject, html, text }) => send({ to, subject, html, text });
