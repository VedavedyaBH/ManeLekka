// Turns a short sentence like "Spent 300 on groceries" or "450 dinner yesterday" into a draft entry, for when the
// chat's AI is off or busy (components/Chat.jsx). Rule based: it finds an amount, income or expense, a category, an account
// and a date. Anything it can't tell is left for the user to pick on the confirm card.

/** Words that point to a category, keyed by the category's name (lower case). */
const HINTS = {
    out: {
        groceries: ["grocery", "groceries", "vegetables", "veggies", "fruits", "milk", "supermarket", "kirana", "bigbasket", "blinkit", "zepto", "dmart", "instamart", "ratnadeep", "nilgiris"],
        dining: ["food", "restaurant", "lunch", "dinner", "breakfast", "snacks", "swiggy", "zomato", "cafe", "coffee", "tea", "eating", "takeaway", "dominos", "mcdonalds", "starbucks", "kfc"],
        utilities: ["electricity", "power", "water", "gas", "internet", "wifi", "broadband", "phone", "mobile", "recharge", "bill", "bills", "dth", "bescom", "airtel", "jio", "bsnl", "vodafone", "tatasky", "fibernet", "bwssb"],
        rent: ["rent"],
        "school fees": ["school", "tuition", "fees", "fee", "college"],
        travel: ["travel", "uber", "ola", "taxi", "cab", "auto", "bus", "train", "metro", "flight", "petrol", "diesel", "fuel", "parking", "toll", "irctc", "rapido", "fastag", "hpcl", "bpcl", "iocl", "indigo", "redbus", "makemytrip"],
        health: ["health", "medicine", "medicines", "doctor", "hospital", "pharmacy", "medical", "clinic", "tests", "apollo", "medplus", "pharmeasy", "netmeds"],
        support: ["support", "parents", "allowance"],
    },
    in: {
        salary: ["salary", "pay", "paycheck", "wages", "payroll"],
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

const FILLER = new Set(["spent", "spend", "paid", "pay", "bought", "buy", "for", "on", "from", "to", "via", "using", "of",
    "rupees", "rupee", "rs", "inr", "bucks", "received", "receive", "got", "earned", "earn", "credited", "debited",
    "expense", "income", "today", "yesterday", "i", "k"]);
const ARTICLES = new Set(["the", "a", "an", "my"]); // dropped only at the start: "the market" stays mid-phrase

/**
 * A short description from the sentence: what is left once the amount, the date, the account and
 * filler words are taken out. "Spent 300 on vegetables at the market" -> "Vegetables at the market".
 */
function describe(text, accountWords) {
    const rest = text
        .replace(/\bday before yesterday\b/gi, " ")
        .replace(/\b\d+\s+days?\s+ago\b/gi, " ")
        .replace(new RegExp(`\\b\\d{1,2}\\s*(?:st|nd|rd|th)?\\s+(?:${MONTHS.join("|")})[a-z]*\\b`, "gi"), " ")
        .replace(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/g, " ")
        .replace(/(?:₹|\brs\.?|\binr\b)?\s*\d[\d,]*(?:\.\d+)?\s*k?\b/gi, " ")
        .split(/\s+/)
        .filter((w) => {
            const bare = w.toLowerCase().replace(/[^a-z]/g, "");
            return bare && !FILLER.has(bare) && !accountWords.includes(bare);
        });
    while (rest.length && ARTICLES.has(rest[0].toLowerCase())) rest.shift();
    const phrase = rest
        .join(" ")
        .replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, "");
    return phrase ? phrase[0].toUpperCase() + phrase.slice(1) : "";
}

/**
 * Reads a quick-add sentence.
 * ctx: { categories: {in, out}, accounts: [{id, name, owner}], canIncome, lastAccountId, today }
 * Returns { amount, direction, category, categoryGuessed, accountId, date, note } or { error }.
 */
/** Guesses a category for a statement line, from the family's own category names and the word hints above. */
export const guessCategory = (text, names, direction) => findCategory(text, names, direction);

const accountWords = (a) => words(a.name).filter((w) => w.length > 2);
/** The account whose name shares the most words with the text, or undefined. */
export function findAccount(text, accounts) {
    const said = words(text);
    const score = (a) => accountWords(a).filter((w) => said.includes(w)).length;
    return [...accounts].sort((a, b) => score(b) - score(a)).find((a) => score(a) > 0);
}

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
    const named = findAccount(text, ctx.accounts);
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
        note: describe(text, named ? accountWords(named) : []),
    };
}
