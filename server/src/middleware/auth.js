import jwt from "jsonwebtoken";
import rateLimit from "express-rate-limit";
import { config } from "../config.js";

/** Slows down password guessing on the login and register routes. */
export const authLimiter = rateLimit({ windowMs: 15 * 60e3, limit: 20 });

/** Reads the Bearer token and puts the user's id on req.uid. */
export function requireAuth(req, res, next) {
    try {
        req.uid = jwt.verify(
            req.headers.authorization?.slice(7),
            config.jwtSecret,
        ).id;
        next();
    } catch {
        res.status(401).json({ error: "Sign in again" });
    }
}
