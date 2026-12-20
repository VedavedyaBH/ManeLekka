// Import rules: "when money goes out, the description contains 'paytm' and the amount is 5,000, file it under Investments".
// Kept on the family's root group and applied in the browser while a statement is reviewed (first match wins).
// A rule is for the whole family (the Super Owner manages those, like categories) or for one account (anyone who
// may use the account and is its house's owner or the Super Owner); an account's own rules are tried first.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { rootOf } from "../utils/tree.js";
import { need, hasRole, SUPER, ADMIN } from "./accessService.js";
import { categoriesFor } from "./categoryService.js";
import { usableAccount } from "./accountService.js";

const OPS = { text: ["contains", "starts", "is"], amount: ["is", "between"] };
const MAX_RULES = 200;

/**
 * The rules of a family, oldest first (the order they are tried in), each as
 * { id, direction, category, kind, text: {op, value} | null, amount: {op, value, value2} | null }.
 * Stored as field "text" or "amount" (op/value/value2), or "both" (text in op/value, amount in amountOp/amount/amount2).
 */
export const rulesFor = async (groupId) =>
    (await db.rule.findMany({ where: { orgId: groupId }, orderBy: { createdAt: "asc" } })).map((r) => ({
        id: r.id,
        accountId: r.accountId, // null: the whole family
        direction: r.direction,
        category: r.category,
        kind: r.kind,
        text: r.field === "amount" ? null : { op: r.op, value: r.value },
        amount:
            r.field === "amount"
                ? { op: r.op, value: r.value, value2: r.value2 }
                : r.field === "both"
                  ? { op: r.amountOp, value: r.amount, value2: r.amount2 }
                  : null,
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

/** Checks a rule from the form ({ text, textOp, amount, amountOp, amount2, direction, category, kind }) and returns what to store. */
async function readRule(root, body) {
    const direction = body.direction;
    if (direction !== "in" && direction !== "out") fail(400, "Choose money going out or coming in");
    let text = null, amount = null;
    if (body.text != null && String(body.text).trim() !== "") {
        if (!OPS.text.includes(body.textOp)) fail(400, "Choose how to match the description");
        const value = String(body.text).replace(/\s+/g, " ").trim();
        if (value.length < 2 || value.length > 80) fail(400, "Enter the words to look for (2 to 80 characters)");
        text = { op: body.textOp, value };
    }
    if (body.amount != null && String(body.amount).trim() !== "") {
        if (!OPS.amount.includes(body.amountOp)) fail(400, "Choose how to match the amount");
        let value = money(body.amount), value2 = null;
        if (body.amountOp === "between") {
            value2 = money(body.amount2);
            if (Number(value2) < Number(value)) [value, value2] = [value2, value];
        }
        amount = { op: body.amountOp, value, value2 };
    }
    if (!text && !amount) fail(400, "Enter words to look for, an amount, or both");
    if (!(await categoriesFor(root.id))[direction].includes(body.category)) fail(400, "Choose a category");
    const kind = body.kind === "transfer" ? "transfer" : "normal";
    const empty = { amountOp: null, amount: null, amount2: null };
    const match = text && amount
        ? { field: "both", op: text.op, value: text.value, value2: null, amountOp: amount.op, amount: amount.value, amount2: amount.value2 }
        : text
          ? { field: "text", op: text.op, value: text.value, value2: null, ...empty }
          : { field: "amount", op: amount.op, value: amount.value, value2: amount.value2, ...empty };
    return { ...match, direction, category: body.category, kind };
}

/** The root group, once the user may manage a rule for that account (null: a family rule, Super Owner only). */
async function ruleRoot(uid, orgId, accountId) {
    if (!accountId) return superRoot(uid, orgId);
    const account = await usableAccount(uid, accountId);
    if (!hasRole(account.roles, account.orgId, ADMIN)) fail(403, "Only house owners can add rules for an account");
    return rootOf(account.orgs, account.orgId);
}

/** Who may change this rule: the Super Owner for a family rule, a house owner using the account for an account rule. */
export const canEditRule = (rule, isSuperRoot, usableAdminAccounts) =>
    rule.accountId ? usableAdminAccounts.has(rule.accountId) : isSuperRoot;

export async function addRule(uid, orgId, body) {
    const accountId = body.accountId || null;
    const root = await ruleRoot(uid, orgId, accountId);
    const data = await readRule(root, body);
    if ((await db.rule.count({ where: { orgId: root.id } })) >= MAX_RULES) fail(400, `Up to ${MAX_RULES} rules`);
    await db.rule.create({ data: { orgId: root.id, accountId, ...data } });
    return { ok: true };
}

/** Changes a rule in place (it keeps its place in the order). Moving it to another account needs rights on both. */
export async function updateRule(uid, id, body) {
    const rule = await db.rule.findUnique({ where: { id } });
    if (!rule) fail(404, "That rule is gone");
    await ruleRoot(uid, rule.orgId, rule.accountId);
    const accountId = body.accountId === undefined ? rule.accountId : body.accountId || null;
    const root = await ruleRoot(uid, rule.orgId, accountId);
    if (root.id !== rule.orgId) fail(400, "Choose an account in this family");
    await db.rule.update({ where: { id }, data: { accountId, ...(await readRule(root, body)) } });
    return { ok: true };
}

export async function removeRule(uid, id) {
    const rule = await db.rule.findUnique({ where: { id } });
    if (!rule) fail(404, "That rule is already gone");
    await ruleRoot(uid, rule.orgId, rule.accountId);
    await db.rule.delete({ where: { id } });
    return { ok: true };
}
