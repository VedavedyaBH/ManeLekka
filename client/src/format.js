// Small helpers for showing numbers, dates and dropdown options.
// Amounts are in the family's home currency, which the overview sends; useWorkspace sets it with setHome.
let HOME = "INR";
/** Sets the home currency every money() call uses ("INR", "USD"...). */
export const setHome = (code) => {
    if (code) HOME = code;
};
export const homeCurrency = () => HOME;
const formats = new Map();
const currency = (digits, code = HOME) => {
    const key = `${code}|${digits}`;
    if (!formats.has(key))
        formats.set(
            key,
            new Intl.NumberFormat(code === "INR" ? "en-IN" : "en-US", { style: "currency", currency: code, maximumFractionDigits: digits }),
        );
    return formats.get(key);
};

/** ₹1,23,456.00. `null` means the server hid the number from this user. */
export const money = (n) => (n == null ? "Hidden" : currency(2).format(n));
/** An amount in another currency: "$1,200.00", "AED 450.00". */
export const moneyIn = (n, code) => currency(2, code).format(n);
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

/** US dollars as Claude bills them, with the family's currency next to it: "$0.06 (about ₹5)". `c` has currency and rate. */
export const credit = (usd, c) => {
    const dollars = "$" + usd.toFixed(usd > 0 && usd < 0.1 ? 3 : 2);
    return c.rate && c.currency !== "USD" ? `${dollars} (about ${moneyIn(Math.round(usd * c.rate * 100) / 100, c.currency)})` : dollars;
};
const uses = (u) =>
    [u.count && `${u.count} ${u.count === 1 ? "summary" : "summaries"}`, u.sorts && `${u.sorts} sorted ${u.sorts === 1 ? "import" : "imports"}`].filter(Boolean).join(" and ") || "nothing";
/** What the AI has used so far, in words. */
export const usedSoFar = (c) =>
    !c.total.count && !c.total.sorts ? "nothing yet" : `${credit(c.month.cost, c)} this month for ${uses(c.month)}, ${credit(c.total.cost, c)} in all`;
