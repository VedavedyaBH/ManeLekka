// Orders divide the payment they belong to between the categories of their items. The entry itself never changes, so
// every total stays as it is: only figures by category use this.
import { db } from "../db.js";

/** Adds what the items come to per category; paise lost to rounding go to the largest one. */
export function shares(items, amount) {
    const by = new Map();
    for (const i of items) by.set(i.category, (by.get(i.category) ?? 0) + Number(i.amount));
    const list = [...by].map(([name, n]) => ({ name, amount: n })).sort((a, b) => b.amount - a.amount);
    if (list.length) list[0].amount += Number(amount) - list.reduce((n, x) => n + x.amount, 0);
    return list.map((x) => ({ name: x.name, amount: Math.round(x.amount * 100) / 100 }));
}

/** Corrections to sums by category for the expenses in `where`: [{date, card, category, amount}], adding up to zero. */
export async function splits(where) {
    const rows = await db.txn.findMany({
        where: { AND: [where, { direction: "out", orderItems: { some: {} } }] },
        select: { date: true, category: true, amount: true, account: { select: { card: true } }, orderItems: { select: { category: true, amount: true } } },
    });
    return rows.flatMap((t) => {
        const at = { date: t.date, card: t.account.card };
        return [{ ...at, category: t.category || "Other", amount: -Number(t.amount) }, ...shares(t.orderItems, t.amount).map((s) => ({ ...at, category: s.name, amount: s.amount }))];
    });
}

/** [{name, amount}] with the corrections put in, without what comes to nothing. */
export function withSplits(rows, moves) {
    const by = new Map();
    for (const r of [...rows, ...moves.map((m) => ({ name: m.category, amount: m.amount }))]) by.set(r.name, (by.get(r.name) ?? 0) + r.amount);
    return [...by].map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 })).filter((r) => Math.abs(r.amount) >= 0.01);
}
