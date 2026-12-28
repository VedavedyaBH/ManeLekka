// Builds the single payload the Overview and Settings screens read: totals, charts, entries,
// accounts, team and sharing information, already filtered for what this user may see.
import { db } from "../db.js";
import { period } from "../utils/dates.js";
import { label } from "../utils/labels.js";
import { below, rootOf, withAncestors } from "../utils/tree.js";
import { need, hasRole, seesAll, SUPER, WRITE, ADMIN } from "./accessService.js";
import { CURRENCIES } from "../utils/currencies.js";
import { aiReady } from "./aiService.js";
import { categoriesFor } from "./categoryService.js";
import { sharedBy } from "./linkService.js";
import { isAppAdmin } from "./inviteService.js";
import { rulesFor, canEditRule } from "./ruleService.js";
import { netWorthFor } from "./netWorthService.js";
import { shares } from "./splitService.js";
import {
    totals,
    contributions,
    history,
    spendByCategory,
    visibleTo,
    linkedCategories,
} from "./reportService.js";

/** Unique [id, name] pairs, the shape the client's dropdowns expect. */
const pairs = (rows) => [
    ...new Map(rows.map((m) => [m.userId, [m.userId, label(m.user)]])).values(),
];

/** scope "mine": the figures and entries of accounts this user holds; anything else: the whole house as they may see it. */
export async function getOverview(uid, id, month, scope) {
    const mine = scope === "mine";
    const { orgs, roles } = await need(uid, id);
    const has = (orgId, allowed) => hasRole(roles, orgId, allowed);
    const all = seesAll(roles, id); // may see everyone's income here
    const isSuper = has(id, SUPER);
    const org = orgs.find((o) => o.id === id);
    const root = rootOf(orgs, id);

    const ids = below(orgs, id);
    const { where, listWhere, ...sums } = await totals(ids, uid, period(month), all, mine);
    const people = await contributions(where);

    // --- accounts: what each one lets this user do ---------------------------------------------
    const accountRows = await db.account.findMany({
        where: { orgId: { in: ids }, OR: visibleTo(uid) },
        include: { owner: true },
        orderBy: { name: "asc" },
    });
    const accounts = accountRows.map((a) => {
        const mine = a.ownerId === uid || (!a.ownerId && has(a.orgId, WRITE));
        const usable = has(a.orgId, WRITE) && (mine || has(a.orgId, SUPER));
        return {
            id: a.id,
            name: a.name,
            sharing: a.sharing,
            currency: a.currency,
            card: a.card, // a credit card
            owner: a.owner ? label(a.owner) : "Joint",
            usable,
            canRules: usable && has(a.orgId, ADMIN), // may add import rules for this account
            canShare: mine && usable,
            canSetBalance: mine && usable, // holder, or anyone on a joint account: may anchor it on a statement's closing balance
            canDelete: usable,
        };
    });

    // --- entries list: summary accounts count in totals, but only shared ones list their entries ---
    const entryRows = await db.txn.findMany({
        where: {
            AND: [
                listWhere,
                { account: { OR: [{ sharing: "shared" }, { ownerId: uid }] } },
            ],
        },
        include: {
            account: { include: { owner: true } },
            counterOrg: { select: { name: true } },
            orderItems: { include: { order: { select: { userId: true, number: true } } }, orderBy: { amount: "desc" } },
            import: { select: { id: true, source: true, createdAt: true, _count: { select: { txns: true } } } },
        },
        orderBy: { date: "desc" },
        take: 1000, // the Overview shows them 25 to a page
    });
    const entries = entryRows
        .filter(
            (t) => all || t.direction === "out" || t.account.ownerId === uid,
        )
        .map((t) => ({
            id: t.id,
            date: t.date.toISOString().slice(0, 10),
            accountId: t.accountId,
            account: t.account.name,
            holder: t.account.owner ? label(t.account.owner) : "Joint", // whose account
            house: orgs.find((o) => o.id === t.account.orgId)?.name,
            category: t.category,
            note: t.note,
            direction: t.direction,
            kind: t.kind, // normal | transfer | interhouse
            otherHouse: t.counterOrg?.name ?? null,
            amount: Number(t.amount), // in the home currency
            // an account in another currency: the amount as the bank shows it, and the rate used
            orig: t.currency ? { amount: Number(t.origAmount), currency: t.currency, rate: Number(t.rate) } : null,
            // a shop order: how its items divide the amount (everyone), and the items themselves (only who imported them)
            split: t.orderItems.length ? shares(t.orderItems, t.amount, t.category) : null,
            order: t.orderItems[0]?.order.userId === uid
                ? { number: t.orderItems[0].order.number, items: t.orderItems.map((i) => ({ id: i.id, name: i.name, quantity: i.quantity, amount: Number(i.amount), category: i.category })) }
                : null,
            // from a statement import: which one, and how many entries it added (for "delete the whole import")
            imported: t.import && {
                id: t.import.id,
                source: t.import.source,
                at: t.import.createdAt.toISOString().slice(0, 10),
                count: t.import._count.txns,
            },
            // the same people may edit (category, description) and delete
            canDelete:
                isSuper ||
                t.account.ownerId === uid ||
                (!t.account.ownerId && has(t.account.orgId, WRITE)),
        }));

    // --- people: who sits directly in this org, and who the Super Owner may pick as account holder ---
    const teamRows = await db.membership.findMany({
        where: { orgId: id },
        include: { user: true },
    });
    const roleName = { owner: "Super Owner", admin: "House owner" };
    const team = teamRows.map((m) => ({
        userId: m.userId,
        name: label(m.user),
        role: roleName[m.role] || m.role,
        canReset: isSuper && m.role !== "owner" && m.userId !== uid, // one-time password reset code
        canRemove:
            m.role !== "owner" &&
            (isSuper || (has(id, ["admin"]) && m.role !== "admin")),
    }));
    const holders = !isSuper
        ? []
        : await db.membership.findMany({
              where: {
                  orgId: { in: withAncestors(orgs, org) },
                  role: { not: "viewer" },
                  userId: { not: uid },
              },
              include: { user: true },
          });

    // --- shared views (Super Owner only): who may look at this house, and who could be added ---------
    const grantRows = !isSuper
        ? []
        : await db.grant.findMany({
              where: { orgId: id },
              include: { user: true },
          });
    const grants = grantRows.map((g) => ({
        userId: g.userId,
        name: label(g.user),
        level: g.level,
    }));
    const insideThisHouse = new Set(ids);
    const houseOwners = !isSuper
        ? []
        : await db.membership.findMany({
              where: { role: "admin", orgId: { in: below(orgs, root.id) } },
              include: { user: true },
          });
    const candidates = pairs(
        houseOwners.filter(
            (m) =>
                !insideThisHouse.has(m.orgId) &&
                !grants.some((g) => g.userId === m.userId),
        ),
    );

    // import rules: the family's, and those of accounts listed here (an account's own are tried first)
    const isSuperRoot = hasRole(roles, root.id, SUPER);
    const ruleAccounts = new Set(accounts.filter((a) => a.canRules).map((a) => a.id));
    const shown = new Set(accounts.map((a) => a.id));
    const rules = (await rulesFor(root.id))
        .filter((r) => !r.accountId || shown.has(r.accountId))
        .map((r) => ({ ...r, canEdit: canEditRule(r, isSuperRoot, ruleAccounts) }));

    return {
        // what this user is
        owner: all,
        superOwner: isSuper,
        appAdmin: await isAppAdmin(uid), // sees the Invitations screen
        role: isSuper
            ? "Super Owner"
            : has(id, ["admin"])
              ? "House Owner"
              : has(id, WRITE)
                ? "Member"
                : "Viewer",
        me: label(await db.user.findUnique({ where: { id: uid } })),
        project: root.name,
        // what this user may do
        ai: aiReady(), // the chat can read plain sentences and answer questions
        canAdd: has(id, WRITE),
        canIncome: has(id, ["owner", "admin"]),
        canManage: has(id, ["owner", "admin"]),
        canAddCategory: isSuperRoot,
        canAddRule: isSuperRoot || ruleAccounts.size > 0, // family rules, or rules for accounts they run
        // money: the family's home currency (every total is in it) and the ones accounts can be in
        currency: root.currency ?? "INR",
        currencies: CURRENCIES,
        canSetCurrency: isSuperRoot,
        // the numbers
        totals: all || mine ? sums : { revenue: sums.revenue, costs: sums.costs },
        scope: mine ? "mine" : "house",
        // holds an account here, so the Mine view and a personal balance sheet make sense
        hasOwn: (await db.account.count({ where: { orgId: { in: ids }, ownerId: uid } })) > 0,
        people: all
            ? people
            : people.map(({ name, expense }) => ({ name, expense })),
        history: await history(ids, uid, month, all, mine),
        spend: await spendByCategory(where),
        categories: await categoriesFor(root.id),
        // balance sheet headline (owners only: it includes everyone's income)
        balance:
            all || mine
                ? (({ total, cash, assets, liabilities }) => ({ total, cash, assets, liabilities }))(await netWorthFor(orgs, ids, uid, roles, mine))
                : null,
        rules, // import rules, applied while a statement is reviewed
        linked: await linkedCategories(id), // categories tied to an investment or loan: balance sheet moves
        // lists
        accounts,
        entries,
        team,
        grants,
        candidates,
        links: has(id, ["owner", "admin"]) ? await sharedBy(id) : [], // associates this org shares totals with
        members: pairs(holders),
    };
}
