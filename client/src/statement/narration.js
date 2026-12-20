// Turns a bank's narration ("MMT/IMPS/633023504395/RDA Vostro FIR /WISE PAYME/HDFC Bank") into a short
// sentence ("RDA Vostro FIR: IMPS from Wise Payme"). Reference numbers, UPI ids and IFSC codes are left out.
//
// To support a new kind of entry, add a row to TYPES: `match` finds where the narration starts, and
// `say(parts, dir)` builds the sentence from its pieces (split on / and -). `dir` is "in" or "out".
// The first row that matches wins, so put specific rows before general ones.
// Rows marked `card: true` apply to credit card statements only.

const BANK = /\b(bank|bk|ltd bank)\b|^(sbi|hdfc|icici|axis|kotak|yes|indusind|canara|union|baroda|pnb|idfc|federal|kbl)\b|^(ICIC|HDFC|SBIN|UTIB|KKBK|KARB|CNRB|BARB|PUNB|IDIB|UBIN|YESB|INDB|FDRL|IDFB|CITI|BOFA|SCBL|HSBC|DBSS)$/i; // names, or the 4-letter IFSC bank codes
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const GENERIC = /^(upi|imps|neft|rtgs|mmt|ach|nach|payment|payment fr?o?m?|payment to|payment on|pay to|transfer|imps transactio?n?|neft transfer|na|null|trxn|nach trxn|txn|cr|dr|ref)$/i;

/** True for pieces that carry no meaning for a person: reference numbers, ids, UPI ids, IFSC codes. */
function noise(p) {
    const s = p.trim();
    return (
        !s ||
        s.includes("@") || // UPI id
        IFSC.test(s) ||
        /^\d{5,}$/.test(s) || // reference number
        /^[A-Za-z]{0,4}\d{6,}/.test(s) || // reference with a short prefix
        (/\d/.test(s) && /[A-Za-z]/.test(s) && !/\s/.test(s) && s.length >= 10) || // mixed id like ICIdb873d4f8...
        /^oid/i.test(s) || // payment-gateway order ids
        /^x{3,}/i.test(s) // masked account numbers
    );
}

// Words that stay in capitals when a name is tidied. Add to this list as new ones turn up.
export const ACRONYMS = new Set(["ATM", "UPI", "IMPS", "NEFT", "RTGS", "EMI", "GST", "IGST", "CGST", "SGST", "NACH", "ACH", "BSE", "NSE", "LIC", "SIP", "HDFC", "ICICI", "SBI", "CRED", "UBER", "BMTC", "BESCOM", "BWSSB", "IRCTC", "IKEA", "RDA", "FIR", "KSRTC", "LPG", "HP", "IOCL", "BPCL", "HPCL", "PF", "EPF", "PPF", "NPS", "TDS", "ITR", "OTT", "DTH", "ACT", "KFC", "IT", "AI", "UK", "USA", "US", "EU", "BBMP"]);

/** "HARISHYAMA" -> "Harishyama"; words with lower case letters are left alone. */
export function tidy(name) {
    return name
        .trim()
        .replace(/\s+/g, " ")
        .split(" ")
        .map((w) => {
            if (/^(LTD|PVT|CO|INC)\.?$/.test(w)) return w[0] + w.slice(1).toLowerCase();
            // known acronyms stay in capitals, and so do short words without vowels (MG, STN)
            const keep = ACRONYMS.has(w.replace(/[^A-Z]/g, "")) || (w.length <= 4 && !/[AEIOU]/.test(w));
            return w === w.toUpperCase() && /[A-Z]{2,}/.test(w) && !keep ? w[0] + w.slice(1).toLowerCase() : w;
        })
        .join(" ");
}

// A word that is an id, not a word: digits, a UPI id, or letters mixed with digits (ICIdb873d4f8...).
const idWord = (w) => /^\d+$/.test(w) || w.includes("@") || (/\d/.test(w) && /[A-Za-z]/.test(w) && w.length >= 6) || /^[A-Z]{3,}[a-z]{2,}$/.test(w);

/** One piece without its id words; "" when nothing readable is left. */
const readable = (p) => p.split(/\s+/).filter((w) => w && !idWord(w)).join(" ").trim();

/** The useful pieces of a narration: no ids, no bank names, no generic words. */
function pieces(text, sep = /[/]/) {
    return text
        .split(sep)
        .map((p) => (noise(p) ? "" : readable(p)))
        .filter((p) => p && !BANK.test(p) && !GENERIC.test(p));
}

/** A UPI or payment note worth keeping: not a truncated "Payment fo" / "Pay via Ra", not an id, not a bank. */
const goodNote = (p) => {
    const t = p && !noise(p) ? readable(p) : "";
    return t && !/^pay(ment)?\b/i.test(t) && !BANK.test(t) && !GENERIC.test(t) && t.length > 2 ? t : null;
};

