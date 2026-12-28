// Income and expense entries ("transactions").
import { db } from "../db.js";
import { fail } from "../errors.js";
import { rootOf } from "../utils/tree.js";
import { hasRole, ADMIN } from "./accessService.js";
import { usableAccount } from "./accountService.js";
import { categoriesFor } from "./categoryService.js";
import { convert, homeOf } from "./fxService.js";
import { billsNear, isBill, settleBills } from "./cardService.js";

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
    // the amount is in the account's currency; a foreign one is stored with its rate and the home-currency amount
    const money = await convert(amount, account.currency, homeOf(orgs, account.orgId), date, body.rate);
    const bill = isBill({ direction, kind, category, note, account });
    const entry = await db.txn.create({
        data: {
            accountId: account.id,
            date: new Date(date),
            ...money,
            direction,
            kind,
            counterOrgId: counter, // only kept for between-houses entries
            category,
            note: note || null,
            billFixed: bill && kind === "transfer", // chosen by hand
        },
    });
    // a card bill whose purchases are already in the app is not counted again; a purchase can settle a bill added earlier
    let covered = null;
    if (bill && kind === "normal") covered = (await settleBills(uid, account, { id: entry.id })).covered[0]?.card ?? null;
    else if (account.card && direction === "out") await settleBills(uid, account, billsNear(account, date, date));
    return { ok: true, ...(covered ? { covered } : {}) };
}

/**
 * Changes an entry's date, account, category and description. Needs the same permission as deleting it, and
 * the new account must be one the user may add this kind of entry to. The amount and direction stay.
 */
export async function editEntry(uid, id, body) {
    const entry = await db.txn.findUnique({ where: { id } });
    if (!entry) fail(404, "Entry not found");
    let { orgs, orgId, roles } = await usableAccount(uid, entry.accountId);
    const data = {};
    if (body.accountId !== undefined && body.accountId !== entry.accountId) {
        const target = await usableAccount(uid, body.accountId);
        if (entry.direction === "in" && !hasRole(target.roles, target.orgId, ADMIN))
            fail(403, "Only house owners can add income to that account");
        if (entry.kind === "interhouse" && target.orgId === entry.counterOrgId)
            fail(400, "That account belongs to the other house in this entry");
        const from = await db.account.findUnique({ where: { id: entry.accountId }, select: { currency: true } });
        if (from.currency !== target.currency) fail(400, `Move it to another ${from.currency} account`);
        ({ orgs, orgId, roles } = target);
        data.accountId = target.id;
        // the category list belongs to the family, so check it again when the entry moves
        if (body.category === undefined) body.category = entry.category;
    }
    if (body.note !== undefined) {
        const note = String(body.note ?? "").replace(/\s+/g, " ").trim();
        if (note.length > NOTE_MAX) fail(400, `Keep the description under ${NOTE_MAX} characters`);
        data.note = note || null;
    }
    if (body.category !== undefined) {
        const allowed = await categoriesFor(rootOf(orgs, orgId).id);
        if (!allowed[entry.direction]?.includes(body.category)) fail(400, "Choose a category");
        data.category = body.category;
    }
    if (body.date !== undefined) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.date)) || isNaN(new Date(body.date))) fail(400, "Pick a date");
        data.date = new Date(body.date);
    }
    if (!Object.keys(data).length) fail(400, "Nothing to change");
    await db.txn.update({ where: { id }, data });
    return { ok: true };
}

/**
 * Changes the category of several entries at once: changes = [{id, category}]. Each needs the same permission as
 * editing it. Nothing is saved unless every change is allowed. With `from` on a change, an entry that is gone or no longer
 * in that category is left alone (used by the run over every month, and to undo it).
 */
export async function recategorise(uid, changes) {
    if (!Array.isArray(changes) || !changes.length) fail(400, "Pick at least one entry to change");
    if (changes.length > 500) fail(400, "Change up to 500 entries at a time");
    const wanted = new Map(changes.map((c) => [String(c?.id), c?.category]));
    const from = new Map(changes.filter((c) => c?.from !== undefined).map((c) => [String(c.id), c.from]));
    const found = await db.txn.findMany({ where: { id: { in: [...wanted.keys()] } } });
    const entries = found.filter((t) => !from.has(t.id) || (t.category ?? "Other") === from.get(t.id));
    if ([...wanted.keys()].some((id) => !from.has(id) && !found.some((t) => t.id === id))) fail(404, "Some of these entries are gone. Reload and try again.");
    const access = new Map(); // account id -> usableAccount's answer and the family's categories
    for (const accountId of new Set(entries.map((t) => t.accountId))) {
        const account = await usableAccount(uid, accountId);
        access.set(accountId, { account, allowed: await categoriesFor(rootOf(account.orgs, account.orgId).id) });
    }
    const groups = new Map(); // category -> entry ids
    for (const t of entries) {
        const category = wanted.get(t.id);
        if (!access.get(t.accountId).allowed[t.direction]?.includes(category)) fail(400, "Choose a category");
        groups.set(category, [...(groups.get(category) ?? []), t.id]);
    }
    await db.$transaction([...groups].map(([category, ids]) => db.txn.updateMany({ where: { id: { in: ids } }, data: { category } })));
    // an entry that has become a card bill is counted only if its purchases are not in the app
    for (const [accountId, { account }] of access)
        await settleBills(uid, account, { accountId, id: { in: entries.map((t) => t.id) } }).catch((e) => console.error("card bills not settled:", e.message));
    return { ok: true, changed: entries.length };
}

export async function removeEntry(uid, id) {
    const entry = await db.txn.findUnique({ where: { id } });
    if (!entry) fail(404, "Entry not found");
    await usableAccount(uid, entry.accountId); // same permission as using the account
    await db.txn.delete({ where: { id } });
    return { ok: true };
}
