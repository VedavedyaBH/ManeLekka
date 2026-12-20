// Loads only the part of the organisation table a request needs, instead of every family's orgs.
// Trees are a few levels deep, so walking them level by level takes only a few small queries.
import { db } from "../db.js";

/** The given orgs and every org below them, as full rows. */
async function descend(rootIds) {
    const orgs = await db.org.findMany({ where: { id: { in: rootIds } } });
    const seen = new Set(orgs.map((o) => o.id));
    let level = [...seen];
    while (level.length) {
        const children = (
            await db.org.findMany({ where: { parentId: { in: level } } })
        ).filter((o) => !seen.has(o.id));
        children.forEach((o) => seen.add(o.id));
        orgs.push(...children);
        level = children.map((o) => o.id);
    }
    return orgs;
}

/** Every org in the whole family trees (top-level group downwards) that contain these orgs. */
export async function familyOrgs(ids) {
    const roots = new Set();
    const seen = new Set();
    let level = [...new Set(ids)];
    // Walk up to the top-level groups...
    while (level.length) {
        level.forEach((id) => seen.add(id));
        const rows = await db.org.findMany({
            where: { id: { in: level } },
            select: { id: true, parentId: true },
        });
        level = [];
        for (const o of rows) {
            if (!o.parentId) roots.add(o.id);
            else if (!seen.has(o.parentId)) level.push(o.parentId);
        }
    }
    // ...then load everything under them.
    return roots.size ? descend([...roots]) : [];
}

/** An org's id plus the ids of every org below it. */
export const subtreeIds = async (id) => (await descend([id])).map((o) => o.id);
