// Import rules: "when a statement line's description contains 'paytm', file it under Investments as a transfer".
// Kept on the family's root group and applied in the browser while a statement is reviewed (first match wins).
// The Super Owner manages them, like categories.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { rootOf } from "../utils/tree.js";
import { need, SUPER } from "./accessService.js";
import { categoriesFor } from "./categoryService.js";

const OPS = { text: ["contains", "starts", "is"], amount: ["is", "between"] };
const MAX_RULES = 200;

/** The rules of a family, oldest first (the order they are tried in). */
export const rulesFor = async (groupId) =>
    (await db.rule.findMany({ where: { orgId: groupId }, orderBy: { createdAt: "asc" } })).map((r) => ({
        id: r.id,
        field: r.field,
        op: r.op,
        value: r.value,
        value2: r.value2,
        direction: r.direction,
        category: r.category,
        kind: r.kind,
    }));

async function superRoot(uid, orgId) {
    const { orgs } = await need(uid, orgId);
    const root = rootOf(orgs, orgId);
    await need(uid, root.id, SUPER);
    return root;
}

const money = (v) => {
    const n = Number(String(v ?? "").replace(/[,₹\s]/g, ""));
    if (!(n > 0) || n >= 1e12) fail(400, "Enter an amount above zero");
    return String(Math.round(n * 100) / 100);
};

export async function addRule(uid, orgId, body) {
    const root = await superRoot(uid, orgId);
    const { field, op, direction } = body;
    if (!OPS[field]?.includes(op)) fail(400, "Choose what to match");
    if (direction !== "in" && direction !== "out") fail(400, "Choose expense or income");
    let value, value2 = null;
    if (field === "text") {
        value = String(body.value ?? "").replace(/\s+/g, " ").trim();
        if (value.length < 2 || value.length > 80) fail(400, "Enter the words to look for (2 to 80 characters)");
    } else {
        value = money(body.value);
        if (op === "between") {
            value2 = money(body.value2);
            if (Number(value2) < Number(value)) [value, value2] = [value2, value];
        }
    }
    if (!(await categoriesFor(root.id))[direction].includes(body.category)) fail(400, "Choose a category");
    const kind = body.kind === "transfer" ? "transfer" : "normal";
    if ((await db.rule.count({ where: { orgId: root.id } })) >= MAX_RULES) fail(400, `Up to ${MAX_RULES} rules`);
    await db.rule.create({ data: { orgId: root.id, field, op, value, value2, direction, category: body.category, kind } });
    return { ok: true };
}

export async function removeRule(uid, id) {
    const rule = await db.rule.findUnique({ where: { id } });
    if (!rule) fail(404, "That rule is already gone");
    await superRoot(uid, rule.orgId);
    await db.rule.delete({ where: { id } });
    return { ok: true };
}
