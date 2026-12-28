import jwt from "jsonwebtoken";
import rateLimit from "express-rate-limit";
import { config } from "../config.js";
import { db } from "../db.js";

/** Slows down password guessing on the login and register routes. */
export const authLimiter = rateLimit({
    windowMs: 15 * 60e3,
    limit: 20,
    message: { error: "Too many tries. Wait 15 minutes and try again." }, // JSON, like every other error
});

/** Statement imports write up to 500 entries each, so they get their own, looser limit. */
export const importLimiter = rateLimit({
    windowMs: 15 * 60e3,
    limit: 30,
    message: { error: "Too many imports. Wait 15 minutes and try again." },
});

/** The chat shares the app's free Gemini requests, so one person can't use them all up. Counted per person. */
export const chatLimiter = rateLimit({
    windowMs: 15 * 60e3,
    limit: 40,
    keyGenerator: (req) => req.uid, // the route comes after requireAuth
    message: { error: "That was a lot of messages. Wait 15 minutes and try again." },
});

/**
 * Reads the Bearer token and puts the user's id on req.uid. A token issued before the user's
 * last password change is refused, so changing or resetting a password signs out everywhere else.
 */
export async function requireAuth(req, res, next) {
    const signInAgain = () => res.status(401).json({ error: "Sign in again" });
    let token;
    try {
        token = jwt.verify(req.headers.authorization?.slice(7), config.jwtSecret);
    } catch {
        return signInAgain();
    }
    const user = await db.user.findUnique({
        where: { id: token.id },
        select: { passwordChangedAt: true },
    });
    const changed = user?.passwordChangedAt;
    if (!user || (changed && token.iat < Math.floor(changed / 1000)))
        return signInAgain();
    req.uid = token.id;
    next();
}
