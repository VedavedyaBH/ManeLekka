// Bank and card alert emails ("Your Account x1234x has been DEBITED for Rs.219.00 ...") read into one entry.
// Pure, so the server's Gmail sync and Node tests can use it. Each bank words its alerts a little differently, so
// this looks for the parts every alert has (an amount, debited or credited, the account or card it was on, maybe a
// date and who was paid) instead of one template per bank. Anything that is not a finished transaction (OTPs,
// payment due reminders, declined cards, offers) gives null.

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n) => String(n).padStart(2, "0");

// Not a transaction that happened: one-time passwords, reminders, offers, failed or declined payments
const NOT_DONE = /\b(otp|one[- ]time password|will be (debited|credited|charged|deducted)|is due|payment due|due date|minimum amount due|statement (is|has been) (generated|ready)|declined|failed|unsuccessful|not (been )?processed|pre-?approved|offer|reward points? (earned|credited))\b/i;

// The amount: Rs / INR / ₹, with or without a dot, commas and paise
const AMOUNT = /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i;

// Words that say which way the money went, earliest one wins
const OUT = /\b(debited|debit of|spent|used for (?:a )?(?:transaction|purchase)|transaction of|withdrawn|withdrawal of|paid|sent|purchase of|transferred to|for using)\b/i;
const IN = /\b(credited|deposited|received|refund(?:ed)?|reversed|reversal|cashback)\b/i;

// The account or card: "Account x010516x", "A/c XX1234", "a/c **1234", "Credit Card XX2007", "Card ending 1234"
const HINT = /\b(credit card|debit card|[a-z]*card|a\/c|acct|account)(?:\s*(?:no\.?|number|ending(?: with| in)?))?\s*:?\s*([xX*#.\s]{0,6}\d[\dxX*]{2,}[xX*]*)/i;

/** "2026-12-20" from "Dec 20, 2026", "20-12-26", "20/12/2026", "20-Dec-26", "20 Dec 2026" or "2026-12-20"; else null. */
export function alertDate(text) {
    let m = text.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})\b/i);
    if (m) return valid(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
    m = text.match(/\b(\d{1,2})[-\s/](jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-\s/,]+(\d{2,4})\b/i);
    if (m) return valid(year(m[3]), MONTHS[m[2].toLowerCase()], +m[1]);
    m = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if (m) return valid(+m[1], +m[2], +m[3]);
    m = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/); // India: day first
    if (m) return valid(year(m[3]), +m[2], +m[1]);
    return null;
}
const year = (y) => (y.length === 2 ? 2000 + +y : +y);
function valid(y, m, d) {
    if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y < 2100)) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
}

/** The sentence of the email that holds the amount, as one line (the rest is footer and safety advice). */
function mainSentence(text, at) {
    const start = Math.max(text.lastIndexOf(". ", at) + 1, text.lastIndexOf("\n\n", at) + 1, 0);
    const rest = text.slice(at);
    const end = rest.search(/\n\s*\n|\.\s+(?=[A-Z][a-z])(?!Info\b)/); // "Info: <merchant>" belongs to the amount
    return text.slice(start, at + (end < 0 ? rest.length : end + 1)).replace(/\s+/g, " ").trim();
}

const cap = (s) => s.replace(/\s+/g, " ").trim().replace(/\b([a-z])/g, (c) => c.toUpperCase());

