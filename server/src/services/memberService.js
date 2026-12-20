// Adding and removing people in a house. House owners manage members; only the Super Owner names house owners.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { need, ADMIN, SUPER } from "./accessService.js";

export async function addMember(uid, orgId, { email, role }) {
    await need(uid, orgId, ADMIN);

    if (!["admin", "member", "viewer"].includes(role))
        fail(400, "Role: admin, member or viewer");

    if (role === "admin") await need(uid, orgId, SUPER);
    const user = await db.user.findUnique({
        where: { email: String(email || "").toLowerCase() },
    });

    if (!user) fail(404, "Ask them to register first");

    await db.membership.createMany({
        data: [{ userId: user.id, orgId, role }],
        skipDuplicates: true,
    });
    return { ok: true };
}

export async function removeMember(uid, orgId, userId) {
    const { roles } = await need(uid, orgId, ADMIN);
    const key = { userId_orgId: { userId, orgId } };
    const membership = await db.membership.findUnique({ where: key });

    if (!membership) fail(404, "Not a member here");

    if (membership.role === "owner")
        fail(403, "The Super Owner cannot be removed");

    if (membership.role === "admin" && !roles.get(orgId).includes("owner"))
        fail(403, "Only the Super Owner can remove a house owner");

    await db.membership.delete({ where: key });

    // Someone who is no longer a house owner anywhere loses their shared views too.
    const stillOwner = await db.membership.count({
        where: { userId, role: "admin" },
    });

    if (!stillOwner) await db.grant.deleteMany({ where: { userId } });
    
    return { ok: true };
}
