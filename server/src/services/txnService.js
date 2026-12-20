// Income and expense entries ("transactions").
import { db } from "../db.js";
import { fail } from "../errors.js";
import { rootOf } from "../utils/tree.js";
import { hasRole, ADMIN } from "./accessService.js";
import { usableAccount } from "./accountService.js";
import { categoriesFor } from "./categoryService.js";

const KINDS = ["normal", "transfer", "interhouse"];
const NOTE_MAX = 200;

export async function createEntry(uid, body) {
    const { accountId, direction, amount, date, kind, counterOrgId, category } =
        body;
    // Optional description: one line, trimmed, at most NOTE_MAX characters.
    const note = String(body.note ?? "").replace(/\s+/g, " ").trim();
    if (note.length > NOTE_MAX) fail(400, `Keep the description under ${NOTE_MAX} characters`);
    const account = await usableAccount(uid, accountId);
    const { orgs, roles } = account;
    if (direction === "in" && !hasRole(roles, account.orgId, ADMIN))
        fail(403, "Only house owners can add income"); // members add expenses only
    if (!(Number(amount) > 0)) fail(400, "Enter an amount above zero");
    if (!date || isNaN(new Date(date))) fail(400, "Pick a date");
    if (!KINDS.includes(kind)) fail(400, "Choose a type");
    const group = rootOf(orgs, account.orgId);

    // A between-houses entry must name another org in the same family that the user can reach.
    let counter = null;
    if (kind === "interhouse") {
        if (!counterOrgId) fail(400, "Choose the other house");
        const other = orgs.find((o) => o.id === counterOrgId);
        if (
            !other ||
            !roles.has(other.id) ||
            other.id === account.orgId ||
            rootOf(orgs, other.id).id !== group.id
        )
            fail(400, "Choose another house in this family that you can see");
        counter = other.id;
    }

    const allowed = await categoriesFor(group.id);
    if (!allowed[direction]?.includes(category)) fail(400, "Choose a category");
    await db.txn.create({
        data: {
            accountId: account.id,
            date: new Date(date),
            amount,
            direction,
            kind,
            counterOrgId: counter, // only kept for between-houses entries
            category,
            note: note || null,
        },
    });
    return { ok: true };
}

export async function removeEntry(uid, id) {
    const entry = await db.txn.findUnique({ where: { id } });
    if (!entry) fail(404, "Entry not found");
    await usableAccount(uid, entry.accountId); // same permission as using the account
    await db.txn.delete({ where: { id } });
    return { ok: true };
}