// The handle in a UPI id names the app when the payee's name is missing: "xx@paytm" -> "Paytm".
const APPS = { paytm: "Paytm", ptys: "Paytm", pty: "Paytm", ybl: "PhonePe", ibl: "PhonePe", axl: "PhonePe", okaxis: "Google Pay", okhdfcbank: "Google Pay", okicici: "Google Pay", oksbi: "Google Pay", rzp: "Razorpay", cashfree: "Cashfree" };
const appOf = (text) => {
    const m = text.match(/@([^/]*)/); // up to the next "/", spaces removed: "@p aytm" was "@paytm" wrapped
    if (!m) return null;
    const h = m[1].replace(/[^a-z]/gi, "").toLowerCase();
    if (!h) return null;
    return Object.entries(APPS).find(([k]) => h.startsWith(k) || (h.length >= 3 && k.startsWith(h)))?.[1] ?? null; // "@pay" when "paytm" wrapped
};

const join = (main, note) => (note && note.toLowerCase() !== main.toLowerCase() ? `${main}: ${note}` : main);
const party = (dir) => (dir === "in" ? "from" : "to");

export const TYPES = [
    // ---- credit card statements ----
    { id: "card-emi-principal", card: true, match: /emi.{0,6}prin/i, say: () => "EMI instalment (principal)" },
    { id: "card-emi-interest", card: true, match: /emi.{0,6}int/i, say: () => "EMI instalment (interest)" },
    {
        id: "card-gst",
        card: true,
        match: /\b[icsu]?gst\b/i,
        say: (_, __, text) => {
            const rate = text.match(/rate\s*(\d+(\.\d+)?)/i)?.[1];
            return `GST on card charges${rate ? ` (${Number(rate)}%)` : ""}`;
        },
    },
    { id: "card-payment", match: /\b(bppy|payment received|thank you|cc payment|autopay|bbps payment)\b/i, say: (_, dir) => (dir === "in" ? "Card bill payment received" : "Credit card bill payment") },
    { id: "card-refund", card: true, match: /\b(refund|reversal)\b/i, say: (_, __, text) => `Refund${(m => (m ? ` from ${tidy(m)}` : ""))(text.replace(/.*\b(refund|reversal)\b/i, "").replace(/[^A-Za-z ]/g, " ").trim())}` },
    { id: "cashback", card: true, match: /\bcash ?back\b/i, say: () => "Cashback" },
    { id: "card-fee", card: true, match: /\b(annual fee|late fee|finance charge|joining fee|fuel surcharge)\b/i, say: (_, __, text) => tidy(text.match(/\b(annual fee|late fee|finance charges?|joining fee|fuel surcharge)\b/i)[0]) },

    // ---- bank passbooks ----
    { id: "imps-fee", match: /\bimps p2p\b|\bimps (charges?|chgs?|comm)\b/i, say: () => "IMPS charges" },
    {
        // IDFC FIRST: UPI/DR/<ref>/<payee>/<bank code>/<start of the UPI id>/<note>  (CR for money in)
        id: "upi-idfc",
        match: /\bupi\/(dr|cr)\/\d+\//i,
        say: (_, dir, text) => {
            const parts = text.replace(/^.*?\bupi\/(dr|cr)\/\d+\//i, "").split("/").map((p) => p.trim());
            const name = readable(parts[0] ?? "");
            const note = goodNote(parts.slice(3).join(" ").replace(/\bupi\b/gi, "").trim());
            return join(`UPI payment ${party(dir)} ${name ? tidy(name) : appOf(text) ?? "someone"}`, note ? tidy(note) : "");
        },
    },
    {
        id: "upi",
        match: /\bupi[/-]/i,
        say: (_, dir, text) => {
            // ICICI: UPI/<payee>/<upi id>/<note>/<bank>/<refs>   HDFC: UPI-<payee>-<upi id>-<IFSC>-<ref>-<note>
            const rest = text.replace(/^.*?\bupi[/-]/i, "");
            const parts = rest.split(rest.includes("/") ? /[/]/ : /-/).map((p) => p.trim());
            const at = parts.findIndex((p) => p.includes("@"));
            const head = pieces((at >= 0 ? parts.slice(0, at) : parts).join("/"));
            const name = head[0] ? tidy(head[0]) : appOf(rest) ?? "someone";
            const note = at >= 0 ? goodNote(parts[at + 1]) ?? (rest.includes("-") && !rest.includes("/") ? goodNote(parts.at(-1)) : null) : head[1];
            return join(`UPI ${dir === "in" ? "payment from" : "payment to"} ${name}`, note ? tidy(note) : "");
        },
    },
    {
        id: "imps",
        match: /\b(mmt[/-])?imps[/-]/i,
        say: (_, dir, text) => {
            // ICICI: MMT/IMPS/<ref>/<remark>/<name>/<bank>   HDFC: IMPS-<ref>-<name>-<bank>-<remark>
            const rest = text.replace(/^.*?\bimps[/-]/i, "");
            const slash = rest.includes("/");
            const list = pieces(rest, slash ? /[/]/ : /-/);
            const [remark, name] = slash ? (list.length >= 2 ? list : [null, list[0]]) : [list[1], list[0]];
            const main = `IMPS ${party(dir)} ${name ? tidy(name) : "another account"}`;
            return remark ? `${tidy(remark)}: ${main}` : main;
        },
    },
    {
        id: "neft-rtgs",
        match: /\b(neft|rtgs)\b/i,
        say: (_, dir, text) => {
            const kind = /rtgs/i.test(text) ? "RTGS" : "NEFT";
            const rest = text.replace(/^.*?\b(neft|rtgs)\b\s*(cr|dr)?/i, "");
            const [who, ...more] = pieces(rest, /[/-]/);
            const main = `${kind} ${party(dir)} ${who ? tidy(who) : "another account"}`;
            return /\bsal(ary)?\b/i.test(text) && dir === "in" ? `Salary: ${main}` : join(main, more.length ? tidy(more.join(", ")) : "");
        },
    },
    {
        id: "nach",
        match: /\b(n?ach)[/-]/i,
        say: (_, dir, text) => {
            const rest = text.replace(/^.*?\bn?ach[/-]/i, "");
            const [who] = pieces(rest).map((p) => p.replace(/^(bd|tp ach)-?\s*/i, ""));
            const name = who ? tidy(who) : "a company";
            return dir === "in" ? `Auto credit from ${name}` : `Auto debit (NACH) to ${name}`;
        },
    },
    { id: "card-autodebit", match: /\b(atd|auto ?debit)\b.*\b(cc|card)/i, say: () => "Credit card bill auto debit" },
    { id: "atm", match: /\b(atm|nfs|atw|cash wdl|cash withdrawal)\b/i, say: (_, __, text) => {
        const place = pieces(text.replace(/\b(atm|nfs|atw|cash|wdl|withdrawal)\b/gi, " "), /[/-]/).join(" ").replace(/\d+/g, "").trim();
        return `Cash withdrawal${place ? ` at ${tidy(place)}` : " at an ATM"}`;
    } },
    { id: "pos", match: /\b(pos|pcd|vps|ecom)\b/i, say: (_, __, text) => {
        const shop = text.replace(/^.*?\b(pos|pcd|vps|ecom)\b/i, "").replace(/\b[xX*\d]{4,}\b/g, " ").replace(/[^A-Za-z&' ]/g, " ").replace(/\s+/g, " ").trim();
        return `Card payment${shop ? ` at ${tidy(shop)}` : ""}`;
    } },
    { id: "bill", match: /\b(bil|bpay|billpay|bbps)\b/i, say: (_, __, text) => {
        const [, ...p] = pieces(text, /[/-]/);
        return `Bill payment${p.length ? `: ${tidy(p.at(-1))}` : ""}`;
    } },
    { id: "interest", match: /\b(int\.?\s?pd|interest|int\.?\s?cr|credit interest)\b/i, say: (_, dir) => (dir === "in" ? "Interest credited" : "Interest charged") },
    {
        id: "salary",
        match: /\bsal(ary)?\b/i,
        say: (_, __, text) => {
            // the employer usually follows the word ("02 Salary ACME TECHNOLOGIES"); otherwise the first readable piece
            const after = readable(text.match(/\bsal(ary)?\b[\s:-]*([A-Za-z][A-Za-z .&]{2,40})/i)?.[2] ?? "");
            const p = after && !BANK.test(after) && !GENERIC.test(after) ? after : pieces(text.replace(/\bsal(ary)?\b/i, ""), /[/-]/)[0];
            return `Salary${p ? `: ${tidy(p)}` : ""}`;
        },
    },
    { id: "cheque", match: /\b(chq|cheque|clg|clearing)\b/i, say: (_, dir) => (dir === "in" ? "Cheque deposited" : "Cheque payment") },
    { id: "charges", match: /\b(sms charges|chrg|charges|amc|min bal)\b/i, say: () => "Bank charges" },
    { id: "cash-deposit", match: /\b(cash dep|by cash|cash deposit)\b/i, say: () => "Cash deposit" },
];

/**
 * A readable sentence for one statement line, or null when no row in TYPES matches (the caller then keeps the
 * cleaned original). `text` is the narration as printed, with its / and - separators.
 */
export function describe(text, dir, kind = "bank") {
    const flat = text.replace(/\s+/g, " ").trim();
    for (const t of TYPES) {
        if ((t.card && kind !== "card") || !t.match.test(flat)) continue;
        try {
            const out = t.say(pieces(flat), dir, flat);
            if (out) return out.replace(/\s+/g, " ").replace(/\s+([:,])/g, "$1").trim().slice(0, 200);
        } catch {
            // a rule that can't handle this line falls through to the next one
        }
    }
    return null;
}
