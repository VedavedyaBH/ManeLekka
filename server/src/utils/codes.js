// One-time codes (password resets, invites): made random, stored only as an HMAC keyed with
// JWT_SECRET, and compared in constant time.
import crypto from "node:crypto";
import { config } from "../config.js";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L: easy to read aloud

export const hmac = (code) =>
    crypto.createHmac("sha256", config.jwtSecret).update(code).digest("hex");

export const sameHash = (a, b) =>
    !!a && !!b && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Codes are compared without spaces or dashes and in upper case, so "k7m2-qx9p" works. */
export const cleanCode = (code) => String(code || "").replace(/[\s-]/g, "").toUpperCase();

/** An 8-character code shown as "K7M2-QX9P". Returns { code, hash }. */
export function newCode() {
    const raw = Array.from({ length: 8 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join("");
    return { code: `${raw.slice(0, 4)}-${raw.slice(4)}`, hash: hmac(raw) };
}

/** A 6-digit code for email. Returns { code, hash }. */
export function newDigits() {
    const code = String(crypto.randomInt(0, 1e6)).padStart(6, "0");
    return { code, hash: hmac(code) };
}
