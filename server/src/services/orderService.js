// Shop orders (Amazon's "Order History.csv", read in the browser). Each order is attached to the payment that is already
// in the app, and its items divide that payment between categories (splitService). Orders without a payment only wait:
// they attach by themselves when a statement with the payment is imported. Only the person who imported them sees them.
import { randomUUID } from "node:crypto";
import { db } from "../db.js";
import { fail } from "../errors.js";
import { below, rootOf } from "../utils/tree.js";
import { hasRole, need, WRITE } from "./accessService.js";
import { usableAccount } from "./accountService.js";
import { billsNear, isBill, settleBills } from "./cardService.js";
import { categoriesFor } from "./categoryService.js";
import { linkedCategories } from "./reportService.js";

const DAY = 86400e3;
const BEFORE = 1, AFTER = 7; // a payment shows up from a day before the order to a week after it was sent
const SHOP = /amazon|amzn|asspl/i;
const MAX_ORDERS = 1000, MAX_ITEMS = 2500;
const round = (n) => Math.round(n * 100) / 100;
const iso = (d) => d.toISOString().slice(0, 10);
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d ?? "") && !isNaN(new Date(d));
const family = async (uid, orgId) => {
    const { orgs, roles } = await need(uid, orgId, WRITE);
    return { orgs, roles, root: rootOf(orgs, orgId) };
};

/** Payments an order may belong to: from the shop, on this person's own or a joint account, without an order yet. */
async function payments(uid, { orgs, roles, root }, orders) {
    if (!orders.length) return [];
    const ids = below(orgs, root.id).filter((id) => hasRole(roles, id, WRITE));
    const dates = orders.flatMap((o) => [+new Date(o.date), +new Date(o.until)]);
    const rows = await db.txn.findMany({
        where: {
            direction: "out",
            kind: { in: ["normal", "transfer"] },
            currency: null,
            orderItems: { none: {} },
            date: { gte: new Date(Math.min(...dates) - BEFORE * DAY), lte: new Date(Math.max(...dates) + AFTER * DAY) },
            account: { orgId: { in: ids }, OR: [{ ownerId: uid }, { ownerId: null }] },
        },
        include: { account: true },
        orderBy: [{ date: "asc" }, { id: "asc" }],
    });
    return rows.filter((t) => SHOP.test(t.note ?? "") && !isBill(t));
}

/**
 * Pairs orders [{key, date, until, balance, items: [{amount, part}]}] with payments, each used once: the whole order's
 * total first, else each shipment's. Returns Map(key -> Map(part -> payment)).
 */
function pair(orders, rows) {
    const used = new Set(), result = new Map();
    const take = (o, amount) => {
        const from = +new Date(o.date) - BEFORE * DAY, to = +new Date(o.until) + AFTER * DAY;
        const hit = rows
            .filter((t) => !used.has(t.id) && +t.date >= from && +t.date <= to && Math.abs(Number(t.amount) - amount) < 1)
            .sort((a, b) => Math.abs(a.amount - amount) - Math.abs(b.amount - amount) || Math.abs(a.date - new Date(o.date)) - Math.abs(b.date - new Date(o.date)))[0];
        if (hit) used.add(hit.id);
        return hit;
    };
    for (const o of [...orders].sort((a, b) => (a.date < b.date ? -1 : 1))) {
        if (o.balance) continue;
        const parts = new Map();
        for (const i of o.items) parts.set(i.part, (parts.get(i.part) ?? 0) + Number(i.amount));
        const found = new Map();
        const whole = take(o, [...parts.values()].reduce((a, b) => a + b, 0));
        for (const [part, sum] of parts) {
            const t = whole ?? (parts.size > 1 ? take(o, sum) : null);
            if (t) found.set(part, t);
        }
        if (found.size) result.set(o.key, found);
    }
    return result;
}

const NEAR = 0.1; // a payment this close to an order's total is worth asking about
const REFUND_DAYS = 45;

/**
 * Payments that may belong to waiting orders although the amounts differ, for the person to confirm: within a tenth of the
 * order's total, as charged or less one refund from the shop. Each payment is suggested once, for its closest order.
 * Returns Map(order id -> {id, date, account, amount, refund: {amount, date} | null}).
 */
