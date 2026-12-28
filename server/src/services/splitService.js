// Orders divide the payment they belong to between the categories of their items. The entry itself never changes, so
// every total stays as it is: only figures by category use this.
import { db } from "../db.js";

/**
 * What the items of a payment come to per category, always adding up to `amount`. Charged less than the items (a discount):
 * every item shares it. Charged more: the rest stays in the payment's `own` category. Paise go to the largest one.
 */
export function shares(items, amount, own) {
    const by = new Map();
    const put = (name, n) => by.set(name, (by.get(name) ?? 0) + n);
    const sum = items.reduce((n, i) => n + Number(i.amount), 0), paid = Number(amount);
    const scale = sum - paid >= 1 ? paid / sum : 1;
    for (const i of items) put(i.category, Number(i.amount) * scale);
    if (paid - sum >= 1) put(own || "Other", paid - sum);
    const list = [...by].map(([name, n]) => ({ name, amount: Math.round(n * 100) / 100 })).sort((a, b) => b.amount - a.amount);
    if (list.length) list[0].amount = Math.round((list[0].amount + paid - list.reduce((n, x) => n + x.amount, 0)) * 100) / 100;
    return list;
}

/** Corrections to sums by category for the expenses in `where`: [{date, card, category, amount}], adding up to zero. */
export async function splits(where) {
    const rows = await db.txn.findMany({
        where: { AND: [where, { direction: "out", orderItems: { some: {} } }] },
        select: { date: true, category: true, amount: true, account: { select: { card: true } }, orderItems: { select: { category: true, amount: true } } },
    });
    return rows.flatMap((t) => {
        const at = { date: t.date, card: t.account.card };
        return [{ ...at, category: t.category || "Other", amount: -Number(t.amount) }, ...shares(t.orderItems, t.amount, t.category).map((s) => ({ ...at, category: s.name, amount: s.amount }))];
    });
}

/** [{name, amount}] with the corrections put in, without what comes to nothing. */
export function withSplits(rows, moves) {
    const by = new Map();
    for (const r of [...rows, ...moves.map((m) => ({ name: m.category, amount: m.amount }))]) by.set(r.name, (by.get(r.name) ?? 0) + r.amount);
    return [...by].map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 })).filter((r) => Math.abs(r.amount) >= 0.01);
}
