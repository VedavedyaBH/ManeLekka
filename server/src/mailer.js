// Sends email through Gmail with an app password (GMAIL_USER and GMAIL_APP_PASSWORD).
// Without both, email features are switched off and callers should say so.
import nodemailer from "nodemailer";
import { config } from "./config.js";

let transport;

/** True when Gmail is configured. */
export const mailReady = () => !!(config.gmailUser && config.gmailAppPassword);

/** Emails a password reset code. Throws if Gmail rejects the message. */
export async function sendResetEmail(to, code) {
    transport ??= nodemailer.createTransport({
        service: "gmail",
        auth: { user: config.gmailUser, pass: config.gmailAppPassword },
    });
    await transport.sendMail({
        from: `"ManeLekka" <${config.gmailUser}>`,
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