async function suggest(uid, access, orders) {
    const open = orders.filter((o) => !o.balance && o.items.every((i) => !i.txnId));
    const rows = await payments(uid, access, open);
    if (!rows.length) return new Map();
    const credits = (
        await db.txn.findMany({
            where: { direction: "in", currency: null, accountId: { in: [...new Set(rows.map((t) => t.accountId))] }, date: { gte: rows[0].date, lte: new Date(+rows.at(-1).date + REFUND_DAYS * DAY) } },
        })
    ).filter((t) => SHOP.test(t.note ?? ""));
    const options = [];
    for (const o of open) {
        const total = o.items.reduce((n, i) => n + Number(i.amount), 0);
        const from = +o.date - BEFORE * DAY, to = +o.until + AFTER * DAY;
        for (const t of rows) {
            if (+t.date < from || +t.date > to) continue;
            const refunds = credits.filter((c) => c.accountId === t.accountId && +c.date >= +t.date && +c.date <= +t.date + REFUND_DAYS * DAY && Number(c.amount) < Number(t.amount));
            for (const refund of [null, ...refunds]) {
                const off = Math.abs(Number(t.amount) - Number(refund?.amount ?? 0) - total) / total;
                if (off <= NEAR) options.push({ o, t, refund, off: off + (refund ? 0.001 : 0) }); // the plain one first when equal
            }
        }
    }
    const found = new Map(), used = new Set();
    for (const { o, t, refund } of options.sort((a, b) => a.off - b.off)) {
        if (found.has(o.id) || used.has(t.id) || (refund && used.has(refund.id))) continue;
        used.add(t.id);
        if (refund) used.add(refund.id);
        found.set(o.id, { id: t.id, date: iso(t.date), account: t.account.name, amount: Number(t.amount), refund: refund && { amount: Number(refund.amount), date: iso(refund.date) } });
    }
    return found;
}

/** Attaches one of this person's waiting orders to a payment they confirmed; `txnId` null takes its payment off again. */
export async function setPayment(uid, id, body) {
    const order = await db.order.findUnique({ where: { id }, include: { items: true } });
    if (!order || order.userId !== uid) fail(404, "Order not found");
    if (order.addedId) fail(400, "This order was added as an expense. Undo that import instead.");
    if (body?.txnId === null) {
        await db.orderItem.updateMany({ where: { orderId: id }, data: { txnId: null } });
        return { ok: true };
    }
    if (order.balance || order.items.some((i) => i.txnId)) fail(400, "This order has its payment already");
    const entry = await db.txn.findUnique({ where: { id: String(body?.txnId) }, select: { account: { select: { orgId: true } } } });
    if (!entry) fail(404, "That payment is gone");
    const access = await family(uid, entry.account.orgId); // a house owner has no role on the family itself
    if (access.root.id !== order.orgId || !(await payments(uid, access, [order])).some((t) => t.id === body.txnId)) fail(400, "That payment can no longer be used for this order");
    await db.orderItem.updateMany({ where: { orderId: id }, data: { txnId: body.txnId } });
    return { ok: true };
}

function readOrders(list) {
    if (!Array.isArray(list) || !list.length) fail(400, "There are no orders to import");
    if (list.length > MAX_ORDERS || list.reduce((n, o) => n + (o?.items?.length ?? 0), 0) > MAX_ITEMS) fail(400, "That is too many orders at once. Pick a later start date.");
    return list.map((o) => {
        const number = String(o?.number ?? "").trim();
        if (!/^[\w-]{5,40}$/.test(number)) fail(400, "An order number does not look right");
        if (!isDate(o.date) || !isDate(o.until) || o.until < o.date) fail(400, `Order ${number} has no usable date`);
        if (!Array.isArray(o.items) || !o.items.length) fail(400, `Order ${number} has no items`);
        const items = o.items.map((i) => {
            const amount = round(Number(i?.amount));
            if (!(amount > 0 && amount < 1e10)) fail(400, `Order ${number} has an item without a price`);
            return {
                name: String(i.name ?? "").replace(/\s+/g, " ").trim().slice(0, 160) || "Item",
                quantity: Math.min(9999, Math.max(1, Math.round(Number(i.quantity)) || 1)),
                amount,
                part: Math.min(99, Math.max(0, Math.round(Number(i.part)) || 0)),
                category: i.category,
            };
        });
        return { key: number, number, date: o.date, until: o.until, balance: o.balance === true, items };
    });
}

/** Which of these orders are already saved, and which have a payment in the app. Saves nothing. */
export async function checkOrders(uid, orgId, body) {
    const access = await family(uid, orgId);
    const orders = readOrders(body?.orders);
    const saved = await db.order.findMany({ where: { userId: uid, orgId: access.root.id, number: { in: orders.map((o) => o.number) } }, select: { number: true } });
    const known = new Set(saved.map((o) => o.number));
    const fresh = orders.filter((o) => !known.has(o.number));
    const pairs = pair(fresh, await payments(uid, access, fresh));
    return {
        known: [...known],
        matched: [...pairs].map(([number, parts]) => {
            const t = [...parts.values()][0];
            return { number, date: t.date.toISOString().slice(0, 10), account: t.account.name };
        }),
    };
}

