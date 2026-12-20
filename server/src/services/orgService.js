// Houses and the organisation tree. Only the Super Owner adds, moves or deletes houses.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { below, rootOf } from "../utils/tree.js";
import { access, need, ADMIN, SUPER } from "./accessService.js";

/**
 * The organisation tree for the sidebar: every org the user can reach, plus the orgs above them
 * marked `locked` (name only, so a house owner sees "Gokula" above their houses without its data).
 * A user's own registration group is left out while it is empty and they belong to another family.
 */
export async function listTree(uid) {
    const { orgs, roles } = await access(uid);
    const reachable = orgs.filter((o) => roles.has(o.id));

    const ownEmpty = new Set();
    for (const g of reachable.filter((o) => !o.parentId && roles.get(o.id).includes("owner"))) {
        const elsewhere = reachable.some((o) => rootOf(orgs, o.id).id !== g.id);
        if (!elsewhere || orgs.some((o) => o.parentId === g.id)) continue;
        const [accounts, people] = await Promise.all([
            db.account.count({ where: { orgId: g.id } }),
            db.membership.count({ where: { orgId: g.id } }),
        ]);
        if (!accounts && people === 1) ownEmpty.add(g.id);
    }

    const shown = reachable.filter((o) => !ownEmpty.has(o.id));
    const locked = new Map();
    for (const o of shown) {
        for (let p = orgs.find((x) => x.id === o.parentId); p; p = orgs.find((x) => x.id === p.parentId))
            if (!roles.has(p.id)) locked.set(p.id, { id: p.id, parentId: p.parentId, type: p.type, name: p.name, locked: true });
    }
    return [...shown, ...locked.values()];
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
        db.holding.deleteMany({ where: { orgId: { in: ids } } }),
        db.rule.deleteMany({ where: { orgId: { in: ids } } }),
        db.grant.deleteMany({ where: { orgId: { in: ids } } }),
        ...[...ids]
            .reverse()
            .map((orgId) => db.org.delete({ where: { id: orgId } })), // children before parents
    ]);
    return { ok: true };
}
