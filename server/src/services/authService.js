import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { db } from "../db.js";
import { fail } from "../errors.js";

/** A 7-day login token for this user. */
export const tokenFor = (id) => ({
    token: jwt.sign({ id }, config.jwtSecret, { expiresIn: "7d" }),
});

/** Creates a user and their own family group, where they are the Super Owner. */
export async function register({ email, password, code, name }) {
    if (code !== config.inviteCode) fail(403, "Wrong invite code");
    if (!email || !password || password.length < 10)
        fail(400, "Use an email and a password of 10+ characters");
    const user = await db.user.create({
        data: {
            name: String(name || "").trim() || null,
            email: email.toLowerCase(),
            pass: await bcrypt.hash(password, 12),
            memberships: {
                create: {
                    role: "owner",
                    org: { create: { type: "group", name: "My family" } },
                },
            },
        },
    });
    return tokenFor(user.id);
}

export async function login({ email, password }) {
    const user = await db.user.findUnique({
        where: { email: String(email || "").toLowerCase() },
    });
    if (!user || !(await bcrypt.compare(password || "", user.pass)))
        fail(401, "Wrong email or password");
    return tokenFor(user.id);
}
