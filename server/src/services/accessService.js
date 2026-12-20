// Who may do what. Every other service starts by asking this one.
//
// Roles are stored per organisation (membership) and apply to everything below it:
//   owner   = Super Owner      admin  = house owner      member / viewer
// A Grant adds read-only access to another house, so it appears here as 'viewer'
// (plus 'viewall' when income is shared too).
import { db } from "../db.js";
import { fail } from "../errors.js";
import { below } from "../utils/tree.js";
import { familyOrgs } from "./treeService.js";

export const SUPER = ["owner"];
export const ADMIN = ["owner", "admin"];
export const WRITE = ["owner", "admin", "member"];

/**
 * Loads the family trees the user belongs to (not other families' orgs) and works out the
 * user's roles for each org they can reach.
 */
export async function access(uid) {
    const [memberships, grants] = await Promise.all([
        db.membership.findMany({ where: { userId: uid } }),
        db.grant.findMany({ where: { userId: uid } }),
    ]);
    const orgs = await familyOrgs(
        [...memberships, ...grants].map((x) => x.orgId),
    );
    const roles = new Map(); // orgId -> list of roles
    const add = (id, role) => roles.set(id, [...(roles.get(id) || []), role]);
    for (const m of memberships)
        for (const id of below(orgs, m.orgId)) add(id, m.role);
    for (const g of grants) {
        for (const id of below(orgs, g.orgId)) {
            add(id, "viewer");
            if (g.level === "both") add(id, "viewall");
        }
    }
    return { orgs, roles };
}

/** True if the user holds one of the allowed roles on this org. */
export const hasRole = (roles, orgId, allowed) =>
    !!roles.get(orgId)?.some((r) => allowed.includes(r));

/** True if the user may see everyone's income here (Super Owner, or a grant that includes income). */
export const seesAll = (roles, orgId) =>
    hasRole(roles, orgId, ["owner", "viewall"]);

/** Throws 403 unless the user holds one of the allowed roles (default: any access). Returns the access data. */
export async function need(uid, orgId, allowed = [...WRITE, "viewer"]) {
    const a = await access(uid);
    if (!hasRole(a.roles, orgId, allowed)) fail(403, "You do not have access");
    return a;
}
