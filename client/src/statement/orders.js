// Reads the "Order History.csv" that Amazon sends when you request your data. Pure functions, no browser code. Only the
// order number, dates, item names, quantities and prices are kept: addresses, card numbers and gift notes are dropped.

/** CSV text -> rows of cells; quoted cells may hold commas, quotes and line breaks. */
export function parseCsv(text) {
    const rows = [];
    let row = [], cell = "", quoted = false;
    text = text.replace(/^\uFEFF/, "");
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c !== '"') cell += c;
            else if (text[i + 1] === '"') (cell += c), i++;
            else quoted = false;
        } else if (c === '"') quoted = true;
        else if (c === ",") row.push(cell), (cell = "");
        else if (c === "\n") row.push(cell.replace(/\r$/, "")), rows.push(row), (row = []), (cell = "");
        else cell += c;
    }
    if (cell || row.length) row.push(cell.replace(/\r$/, "")), rows.push(row);
    return rows;
}

const NEEDED = ["Order ID", "Order Date", "Order Status", "Product Name", "Total Amount", "Ship Date", "Payment Method Type"];
const money = (s) => Number(String(s).replace(/[',]/g, "")) || 0;
/** The day in India of "2026-12-06T21:54:16Z". */
const dayOf = (s) => {
    const d = new Date(s);
    return isNaN(d) ? null : new Date(+d + 5.5 * 3600e3).toISOString().slice(0, 10);
};

/** -> {orders: [{number, date, until, balance, total, items: [{name, quantity, amount, part, department}]}], cancelled} */
export function readOrders(text) {
    const [head, ...rows] = parseCsv(text);
    const at = Object.fromEntries((head ?? []).map((h, i) => [h.trim(), i]));
    if (NEEDED.some((h) => at[h] === undefined))
        throw new Error('This is not Amazon\'s order file. Pick "Order History.csv" from the "Your Amazon Orders" folder.');
    const map = new Map(), cancelled = new Set();
    for (const r of rows) {
        const get = (h) => (r[at[h]] ?? "").trim();
        const number = get("Order ID"), date = dayOf(get("Order Date")), amount = money(get("Total Amount"));
        if (!number || !date) continue;
        if (/cancel/i.test(get("Order Status"))) { cancelled.add(number); continue; }
        if (at.Currency !== undefined && get("Currency") !== "INR") continue;
        if (!(amount > 0)) continue; // free items
        if (!map.has(number)) map.set(number, { number, date, until: date, balance: true, parts: [], items: [] });
        const o = map.get(number), shipped = get("Ship Date"), sent = dayOf(shipped);
        if (!o.parts.includes(shipped)) o.parts.push(shipped); // each shipment may be charged by itself
        if (date < o.date) o.date = date;
        if (sent && sent > o.until) o.until = sent;
        // paid wholly from Amazon Pay balance or gift cards: no bank or card entry will show it
        if (!/^gift certificate\/card$/i.test(get("Payment Method Type"))) o.balance = false;
        o.items.push({ name: get("Product Name"), quantity: Number(get("Original Quantity")) || 1, amount, part: o.parts.indexOf(shipped), department: get("Department") });
    }
    const orders = [...map.values()].map(({ parts, ...o }) => ({ ...o, total: Math.round(o.items.reduce((n, i) => n + i.amount, 0) * 100) / 100 }));
    return { orders: orders.sort((a, b) => (a.date < b.date ? 1 : -1)), cancelled: [...cancelled].filter((n) => !map.has(n)).length };
}
