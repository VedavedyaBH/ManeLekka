// Expense and income categories. A few defaults are built in; the Super Owner can add more.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { rootOf } from "../utils/tree.js";
import { need, SUPER } from "./accessService.js";

const DEFAULTS = {
    out: [
        "Rent",
        "Groceries",
        "Utilities",
        "School fees",
        "Travel",
        "Health",
        "Dining",
        "Support",
        "Investments",
        "Loan payment",
        "Credit card bill",
        "Other",
    ],
    in: [
        "Salary",
        "Freelance",
        "Rent received",
        "Interest",
        "Investment sold",
        "Loan received",
        "Support",
        "Other",
    ],
};

/** Categories for a group: defaults plus the custom ones (also listed separately so they can be deleted). */
export async function categoriesFor(groupId) {
    const custom = await db.category.findMany({ where: { orgId: groupId } });
    const list = (dir) => [
        ...new Set([
            ...DEFAULTS[dir],
            ...custom.filter((c) => c.direction === dir).map((c) => c.name),
        ]),
    ];
    return {
        out: list("out"),
        in: list("in"),
        custom: custom.map((c) => ({ direction: c.direction, name: c.name })),
    };
}

/** Finds the group an org belongs to and checks the user is its Super Owner. */
async function superOwnerGroup(uid, orgId) {
    const { orgs } = await need(uid, orgId);
    const root = rootOf(orgs, orgId);
    await need(uid, root.id, SUPER);
    return root;
}

export async function addCategory(uid, orgId, { name, direction }) {
    const root = await superOwnerGroup(uid, orgId);
    const clean = String(name || "").trim();
    if (!clean) fail(400, "Enter a category name");
    await db.category.createMany({
        data: [{ orgId: root.id, direction, name: clean }],
        skipDuplicates: true,
    });
    return { ok: true };
}

export async function removeCategory(uid, orgId, { name, direction }) {
    const root = await superOwnerGroup(uid, orgId);
    await db.category.deleteMany({
        where: { orgId: root.id, direction, name },
    });
    return { ok: true };
}
