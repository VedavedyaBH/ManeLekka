// "Associates": two separate families can share chosen totals (revenue, costs, net) with each other.
// The sharing side decides what the other side sees.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { period } from "../utils/dates.js";
import { access, need, ADMIN } from "./accessService.js";
import { totals } from "./reportService.js";
import { subtreeIds } from "./treeService.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function shareTotals(
    uid,
    orgId,
    { viewerOrgId, revenue, costs, net },
) {
    await need(uid, orgId, ADMIN);
    viewerOrgId = String(viewerOrgId || "").trim();
    if (
        !UUID.test(viewerOrgId) ||
        !(await db.org.findUnique({ where: { id: viewerOrgId } }))
    )
        fail(404, "No organisation has that ID");
    if (viewerOrgId === orgId) fail(400, "Paste the other family's ID");
    const key = { orgId, viewerOrgId };
    const share = {
        shareRevenue: !!revenue,
        shareCosts: !!costs,
        shareNet: !!net,
    };
    await db.orgLink.upsert({
        where: { orgId_viewerOrgId: key },
        create: { ...key, ...share },
        update: share,
    });
    return { ok: true };
}

/** Stops sharing this org's totals with one other organisation. */
export async function stopSharing(uid, orgId, viewerOrgId) {
    await need(uid, orgId, ADMIN);
    const { count } = await db.orgLink.deleteMany({
        where: { orgId, viewerOrgId },
    });
    if (!count) fail(404, "Not sharing with that organisation");
    return { ok: true };
}

/** Who this org shares its totals with, and what each one sees (for the Settings screen). */
export async function sharedBy(orgId) {
    const links = await db.orgLink.findMany({
        where: { orgId },
        include: { viewerOrg: true },
        orderBy: { viewerOrg: { name: "asc" } },
    });
    return links.map((l) => ({
        viewerOrgId: l.viewerOrgId,
        name: l.viewerOrg.name,
        revenue: l.shareRevenue,
        costs: l.shareCosts,
        net: l.shareNet,
    }));
}

/** Totals other families have chosen to share with the orgs this user can reach. */
export async function sharedWithMe(uid, month) {
    const { roles } = await access(uid);
    const links = await db.orgLink.findMany({
        where: { viewerOrgId: { in: [...roles.keys()] } },
        include: { org: true },
    });
    return Promise.all(
        links.map(async (link) => {
            const ids = await subtreeIds(link.orgId);
            const t = await totals(ids, null, period(month), true);
            // Income and net are only passed on to a Super Owner of the receiving side.
            const isSuper = roles.get(link.viewerOrgId).includes("owner");
            const revenue = isSuper && link.shareRevenue,
                net = isSuper && link.shareNet;
            return {
                id: link.id,
                name: link.org.name,
                revenue: revenue ? t.revenue : null,
                costs: link.shareCosts ? t.costs : null,
                net: net ? t.net : null,
            };
        }),
    );
}