/** Attaches this person's waiting orders to payments now in the app. Returns how many orders got one. */
export async function matchOrders(uid, access) {
    const waiting = await db.order.findMany({
        where: { userId: uid, orgId: access.root.id, balance: false, items: { some: { txnId: null } } },
        include: { items: true },
    });
    // an order half attached already goes on with its other shipments
    const open = waiting.map((o) => ({ key: o.id, date: o.date, until: o.until, balance: false, items: o.items.filter((i) => !i.txnId) }));
    const pairs = pair(open, await payments(uid, access, open));
    const byId = new Map(open.map((o) => [o.key, o]));
    await db.$transaction(
        [...pairs].flatMap(([id, parts]) =>
            [...parts].map(([part, t]) => db.orderItem.updateMany({ where: { id: { in: byId.get(id).items.filter((i) => i.part === part).map((i) => i.id) } }, data: { txnId: t.id } })),
        ),
    );
    return pairs.size;
}

/**
 * Saves orders, skipping known ones, and attaches them. `rest` says what to do with those without a payment: "list" (the
 * default) keeps them waiting, "expense" adds each as an expense on `accountId`. Returns {ok, batch, saved, skipped,
 * matched, added, waiting, maybe (waiting, with a payment to confirm), balance}.
 */
export async function saveOrders(uid, orgId, body) {
    const access = await family(uid, orgId);
    const { root } = access;
    const orders = readOrders(body?.orders);
    const [{ out }, linked] = await Promise.all([categoriesFor(root.id), linkedCategories(root.id)]);
    for (const o of orders)
        for (const i of o.items) if (!out.includes(i.category) || linked.includes(i.category)) fail(400, `Choose another category for "${i.name.slice(0, 60)}"`);
    let account = null;
    if (body.rest === "expense") {
        account = await usableAccount(uid, body.accountId);
        if (!account.mine || rootOf(account.orgs, account.orgId).id !== root.id) fail(403, "Choose one of your own accounts");
        if (account.currency !== (root.currency ?? "INR")) fail(400, "Choose an account in your home currency");
    }
    const saved = await db.order.findMany({ where: { userId: uid, orgId: root.id, number: { in: orders.map((o) => o.number) } }, select: { number: true } });
    const known = new Set(saved.map((o) => o.number));
    const fresh = [...new Map(orders.filter((o) => !known.has(o.number)).map((o) => [o.number, { ...o, id: randomUUID() }])).values()];
    const batch = randomUUID();
    if (fresh.length)
        await db.$transaction([
            db.order.createMany({
                data: fresh.map((o) => ({ id: o.id, userId: uid, orgId: root.id, batch, number: o.number, date: new Date(o.date), until: new Date(o.until), balance: o.balance })),
            }),
            db.orderItem.createMany({ data: fresh.flatMap((o) => o.items.map((i) => ({ ...i, amount: i.amount.toFixed(2), orderId: o.id }))) }),
        ]);
    await matchOrders(uid, access);
    const mine = await db.order.findMany({ where: { batch }, include: { items: true } });
    const without = mine.filter((o) => !o.balance && o.items.every((i) => !i.txnId));
    let added = 0;
    if (account && without.length) {
        const rows = without.map((o) => {
            const top = [...o.items].sort((a, b) => b.amount - a.amount)[0];
            const amount = o.items.reduce((n, i) => n + Number(i.amount), 0);
            // the note is seen by everyone who sees the entry, so it names no items
            return { order: o.id, txn: { id: randomUUID(), accountId: account.id, date: o.date, amount: amount.toFixed(2), direction: "out", kind: "normal", category: top.category, note: "Amazon order" } };
        });
        await db.$transaction([
            db.txn.createMany({ data: rows.map((r) => r.txn) }),
            ...rows.flatMap((r) => [
                db.order.update({ where: { id: r.order }, data: { addedId: r.txn.id } }),
                db.orderItem.updateMany({ where: { orderId: r.order }, data: { txnId: r.txn.id } }),
            ]),
        ]);
        added = rows.length;
        await settle(uid, account, without);
    }
    const balance = mine.filter((o) => o.balance).length;
    const maybe = account ? 0 : (await suggest(uid, access, mine)).size;
    return { ok: true, batch: fresh.length ? batch : null, saved: fresh.length, skipped: orders.length - fresh.length, matched: mine.length - without.length - balance, added, waiting: without.length - added, maybe, balance };
}

/**
 * Expenses that orders added to this account around these dates, for the statement import: `take(row)` finds one that is
 * this payment (same amount, a day before to a week and a half after the order) and uses it up; `drop(id)` rules one out.
 */
