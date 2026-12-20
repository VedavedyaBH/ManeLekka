// Shared views: the Super Owner lets a house owner look at another house, read only.
// level 'expenses' = expenses only, 'both' = expenses and income.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { below, rootOf } from "../utils/tree.js";
import { need, SUPER } from "./accessService.js";

export async function giveAccess(uid, orgId, { userId, level }) {
    const { orgs } = await need(uid, orgId, SUPER);
    if (orgs.find((o) => o.id === orgId).type !== "house")
        fail(400, "Choose a house");
    if (!userId || !["expenses", "both"].includes(level))
        fail(400, "Choose a house owner and what they can see");
    const isHouseOwner = await db.membership.findFirst({
        where: {
            userId,
            role: "admin",
            orgId: { in: below(orgs, rootOf(orgs, orgId).id) },
        },
    });
    if (!isHouseOwner) fail(400, "Only house owners can be given this access");
    const key = { userId, orgId };
    await db.grant.upsert({
        where: { userId_orgId: key },
        create: { ...key, level },
        update: { level },
    });
    return { ok: true };
}

export async function revokeAccess(uid, orgId, userId) {
    await need(uid, orgId, SUPER);
    await db.grant.deleteMany({ where: { orgId, userId } });
    return { ok: true };
}
