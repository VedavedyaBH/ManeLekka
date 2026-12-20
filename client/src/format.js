// Small helpers for showing numbers, dates and dropdown options.
const currency = (digits) =>
    new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: digits,
    });

/** ₹1,23,456.00. `null` means the server hid the number from this user. */
export const money = (n) => (n == null ? "Hidden" : currency(2).format(n));
/** Whole rupees, for the small tiles. */
export const rupees = (n) => (n == null ? "Hidden" : currency(0).format(n));
/** n as a percentage of total, e.g. "40%". */
export const share = (n, total) =>
    total ? Math.round((n * 100) / total) + "%" : "0%";
/** ['a', 'b'] -> [['a', 'a'], ['b', 'b']], the [value, label] shape <Form> dropdowns use. */
export const same = (list) => list.map((x) => [x, x]);
/** "5 Dec 2026" from a date or ISO string. */
export const day = (d) =>
    new Date(d).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
    });
/** "Dec" from "2026-12". */
export const monthShort = (m) =>
    new Date(m + "-01").toLocaleDateString("en-IN", {
        month: "short",
        timeZone: "UTC",
    });

/** Spending this month against last month, e.g. "▲ 12% vs last month". Needs the six-month history. */
/** "▲ 12% vs last month" for spending (or for income with field "revenue"). */
export function change(history, field = "costs") {
    const [prev, now] = history.slice(-2).map((h) => h[field]);
    if (!prev) return field === "costs" ? "No spending last month" : "No income last month";
    const pct = Math.round(((now - prev) * 100) / prev);
    return `${pct > 0 ? "▲" : pct < 0 ? "▼" : ""} ${Math.abs(pct)}% vs last month`;
}