export async function addedByOrders(accountId, dates) {
    const near = { gte: new Date(+new Date(dates[0]) - 10 * DAY), lte: new Date(+new Date(dates.at(-1)) + BEFORE * DAY) };
    const orders = await db.order.findMany({ where: { addedId: { not: null }, date: near }, select: { addedId: true } });
    let left = orders.length ? await db.txn.findMany({ where: { id: { in: orders.map((o) => o.addedId) }, accountId } }) : [];
    const drop = (id) => (left = left.filter((t) => t.id !== id));
    const take = (r) => {
        const day = +new Date(r.date);
        const hit = SHOP.test(r.note ?? "") && left.find((t) => Math.abs(Number(t.amount) - r.amount) < 1 && day >= +t.date - BEFORE * DAY && day <= +t.date + 10 * DAY);
        if (hit) drop(hit.id);
        return !!hit;
    };
    return { take, drop };
}

/** Purchases added to or removed from a card can change whether its bill counts. */
async function settle(uid, account, orders) {
    if (!account.card || !orders.length) return;
    const days = orders.map((o) => +o.date).sort((a, b) => a - b);
    await settleBills(uid, account, billsNear(account, days[0], days.at(-1))).catch((e) => console.error("card bills not settled:", e.message));
}

/** This person's orders in the family, newest first, with the payment each item is attached to. */
export async function listOrders(uid, orgId) {
    const { orgs, roles } = await need(uid, orgId);
    const root = rootOf(orgs, orgId);
    const rows = await db.order.findMany({
        where: { userId: uid, orgId: root.id },
        include: { items: { include: { txn: { select: { id: true, date: true, amount: true, account: { select: { name: true } } } } }, orderBy: { amount: "desc" } } },
        orderBy: [{ date: "desc" }, { number: "asc" }],
        take: MAX_ORDERS,
    });
    const maybe = await suggest(uid, { orgs, roles, root }, rows);
    return {
        orders: rows.map((o) => ({
            id: o.id,
            maybe: maybe.get(o.id) ?? null, // a payment to confirm
            confirmed: !o.addedId && o.items.length > 0 && o.items.every((i) => i.txnId && i.txnId === o.items[0].txnId) && Math.abs(Number(o.items[0].txn.amount) - o.items.reduce((n, i) => n + Number(i.amount), 0)) >= 1, // attached by the person, although the amounts differ
            number: o.number,
            date: o.date.toISOString().slice(0, 10),
            balance: o.balance,
            total: round(o.items.reduce((n, i) => n + Number(i.amount), 0)),
            items: o.items.map((i) => ({
                id: i.id,
                name: i.name,
                quantity: i.quantity,
                amount: Number(i.amount),
                category: i.category,
                entry: i.txn && { amount: Number(i.txn.amount), date: i.txn.date.toISOString().slice(0, 10), account: i.txn.account.name },
            })),
        })),
    };
}

/** Changes the category of this person's items: changes [{id, category}], all or nothing. */
export async function setItemCategories(uid, changes) {
    if (!Array.isArray(changes) || !changes.length) fail(400, "Nothing to change");
    if (changes.length > MAX_ITEMS) fail(400, "That is too many items at once");
    const wanted = new Map(changes.map((c) => [String(c?.id), c?.category]));
    const items = await db.orderItem.findMany({ where: { id: { in: [...wanted.keys()] }, order: { userId: uid } }, select: { id: true, order: { select: { orgId: true } } } });
    if (items.length !== wanted.size) fail(404, "Some of those items are gone. Reload and try again.");
    const roots = [...new Set(items.map((i) => i.order.orgId))];
    if (roots.length > 1) fail(400, "Change one family's items at a time");
    const [{ out }, linked] = await Promise.all([categoriesFor(roots[0]), linkedCategories(roots[0])]);
    const ids = new Map(); // category -> items
    for (const [id, category] of wanted) {
        if (!out.includes(category) || linked.includes(category)) fail(400, "Choose another category");
        ids.set(category, [...(ids.get(category) ?? []), id]);
    }
    await db.$transaction([...ids].map(([category, list]) => db.orderItem.updateMany({ where: { id: { in: list } }, data: { category } })));
    return { ok: true, changed: items.length };
}

/** Undoes one import of orders, with the expenses it added. Payments that were already in the app stay. */
export async function removeOrders(uid, batch) {
    const orders = await db.order.findMany({ where: { batch, userId: uid } });
    if (!orders.length) fail(404, "That import is already gone");
    const added = await db.txn.findMany({ where: { id: { in: orders.map((o) => o.addedId).filter(Boolean) } }, select: { id: true, accountId: true } });
    const account = added.length ? await usableAccount(uid, added[0].accountId) : null;
    await db.$transaction([
        db.order.deleteMany({ where: { batch, userId: uid } }),
        db.txn.deleteMany({ where: { id: { in: added.map((t) => t.id) } } }),
    ]);
    if (account) await settle(uid, account, orders);
    return { ok: true, removed: orders.length };
}