/** Who was paid or who paid, from the alert's wording; null when it does not say. */
function party(s, dir) {
    let m = s.match(/\binfo\s*[:-]?\s*([^.]+?)\s*(?:\.|$)/i); // ICICI card: "Info: ANTHROPIC* CLAUDE SUB."
    if (m) return m[1].replace(/\*/g, " ").replace(/\s+/g, " ").trim();
    m = s.match(/\bUPI:\d+:([a-z0-9._-]+)@[a-z]+(?:\(([^)\s]*))?/i); // Karnataka Bank: "UPI:1047...:apple.x@hdfcbank(APPL"
    if (m) return `UPI ${dir === "in" ? "from" : "to"} ${cap(m[1].split(/[._-]/)[0])}`;
    m = s.match(/\b(?:to|by|from) VPA\s+(\S+)\s+(.+?)\s+on\b/i); // HDFC: "to VPA x@okicici ANIL KUMAR on 20-12-26"
    if (m) return `UPI ${dir === "in" ? "from" : "to"} ${cap(m[2].toLowerCase())}`;
    m = s.match(/\b(?:to|by|from) VPA\s+([a-z0-9._-]+)@/i);
    if (m) return `UPI ${dir === "in" ? "from" : "to"} ${cap(m[1].split(/[._-]/)[0])}`;
    m = s.match(/\bat\s+(.+?)\s+on\s+\d/i); // cards: "at SWIGGY BANGALORE on 2026-12-20", "at upi-zomato limited on"
    if (m) return /[a-z]/.test(m[1]) && !/[A-Z]{3}/.test(m[1]) ? cap(m[1].replace(/^upi-/i, "")) : m[1].trim();
    m = s.match(/\b(?:transferred to|trf to|paid to|towards)\s+(.+?)(?:\s+on\b|\s*[.(-]|$)/i); // SBI and others
    if (m) return `Paid to ${cap(m[1].toLowerCase())}`;
    m = s.match(/\b(?:from|by)\s+(?!your\b|a\/c\b|account\b)(.+?)(?:\s+on\b|\s*[.(]|$)/i);
    if (m && m[1].length < 60) return m[1].trim();
    return null;
}

// Card bill payments: money moving between your own accounts, not spending or income
const CARD_PAID = /\b(payment|paymt|pymt)\b.*\b(received|credited)\b|\bthank you for (the |your )?payment\b/i;
const BANK_TO_CARD = /(credit ?card|card ?payment|cc ?(bill|payment|pymt)|card ?bill|\bcred\b|billdesk.*card)/i;

/**
 * One alert email as an entry: {amount, direction, kind: "bank" | "card", digits (the account or card number as the
 * alert shows it, digits only), date ("YYYY-MM-DD" or null when the email does not say), description, original (the
 * alert's main sentence), transfer (a card bill payment), balance (the balance it mentions, or null)}. Null when the
 * email is not a finished transaction.
 */
export function readAlert({ subject = "", text = "" }) {
    const body = String(text).replace(/\r/g, "").replace(/[ \t]+/g, " ");
    const all = `${subject}\n\n${body}`;
    const a = body.match(AMOUNT);
    if (!a) return null;
    const amount = Math.round(Number(a[1].replace(/,/g, "")) * 100) / 100;
    if (!(amount > 0)) return null;
    const original = mainSentence(body, a.index);
    if (NOT_DONE.test(original) || NOT_DONE.test(subject)) return null;
    // direction: from the sentence with the amount, else the subject ("Debit alert")
    const pick = (s) => {
        const o = s.match(OUT), i = s.match(IN);
        if (o && (!i || o.index < i.index)) return "out";
        if (i) return "in";
        return /\bdebit/i.test(s) ? "out" : /\bcredit(?!\s*(card|limit))/i.test(s) ? "in" : null;
    };
    const direction = pick(original) ?? pick(subject);
    if (!direction) return null;
    const h = original.match(HINT) ?? all.match(HINT);
    const digits = h ? h[2].replace(/\D/g, "") : "";
    if (digits.length < 3) return null; // every real alert names the account or card
    const kind = /card/i.test(h[1]) && !/debit/i.test(h[1]) ? "card" : "bank"; // "BOBCARD **3368" is a card too
    const who = party(original, direction);
    const transfer = kind === "card" ? direction === "in" && CARD_PAID.test(original) : direction === "out" && BANK_TO_CARD.test(original);
    const bal = original.match(/\b(?:avl\.?|available|clear|closing)?\s*bal(?:ance)?\.?\s*(?:is|:)?\s*(?:rs\.?|inr|₹)\s*(-?[\d,]+(?:\.\d{1,2})?)/i);
    return {
        amount,
        direction,
        kind,
        digits,
        date: alertDate(original),
        description: (transfer
            ? kind === "card" ? "Card bill payment received" : "Credit card bill payment"
            : who || (direction === "out" ? (kind === "card" ? "Card purchase" : "Bank debit") : "Bank credit")
        ).slice(0, 200),
        original: original.slice(0, 300),
        transfer,
        balance: bal && kind === "bank" ? Number(bal[1].replace(/,/g, "")) : null,
    };
}

/** True when an account's alert number (what the person typed, digits only) fits the digits an alert shows. */
export function sameAccount(saved, digits) {
    const s = String(saved ?? "").replace(/\D/g, "");
    if (s.length < 3 || digits.length < 3) return false;
    return digits.includes(s) || s.includes(digits) || s.slice(-4) === digits.slice(-4);
}
