// Houses and the organisation tree. Only the Super Owner adds, moves or deletes houses.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { below } from "../utils/tree.js";
import { access, need, ADMIN, SUPER } from "./accessService.js";

/** Every org the user can reach (their own tree, plus houses shared with them). */
export async function listTree(uid) {
    const { orgs, roles } = await access(uid);
    return orgs.filter((o) => roles.has(o.id));
}

/** parent = the group makes a sister house; parent = a house makes a sub-house. */
export async function createHouse(uid, { parentId, name }) {
    await need(uid, parentId, SUPER);
    return db.org.create({ data: { parentId, type: "house", name } });
}

export async function moveHouse(uid, id, { parentId }) {
    const { orgs } = await need(uid, id, SUPER);
    await need(uid, parentId, SUPER);
    if (below(orgs, id).includes(parentId))
        fail(400, "A house cannot sit under itself");
    await db.org.update({ where: { id, type: "house" }, data: { parentId } });
    return { ok: true };
}

/** Super Owners and house owners may rename the org they manage. */
export async function rename(uid, id, { name }) {
    await need(uid, id, ADMIN);
    const clean = String(name || "").trim();
    if (!clean) fail(400, "Enter a name");
    await db.org.update({ where: { id }, data: { name: clean } });
    return { ok: true };
}

/** Deletes a house, the houses under it, and all their accounts, entries, members and sharing. */
export async function removeHouse(uid, id) {
    const { orgs } = await need(uid, id, SUPER);
    if (orgs.find((o) => o.id === id).type !== "house")
        fail(400, "Only houses can be deleted");
    const ids = below(orgs, id);
    await db.$transaction([
        db.txn.deleteMany({ where: { account: { orgId: { in: ids } } } }),
        // Entries elsewhere that pointed at a deleted house become ordinary entries.
        db.txn.updateMany({
            where: { counterOrgId: { in: ids } },
            data: { counterOrgId: null },
        }),
        db.account.deleteMany({ where: { orgId: { in: ids } } }),
        db.membership.deleteMany({ where: { orgId: { in: ids } } }),
        db.orgLink.deleteMany({
            where: {
                OR: [{ orgId: { in: ids } }, { viewerOrgId: { in: ids } }],
            },
        }),
        db.category.deleteMany({ where: { orgId: { in: ids } } }),
        db.grant.deleteMany({ where: { orgId: { in: ids } } }),
        ...[...ids]
            .reverse()
            .map((orgId) => db.org.delete({ where: { id: orgId } })), // children before parents
    ]);
    return { ok: true };
}
