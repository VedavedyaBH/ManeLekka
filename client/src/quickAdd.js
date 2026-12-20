// Quick add: turns a short sentence like "Spent 300 on groceries" or "450 dinner yesterday" into a
// draft entry. Rule based, no AI: it finds an amount, income or expense, a category, an account
// and a date. Anything it can't tell is left for the user to pick on the confirm card.

/** Words that point to a category, keyed by the category's name (lower case). */
const HINTS = {
    out: {
        groceries: ["grocery", "groceries", "vegetables", "veggies", "fruits", "milk", "supermarket", "kirana", "bigbasket", "blinkit", "zepto"],
        dining: ["food", "restaurant", "lunch", "dinner", "breakfast", "snacks", "swiggy", "zomato", "cafe", "coffee", "tea", "eating", "takeaway"],
        utilities: ["electricity", "power", "water", "gas", "internet", "wifi", "broadband", "phone", "mobile", "recharge", "bill", "bills", "dth"],
        rent: ["rent"],
        "school fees": ["school", "tuition", "fees", "fee", "college"],
        travel: ["travel", "uber", "ola", "taxi", "cab", "auto", "bus", "train", "metro", "flight", "petrol", "diesel", "fuel", "parking", "toll"],
        health: ["health", "medicine", "medicines", "doctor", "hospital", "pharmacy", "medical", "clinic", "tests"],
        support: ["support", "parents", "allowance"],
    },
    in: {
        salary: ["salary", "pay", "paycheck", "wages"],
        freelance: ["freelance", "client", "project", "invoice", "consulting"],
        "rent received": ["tenant", "rental"],
        interest: ["interest", "fd", "dividend", "dividends"],
        support: ["support", "gift"],
    },
};
const INCOME_WORDS = /\b(received|receive|got|earned|earn|income|credited|salary|refund)\b/;
const EXPENSE_WORDS = /\b(spent|spend|paid|pay for|bought|buy|expense|debited)\b/;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const iso = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const words = (s) => s.toLowerCase().match(/[a-z]+/g) || [];

/** "300", "₹1,200.50", "rs 300", "2k", "300 rupees" -> number, or null. Ignores numbers that are dates. */
function findAmount(text) {
    const cleaned = text
        .replace(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/g, " ") // 5/12, 05-12-2026
        .replace(new RegExp(`\\b\\d{1,2}\\s*(?:st|nd|rd|th)?\\s+(?:${MONTHS.join("|")})[a-z]*\\b`, "gi"), " ") // 5 dec
        .replace(/\b\d+\s+days?\s+ago\b/gi, " "); // 3 days ago
    const m = cleaned.match(/(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*(k\b)?/i);
    if (!m) return null;
    const n = Number(m[1].replace(/,/g, "")) * (m[2] ? 1000 : 1);
    return n > 0 ? Math.round(n * 100) / 100 : null;
}

/** "today", "yesterday", "day before yesterday", "3 days ago", "5 dec", "5/12", "05-12-2026". Defaults to today. */
function findDate(text, today) {
    const t = text.toLowerCase();
    const shift = (days) => {
        const d = new Date(today);
        d.setDate(d.getDate() - days);
        return iso(d);
    };
    if (/\bday before yesterday\b/.test(t)) return shift(2);
    if (/\byesterday\b/.test(t)) return shift(1);
    const ago = t.match(/\b(\d+)\s+days?\s+ago\b/);
    if (ago) return shift(Number(ago[1]));
    const named = t.match(new RegExp(`\\b(\\d{1,2})\\s*(?:st|nd|rd|th)?\\s+(${MONTHS.join("|")})[a-z]*\\b`));
    const slash = t.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/); // day/month, Indian order
    const [day, month, year] = named
        ? [Number(named[1]), MONTHS.indexOf(named[2]), null]
        : slash
          ? [Number(slash[1]), Number(slash[2]) - 1, slash[3] ? Number(slash[3].length === 2 ? "20" + slash[3] : slash[3]) : null]
          : [];
    if (day == null) return iso(today);
    let d = new Date(year ?? today.getFullYear(), month, day);
    if (d.getMonth() !== month) return iso(today); // 31/2 and similar
    if (year == null && d > today) d = new Date(today.getFullYear() - 1, month, day); // "28 dec" in January
    return iso(d);
}

/** The category this text points to, matched by the category's own name first, then by hint words. */
function findCategory(text, names, direction) {
    const lower = ` ${words(text).join(" ")} `;
    const own = [...names]
        .sort((a, b) => b.length - a.length)
        .find((n) => lower.includes(` ${words(n).join(" ")} `));
    if (own) return own;
    const tokens = new Set(words(text));
    for (const [name, hints] of Object.entries(HINTS[direction])) {
        const match = names.find((n) => n.toLowerCase() === name);
        if (match && hints.some((h) => (h.includes(" ") ? lower.includes(` ${h} `) : tokens.has(h)))) return match;
    }
    return null;
}

/**
 * Reads a quick-add sentence.
 * ctx: { categories: {in, out}, accounts: [{id, name, owner}], canIncome, lastAccountId, today }
 * Returns { amount, direction, category, categoryGuessed, accountId, date } or { error }.
 */
export function parseEntry(text, ctx) {
    text = String(text || "").trim();
    if (!text) return { error: 'Type something like "300 groceries".' };
    const amount = findAmount(text);
    if (!amount) return { error: 'Couldn\'t find an amount. Try "spent 300 on groceries".' };

    const lower = text.toLowerCase();
    let direction = INCOME_WORDS.test(lower) && !EXPENSE_WORDS.test(lower) ? "in" : "out";
    let category = findCategory(text, ctx.categories[direction], direction);
    if (!category && direction === "out") {
        const incomeCategory = findCategory(text, ctx.categories.in, "in");
        if (incomeCategory && !EXPENSE_WORDS.test(lower)) [direction, category] = ["in", incomeCategory];
    }
    if (direction === "in" && !ctx.canIncome)
        return { error: "You can add expenses only. Ask the house owner to add income." };

    // Account: named in the text ("from HDFC", "cash"), else the last one used, else the first.
    const accountWords = (a) => words(a.name).filter((w) => w.length > 2);
    const named = ctx.accounts.find((a) => accountWords(a).some((w) => words(text).includes(w)));
    const last = ctx.accounts.find((a) => a.id === ctx.lastAccountId);
    const account = named || last || ctx.accounts[0];

    const names = ctx.categories[direction];
    return {
        amount,
        direction,
        category: category || (names.includes("Other") ? "Other" : names[0]),
        categoryGuessed: !category,
        accountId: account?.id,
        date: findDate(text, ctx.today || new Date()),
    };
}
