import { db } from "../db.js";
import { fail } from "../errors.js";

/** Changes the signed-in user's own display name. */
export async function renameSelf(uid, { name }) {
    const clean = String(name || "").trim();
    if (!clean || clean.length > 40)
        fail(400, "Use a name of 1 to 40 characters");
    await db.user.update({ where: { id: uid }, data: { name: clean } });
    return { ok: true };
}
