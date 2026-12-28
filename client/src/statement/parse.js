// Statement reader: turns the text of a bank passbook or credit card statement (HDFC, SBI, ICICI,
// Karnataka Bank and similar) into rows of {date, description, amount, direction}. Pure functions, no
// browser code, so it can be tested in Node. pdf.js (see pdf.js) supplies the text with its positions.
//
// How it reads a statement:
//  1. Text pieces are grouped into lines by their height on the page.
//  2. The column header (Date ... Withdrawal / Deposit / Debit / Credit / Amount ... Balance) gives the x
//     position of each money column.
//  3. A line with a date near its start and a money amount (always with paise, like 1,234.50) starts an
//     entry; the lines right under it without a date continue its description.
//  4. Income or expense comes from, in order: how the running balance moved, the money column the amount
//     sits in, a Cr / Dr mark, and finally the statement type (card purchases are expenses).
// Nothing here is sure, so the import screen shows every row for review before anything is saved.

import { describe, tidy } from "./narration.js";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n) => String(n).padStart(2, "0");
const fullYear = (y) => (y.length === 2 ? 2000 + Number(y) : Number(y));

/** "05/12/2026", "5-12-26", "05.12.2026", "05 Dec 2026", "05-Dec-26", "2026-12-05" -> "2026-12-05" (day first). */
export function parseDate(text) {
    const s = text.trim().replace(/[|,;:]+$/, ""); // HDFC writes "17/11/2026| 21:56"
    let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
    let d, mo, y;
    if (m) [, d, mo, y] = m;
    else if ((m = s.match(/^(\d{1,2})[\s-]?([A-Za-z]{3})[a-z]*[\s,-]*(\d{2}|\d{4})$/))) {
        d = m[1];
        mo = MONTHS.indexOf(m[2].toLowerCase()) + 1;
        y = m[3];
    } else if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/))) [, y, mo, d] = m;
    else return null;
    const day = Number(d), month = Number(mo), year = fullYear(String(y));
    if (!(month >= 1 && month <= 12 && day >= 1 && day <= 31 && year > 1990 && year < 2100)) return null;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCDate() !== day) return null; // 31/02 and the like
    return `${year}-${pad(month)}-${pad(day)}`;
}

// An amount always shows paise: 1,23,456.78 or 1234.50, maybe with ₹ / Rs / INR, a minus, and Cr / Dr after.
const AMOUNT = /^(-)?(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{2,3})*|\d+)\.(\d{2})\s*(cr|dr|c|d)?\.?$/i;
const MARK = /^(cr|dr|c|d)\.?$/i;

/** "1,234.50 Cr" -> {value: 1234.5, mark: "cr"}; anything else -> null. */
export function parseAmount(text) {
    const m = text.trim().match(AMOUNT);
    if (!m) return null;
    const value = Number(`${m[2].replace(/,/g, "")}.${m[3]}`);
    const mark = m[4] ? (m[4][0].toLowerCase() === "c" ? "cr" : "dr") : m[1] ? "dr" : null;
    return { value, mark };
}

// ICICI's card statements store the amounts they print in letters (H to P for 1 to 9, Q for 0), and lay an invisible copy
// in plain digits over them that is wrong (each amount divided by 1.2). The letters are what the page shows.
const CODED = /^`?([H-Q]{1,3}(?:,[H-Q]{2,3})*\.[H-Q]{2})( ?cr)?$/i;
const decode = (s) => s.replace(/[H-Q]/g, (c) => "QHIJKLMNOP".indexOf(c));

/** The text as the page shows it: pieces printed twice in one place kept once, and coded amounts put in digits. */
function asPrinted(items) {
    const near = new Map(); // page and line -> what is kept there
    const at = (i, dy = 0) => `${i.page} ${Math.round(i.y / 2) + dy}`;
    const around = (i) => [-1, 0, 1].flatMap((d) => near.get(at(i, d)) ?? []).filter((o) => Math.abs(o.y - i.y) < 1.5);
    const kept = [];
    for (const i of items) {
        const text = i.str.trim();
        if (!text || around(i).some((o) => o.str.trim() === text && Math.abs(o.x - i.x) < 3)) continue;
        kept.push(i);
        near.set(at(i), [...(near.get(at(i)) ?? []), i]);
    }
    const coded = kept.filter((i) => CODED.test(i.str.trim()));
    if (coded.length < 3) return kept; // a stray word in capitals
    const wrong = new Set(), marked = new Set();
    for (const c of coded)
        for (const o of around(c)) {
            const a = !coded.includes(o) && parseAmount(o.str);
            if (!a || Math.min(o.x + o.w, c.x + c.w) - Math.max(o.x, c.x) < 5) continue; // not over it
            wrong.add(o);
            if (a.mark === "cr") marked.add(c);
        }
    return kept
        .filter((i) => !wrong.has(i))
        .map((i) => {
            const m = coded.includes(i) && i.str.trim().match(CODED);
            return m ? { ...i, str: decode(m[1]) + (m[2] || marked.has(i) ? " Cr" : "") } : i;
        });
}

/** Groups positioned text pieces ({str, x, y, w, page}) into lines, top to bottom, left to right. */
export function toLines(items) {
    const lines = [];
    const sorted = items
        .filter((i) => i.str.trim())
        .sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
    for (const it of sorted) {
        const last = lines.at(-1);
        if (last && last.page === it.page && Math.abs(last.y - it.y) <= 3) last.cells.push(it);
        else lines.push({ page: it.page, y: it.y, cells: [it] });
    }
    for (const line of lines) {
        line.cells.sort((a, b) => a.x - b.x);
        line.text = line.cells.map((c) => c.str.trim()).join(" ");
    }
    return lines;
}

// Splits a line into words, keeping each word's x position (pdf.js often gives a whole phrase as one piece).
function words(line) {
    const out = [];
    for (const c of line.cells) {
        const parts = c.str.split(/(\s+)/);
        const per = c.w && c.str.length ? c.w / c.str.length : 5;
        let x = c.x;
        for (const p of parts) {
            if (p.trim()) out.push({ str: p, x, x2: x + p.length * per });
            x += p.length * per;
        }
    }
    return out;
}

// Header words for each money column.
const COLUMNS = {
    out: /^(withdrawals?|debits?|dr\.?|withdrawal ?amt\.?|debit ?amount)$/i,
    in: /^(deposits?|credits?|cr\.?|deposit ?amt\.?|credit ?amount)$/i,
    amount: /^(amount|amt\.?)$/i,
    date: /^(date|txn ?date|transaction ?date)$/i,
    balance: /^(balance|closing ?balance)$/i,
};

/** Finds the column header and returns the x centre of each money column it names. */
export function findColumns(lines) {
    for (let i = 0; i < lines.length; i++) {
        // a header can be stacked over up to three lines ("Transaction" over "Date", "Withdrawal" over "Amount (INR)")
        const near = [];
        for (const l of lines.slice(i, i + 3)) {
            // stop at the first entry: a line with money on it is data, not part of the heading
            if (l.page !== lines[i].page || lines[i].y - l.y >= 18 || (near.length && words(l).some((w) => parseAmount(w.str)))) break;
            near.push(l);
        }
        // column labels are short; a notice that happens to say "date ... details ... credit" is not a header
        if (near.some((l) => l.cells.some((c) => c.str.trim().length > 40))) continue;
        const text = near.map((l) => l.text).join(" ").toLowerCase();
        // the header names a date, a description and at least one money column
        if (!/date/.test(text) || !/(narration|description|particulars|details|remarks)/.test(text)) continue;
        if (!/(withdraw|debit|deposit|credit|amount|balance|\bdr\b|\bcr\b)/.test(text)) continue;
        const cols = {};
        for (const w of near.flatMap(words)) {
            const word = w.str.replace(/[()₹:]/g, "").trim();
            for (const [name, re] of Object.entries(COLUMNS)) {
                if (!re.test(word)) continue;
                const x = (w.x + w.x2) / 2;
                // two date columns (Transaction Date and Value Date, IDFC FIRST, Canara): each entry's first date
                // sits under the left one, whichever is printed first in the stacked heading
                if (cols[name] === undefined || (name === "date" && x < cols[name])) cols[name] = x;
            }
        }
        if (Object.keys(cols).length) return { index: i + near.length - 1, cols };
    }
    return { index: -1, cols: {} };
}

// Lines that are not entries. Dated lines are skipped only for the balance carried in or out.
const SKIP_DATED = /\b(opening balance|closing balance|balance (b\/f|c\/f|brought|carried)|brought forward|carried forward|b\/f|c\/f)\b/i;
const SKIP = /\b(opening balance|closing balance|balance (b\/f|c\/f|brought|carried)|brought forward|carried forward|b\/f|c\/f|grand total|total|statement summary|previous balance|total (amount )?due|minimum (amount )?due)\b/i;
const FOOTNOTE = /^\W*international spends\b/i;
const CARD = /\b(credit card|card ?no\.?|card number|minimum (amount )?due|total (amount )?due|payment due date)\b/i;
// The bank, from its name near the top of page 1 (first match wins, so longer names come before the shorter
// ones they contain: "Union Bank of India" before "Bank of India", "South Indian Bank" before "Indian Bank").
const BANKS = [
    ["HDFC Bank", /hdfc/i],
    ["State Bank of India", /state bank of india|\bsbi\b/i],
    ["ICICI Bank", /icici/i],
    ["IDFC FIRST Bank", /idfc/i],
    ["Axis Bank", /axis bank/i],
    ["Kotak Mahindra Bank", /kotak/i],
    ["Yes Bank", /\byes bank\b/i],
    ["IndusInd Bank", /indusind/i],
    ["IDBI Bank", /\bidbi\b/i],
    ["RBL Bank", /\brbl bank\b|ratnakar/i],
    ["Federal Bank", /federal bank/i],
    ["South Indian Bank", /south indian bank/i],
    ["Karnataka Bank", /karnataka bank/i],
    ["Karur Vysya Bank", /karur vysya/i],
    ["City Union Bank", /city union bank/i],
    ["Tamilnad Mercantile Bank", /tamilnad mercantile/i],
    ["Bandhan Bank", /bandhan/i],
    ["AU Small Finance Bank", /\bau small finance|au bank/i],
    ["Equitas Small Finance Bank", /equitas/i],
    ["Ujjivan Small Finance Bank", /ujjivan/i],
    ["Bank of Baroda", /bank of baroda/i],
    ["Punjab National Bank", /punjab national/i],
    ["Canara Bank", /canara bank/i],
    ["Union Bank of India", /union bank of india/i],
    ["Central Bank of India", /central bank of india/i],
    ["Indian Overseas Bank", /indian overseas/i],
    ["UCO Bank", /\buco bank\b/i],
    ["Bank of Maharashtra", /bank of maharashtra/i],
    ["Punjab & Sind Bank", /punjab (&|and) sind/i],
    ["Bank of India", /bank of india/i],
    ["Indian Bank", /\bindian bank\b/i],
    ["Standard Chartered", /standard chartered/i],
    ["HSBC", /\bhsbc\b/i],
    ["Citibank", /citibank/i],
    ["DBS Bank", /\bdbs bank\b/i],
    ["Paytm Payments Bank", /paytm payments bank/i],
    ["Airtel Payments Bank", /airtel payments bank/i],
];
// The first four letters of the IFSC code, for statements that print no bank name in their text.
const IFSC_BANKS = {
    HDFC: "HDFC Bank", SBIN: "State Bank of India", ICIC: "ICICI Bank", KARB: "Karnataka Bank", IDFB: "IDFC FIRST Bank",
    UTIB: "Axis Bank", KKBK: "Kotak Mahindra Bank", YESB: "Yes Bank", INDB: "IndusInd Bank", IBKL: "IDBI Bank",
    RATN: "RBL Bank", FDRL: "Federal Bank", SIBL: "South Indian Bank", KVBL: "Karur Vysya Bank", CIUB: "City Union Bank",
    TMBL: "Tamilnad Mercantile Bank", BDBL: "Bandhan Bank", AUBL: "AU Small Finance Bank", ESFB: "Equitas Small Finance Bank",
    UJVN: "Ujjivan Small Finance Bank", BARB: "Bank of Baroda", PUNB: "Punjab National Bank", CNRB: "Canara Bank",
    UBIN: "Union Bank of India", CBIN: "Central Bank of India", IOBA: "Indian Overseas Bank", UCBA: "UCO Bank",
    MAHB: "Bank of Maharashtra", PSIB: "Punjab & Sind Bank", BKID: "Bank of India", IDIB: "Indian Bank",
    SCBL: "Standard Chartered", HSBC: "HSBC", CITI: "Citibank", DBSS: "DBS Bank", PYTM: "Paytm Payments Bank",
    AIRP: "Airtel Payments Bank",
};

// Paying the card bill shows on both statements. On the card's own it is a transfer (left out of totals). On the
// bank's it is marked as a card bill: the server counts it only when the card's purchases are not in the app.
const CARD_PAYMENT_IN_CARD = /\b(payment|paymt|pymt|thank ?you|autopay|auto ?debit|bbps|neft|imps|upi)\b/i;
const CARD_PAYMENT_IN_BANK = /(credit ?card|card ?payment|cc ?(bill|payment|pymt)|autopay.*card|billdesk.*(card|cc)|\bcred\b|hdfc ?card|sbi ?card|icici ?card|amex|card ?bill|\batd\b.*auto ?debit|auto ?debit.*\bcc)/i;

/**
 * Narrow columns wrap: "1 Dec" over "2026", "01-12-" over "2026", an amount over its "Cr". Each line that
 * holds an amount starts an entry, and the lines right under it (no amounts of their own) are folded into
 * it column by column, so every entry comes out as one line again.
 */
function entryLines(lines, start) {
    // the column heading is printed again on every page: those lines are never part of an entry
    const heading = new Set(lines.slice(Math.max(0, start - 3), start).map((l) => l.text));
    const body = lines.slice(start).filter((l) => !heading.has(l.text));
    // how far apart this statement prints the lines of one cell: the most common small gap, plus some slack
    const gaps = {};
    body.forEach((l, k) => {
        const g = k && body[k - 1].page === l.page ? Math.round(body[k - 1].y - l.y) : 0;
        if (g >= 6 && g <= 24) gaps[g] = (gaps[g] || 0) + 1;
    });
    const pitch = Number(Object.entries(gaps).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12);
    const wrapGap = Math.max(16, pitch + 3);
    const anchors = body.filter((l) => words(l).some((w) => parseAmount(w.str)));
    // Some statements (ICICI passbooks) start each description a few points above the line with the date and
    // amounts. If most entries have text just above them, that text belongs to them, not to the entry before.
    const above = anchors
        .map((a) => body.filter((l) => l.page === a.page && !anchors.includes(l) && l.y > a.y && l.y - a.y <= 8).map((l) => l.y - a.y))
        .filter((d) => d.length)
        .map((d) => Math.max(...d));
    const lead = anchors.length > 1 && above.length >= anchors.length * 0.6 ? Math.max(...above) + 1 : 0;
    // Others (IDFC FIRST) centre a wrapped description on its entry: a line above the date line, one on it, one
    // below. Then most entries have text above them that is nearer to them than to the entry before, and each
    // such line goes to whichever entry it is nearer to.
    const nearAbove = anchors.filter((a, i) => {
        const prev = anchors[i - 1];
        return body.some(
            (l) => l.page === a.page && !anchors.includes(l) && !SKIP.test(l.text) && l.y > a.y && l.y - a.y <= wrapGap &&
                (!prev || prev.page !== a.page || prev.y - l.y > l.y - a.y),
        );
    }).length;
    const centred = !lead && anchors.length > 2 && nearAbove >= anchors.length * 0.6;
    // In a centred statement, the text lines between two entries are split at the widest gap between them: the
    // lines above it end the first entry's description, the lines below it start the next one's.
    const toNext = new Set();
    if (centred) {
        anchors.forEach((b, i) => {
            const a = anchors[i - 1];
            const between = body.filter(
                (l) => l.page === b.page && !anchors.includes(l) && !SKIP.test(l.text) && l.y > b.y && (!a || a.page !== b.page || l.y < a.y),
            ); // top to bottom
            if (!a || a.page !== b.page) {
                // the first entry on a page: only the lines right above it, each within a wrapped line's reach
                let y = b.y;
                for (const l of [...between].reverse()) {
                    if (l.y - y > wrapGap) break;
                    toNext.add(l);
                    y = l.y;
                }
                return;
            }
            const ys = [a.y, ...between.map((l) => l.y), b.y];
            let cut = 0, widest = -1;
            for (let j = 0; j < ys.length - 1; j++) if (ys[j] - ys[j + 1] > widest) (widest = ys[j] - ys[j + 1]), (cut = j);
            between.slice(cut).forEach((l) => toNext.add(l));
        });
    }

    // `seg` is the length of a cell's last printed line: HDFC cuts long narrations at a fixed width (about 40
    // characters), even in the middle of a word, so after a full-width line the next one is joined without a space.
    // That is only assumed when most long lines in the statement have exactly the same length.
    const long = anchors.flatMap((a) => a.cells.map((c) => c.str.trim().length)).filter((n) => n >= 30);
    const counts = {};
    long.forEach((n) => (counts[n] = (counts[n] || 0) + 1));
    const [width, seen] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
    const fixedWidth = seen >= 3 && seen >= long.length * 0.5 ? Number(width) : 0; // most long lines cut at one width
    // IDFC FIRST cuts by width instead: a column whose text lines mostly end at the same right edge is cut there,
    // mid-word, so a line ending at that edge joins the next one without a space. Ragged, word-wrapped columns
    // (ICICI) have no such edge.
    const byLeft = {};
    for (const l of body)
        for (const c of l.cells) {
            const t = c.str.trim();
            if (t.length < 8 || parseAmount(t) || parseDate(t) || !c.w) continue;
            (byLeft[Math.round(c.x / 4)] ??= []).push(c.x + c.w);
        }
    const edges = [];
    for (const [left, rights] of Object.entries(byLeft)) {
        if (rights.length < 8) continue;
        const right = Math.max(...rights);
        if (rights.filter((r) => right - r < 6).length >= rights.length * 0.6) edges.push({ left: Number(left) * 4, right });
    }
    const atEdge = (x, x2) => edges.some((e) => Math.abs(x - e.left) < 6 && e.right - x2 < 6);
    const blocks = anchors.map((a) => ({ page: a.page, y: a.y, lastY: a.y, cells: a.cells.map((c) => ({ ...c, x2: c.x + (c.w || 0), seg: c.str.trim().length, end: c.x + (c.w || 0) })), text: a.text }));
    const fold = (block, line, before) => {
        for (const c of line.cells) {
            const x2 = c.x + (c.w || 0);
            let best = null, overlap = -6; // a few points of slack for ragged edges
            for (const t of block.cells) {
                const o = Math.min(t.x2, x2) - Math.max(t.x, c.x);
                if (o > overlap) (best = t), (overlap = o);
            }
            const s = c.str.trim(), t = best?.str.trim();
            if (best) {
                const word = (a, b) => /[A-Za-z0-9.]$/.test(a) && /^[A-Za-z0-9]/.test(b);
                const cut = (fixedWidth && best.seg >= fixedWidth - 1 && word(t, s)) || (atEdge(best.x, best.end) && word(t, s)); // a word split by the wrap
                const cutAbove = atEdge(c.x, x2) && (word(s, t) || /[-/]$/.test(s)); // the line above ends at the edge
                best.str = before ? (cutAbove ? s + t : `${s} ${t}`) : /[-/]$/.test(t) || cut ? t + s : `${t} ${s}`;
                if (!before) best.end = x2;
                best.seg = s.length;
                best.x = Math.min(best.x, c.x);
                best.x2 = Math.max(best.x2, x2);
                best.w = best.x2 - best.x;
            } else block.cells.push({ ...c, x2, seg: c.str.trim().length, end: x2 });
        }
        block.cells.sort((a, b) => a.x - b.x);
        block.text = block.cells.map((c) => c.str.trim()).join(" ");
    };
    let k = -1; // index of the block the lines below belong to
    let pending = []; // lines above the next entry, top to bottom; folded into it when it is reached
    for (const line of body) {
        const at = anchors.indexOf(line);
        if (at >= 0) {
            for (const l of pending.reverse()) fold(blocks[at], l, true); // each goes in front: last one first
            pending = [];
            k = at;
            continue;
        }
        if (SKIP.test(line.text)) { if (k >= 0) blocks[k].lastY = -Infinity; continue; }
        const next = blocks[k + 1];
        if (lead && next && next.page === line.page && line.y > next.y && line.y - next.y <= lead) { pending.push(line); continue; }
        if (toNext.has(line)) { pending.push(line); continue; }
        const cur = blocks[k];
        // a wrapped cell sits right under its entry (or under the text already folded into it)
        if (cur && line.page === cur.page && cur.lastY - line.y < wrapGap) { fold(cur, line, false); cur.lastY = line.y; }
        else if (cur) cur.lastY = -Infinity; // anything further down is not part of this entry
    }
    return blocks;
}

/** Cleans a description: no long digit runs (card, account or reference numbers), single spaces, at most 200 characters. */
export function cleanNote(text) {
    return text
        .replace(/\(\s*ref\s*#?[^)]*\)?/gi, " ") // "(Ref# 1234...)"
        .replace(/[xX*]{2,}\d{2,}/g, " ") // masked card numbers like XXXX1234
        .replace(/\d{6,}/g, " ")
        .replace(/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{8,}\b/g, " ") // reference codes like H41Z532YYWI
        .replace(/[/|]+/g, " ")
        .replace(/\s+/g, " ")
        .replace(/[\s,.:;-]+$/, "") // no dangling punctuation once numbers are gone
        .trim()
        .slice(0, 200);
}

/**
 * Reads a statement from its positioned text. Returns {kind: "bank" | "card", bank, rows, opening}.
 * Each row: {date, description, amount, direction: "in" | "out", sure, transfer}. `sure` is false when the
 * direction was a guess; `transfer` marks a likely card bill payment or own transfer, `bill` a card bill paid from this account.
 */
// "IMPS to Vedavedya B H" with holder "vedavedya b h": the other side of a transfer is the holder themselves
// A date inside a line of text: "14/10/2026", "14 Oct, 2026", "October 14, 2026".
const DATES = /\b(\d{1,2}[/.-]\d{1,2}[/.-](?:\d{4}|\d{2})|\d{1,2}[\s-]?[a-z]{3,9}[\s,'-]*(?:\d{4}|\d{2})|[a-z]{3,9} \d{1,2}, ?\d{4})\b/gi;
const looseDate = (s) => parseDate(s.replace(/^([a-z]+) (\d{1,2}), ?(\d{4})$/i, "$2 $1 $3").replace(/'/g, ""));

/**
 * What a card statement prints about itself: {from, to, due, bought, paid}: its period, statement date, total due, and what
 * its purchases and its payments and credits add up to, each null when it is not found. A value stands to the right of its label, or under it: the nearest one within three lines.
 */
function cardStatement(lines, rows) {
    const head = lines.filter((l) => l.page <= 2).map((l) => ({ ...l, cells: l.cells.filter((c) => c.str.trim().length <= 70) })).filter((l) => l.cells.length); // no fine print
    const flat = head.map((l) => {
        const at = [];
        let text = "";
        for (const w of words(l)) {
            at.push({ from: text.length, x: w.x, x2: w.x2 });
            text += `${w.str} `;
        }
        const x = (i) => at.findLast((w) => w.from <= i) ?? at[0];
        return { page: l.page, y: l.y, text, x };
    });
    const find = (label, read) => {
        for (let i = 0; i < flat.length; i++) {
            const m = flat[i].text.match(label);
            if (!m) continue;
            const end = m.index + m[0].length;
            const right = read(flat[i].text.slice(end));
            if (right.length) return right;
            const mid = (flat[i].x(m.index).x + flat[i].x(end - 1).x2) / 2;
            for (const l of flat.slice(i + 1, i + 4)) {
                if (l.page !== flat[i].page || flat[i].y - l.y > 45) break;
                const under = read(l.text).map((v) => ({ ...v, off: Math.abs((l.x(v.at).x + l.x(v.at + v.size - 1).x2) / 2 - mid) }));
                if (under.length) {
                    const best = Math.min(...under.map((v) => v.off));
                    if (best < 70) return under.slice(under.findIndex((v) => v.off === best));
                }
            }
        }
        return [];
    };
    const money = (text) =>
        [...text.matchAll(/\S+/g)].flatMap((m) => {
            const a = parseAmount(m[0].replace(/^[C`₹]+(?=\d)/, ""));
            const credit = a?.mark === "cr" || /^\s*cr\b/i.test(text.slice(m.index + m[0].length));
            return a ? [{ value: credit ? 0 : a.value, at: m.index, size: m[0].length }] : [];
        });
    const dates = (text) => [...text.matchAll(DATES)].flatMap((m) => (looseDate(m[0]) ? [{ value: looseDate(m[0]), at: m.index, size: m[0].length }] : []));
    const due = find(/total (?:amount |payment )?dues?\b(?! date)/i, money)[0]?.value || null;
    const cycle = find(/(?:statement|billing) (?:period|cycle)/i, (t) => (dates(t).length > 1 ? dates(t) : [])).slice(0, 2).map((d) => d.value).sort();
    let [from = null, to = null] = cycle;
    to ??= find(/(?:statement|billing|bill) (?:generation )?date/i, dates)[0]?.value ?? null;
    // a date that does not fit the entries was something else
    const last = rows.map((r) => r.date).sort().at(-1);
    const days = (a, b) => (new Date(b) - new Date(a)) / 86400000;
    if (to && last && (to < last || days(last, to) > 45)) from = to = null;
    if (from && (days(from, to) > 70 || days(from, to) < 5)) from = null;
    const sum = (label) => find(label, money)[0]?.value ?? null;
    return { from, to, due, bought: sum(/purchases? ?\/ ?(?:charges|debits)/i), paid: sum(/payments? ?\/ ?credits/i) };
}

const ownName = (sentence, holder) => {
    const party = sentence.match(/^(?:IMPS|NEFT|RTGS|UPI payment) (?:to|from) ([^:]+)$/i)?.[1]?.trim().toLowerCase();
    return !!party && party.length >= 4 && (party === holder || holder.startsWith(party) || party.startsWith(holder));
};

export function readStatement(items) {
    const lines = toLines(asPrinted(items));
    const all = lines.map((l) => l.text).join("\n");

    // the bank's name from the top of the first page (descriptions further down name other banks' cards)
    const top = lines.filter((l) => l.page === 1).slice(0, 8).map((l) => l.text).join("\n");
    // some statements never print the bank's name, only its IFSC code ("RTGS/NEFT IFSC : HDFC0001234")
    const ifsc = lines.filter((l) => l.page === 1).slice(0, 40).map((l) => l.text).join(" ").match(/\bifsc\b[^A-Z]{0,12}([A-Z]{4})0[A-Z0-9]{6}/i)?.[1]?.toUpperCase();
    // or, on a card's statement, only in its small print ("ICICI Bank Credit Card GST Number")
    const own = lines.filter((l) => l.page === 1).map((l) => l.text.match(/(.{3,40}) credit card (?:gst|statement|account)/i)?.[1]).filter(Boolean).join("\n");
    const bank = BANKS.find(([, re]) => re.test(top))?.[0] ?? IFSC_BANKS[ifsc] ?? BANKS.find(([, re]) => re.test(own))?.[0] ?? null;
    // the account holder, printed near the top ("MR. VEDAVEDYA B H"): money sent to or from the same name is a
    // move between their own accounts, not spending or income
    const holder = lines
        .filter((l) => l.page === 1)
        .slice(0, 30)
        .map((l) => l.text.match(/\b(?:mr|mrs|ms|miss|dr|m\/s)\.?\s+([a-z][a-z .]{3,40}?)(?=\s{2,}|\s+(?:phone|email|cust|account|a\/c|state|city|address)\b|$)/i)?.[1])
        .find(Boolean)
        ?.replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
    const { index: headerAt, cols } = findColumns(lines);
    // Withdrawal / Deposit / Balance columns mean a passbook, whatever the fine print mentions
    const kind = cols.in !== undefined || cols.out !== undefined || cols.balance !== undefined ? "bank" : CARD.test(all) ? "card" : "bank";
    const hasBalance = cols.balance !== undefined;

    const rows = [];
    let opening = null;
    // a side panel printed left of the table (ICICI cards) is not part of any entry; a serial number there is
    const aside = (c) => cols.date !== undefined && c.x + (c.w || 0) < cols.date - 15 && !/^\d{1,4}\.?$/.test(c.str.trim());
    // ICICI ends its table with this footnote; the rest of that page is small print
    const ended = {};
    for (const l of lines) if (FOOTNOTE.test(l.text)) ended[l.page] ??= l.y;
    const table = lines.map((l, i) => {
        if (i > headerAt && l.y <= (ended[l.page] ?? -Infinity)) return { ...l, cells: [] };
        if (i <= headerAt || !l.cells.some(aside)) return l;
        const cells = l.cells.filter((c) => !aside(c));
        return { ...l, cells, text: cells.map((c) => c.str.trim()).join(" ") };
    });
    for (const line of entryLines(table.filter((l) => l.cells.length), Math.max(0, headerAt + 1))) {
        const ws = words(line);
        // money amounts on the line, with any Cr / Dr written as a separate word right after
        const amounts = [];
        ws.forEach((w, k) => {
            const a = parseAmount(w.str);
            if (!a) return;
            const next = ws[k + 1];
            if (!a.mark && next && MARK.test(next.str)) a.mark = next.str[0].toLowerCase() === "c" ? "cr" : "dr";
            // HDFC cards put "+" before a credit, often with the rupee sign (read as "C" or "₹") in between
            const before = ws.slice(Math.max(0, k - 2), k).map((v) => v.str);
            if (!a.mark && before.includes("+")) a.mark = "cr";
            amounts.push({ ...a, x: (w.x + w.x2) / 2, k });
        });
        if (!amounts.length) continue;
        // a date among the first few words (some statements start with a serial number)
        let dateAt = -1, date = null;
        for (let k = 0; k < Math.min(4, ws.length) && !date; k++) {
            date = parseDate(ws[k].str) || (ws[k + 2] && parseDate(`${ws[k].str} ${ws[k + 1].str} ${ws[k + 2].str}`));
            if (date) {
                dateAt = parseDate(ws[k].str) ? k : k + 2;
                // only a short serial number may come before the date (a loan or card number means a summary table),
                // and the date has to sit under the header's Date column
                const lead = ws.slice(0, k).map((v) => v.str);
                const offColumn = cols.date !== undefined && Math.abs(ws[k].x - cols.date) > 45 && Math.abs((ws[k].x + ws[k].x2) / 2 - cols.date) > 45;
                if (lead.some((v) => !/^\d{1,4}\.?$/.test(v)) || offColumn) date = null;
                break;
            }
        }
        if (!date || SKIP_DATED.test(line.text)) {
            if (/opening balance|brought forward|balance b\/f|^b\/f/i.test(line.text)) {
                const a = amounts.at(-1);
                opening = a.value * (a.mark === "dr" ? -1 : 1);
            }
            continue;
        }

        // which amount is the running balance, and which is the entry
        let balance = null;
        let money = amounts;
        if (hasBalance && amounts.length > 1) {
            const b = amounts.reduce((p, a) => (Math.abs(a.x - cols.balance) < Math.abs(p.x - cols.balance) ? a : p));
            if (Math.abs(b.x - cols.balance) < 60) { balance = b; money = amounts.filter((a) => a !== b); }
        } else if (kind === "bank" && amounts.length > 1) {
            balance = amounts.at(-1);
            money = amounts.slice(0, -1);
        }
        money = money.filter((a) => a.value > 0);
        if (!money.length) continue;
        const entry = money[0];

        let direction = null, sure = false;
        const prev = rows.length ? rows.at(-1).balance : opening;
        if (balance && prev != null) {
            const delta = Math.round((balance.value * (balance.mark === "dr" ? -1 : 1) - prev) * 100) / 100;
            if (Math.abs(Math.abs(delta) - entry.value) < 0.01) { direction = delta > 0 ? "in" : "out"; sure = true; }
        }
        if (!direction && (cols.in !== undefined || cols.out !== undefined)) {
            const dIn = cols.in === undefined ? Infinity : Math.abs(entry.x - cols.in);
            const dOut = cols.out === undefined ? Infinity : Math.abs(entry.x - cols.out);
            if (Math.min(dIn, dOut) < 80) { direction = dIn < dOut ? "in" : "out"; sure = true; }
        }
        if (!direction && entry.mark) { direction = entry.mark === "cr" ? "in" : "out"; sure = true; }
        if (!direction) direction = "out"; // card purchases, or a guess the person can flip

        // description: the words between the date and the first amount, minus other dates and bare numbers
        const firstAmount = Math.min(...amounts.map((a) => a.k));
        let from = dateAt + 1; // a value date often follows the transaction date: skip it too
        if (ws[from] && parseDate(ws[from].str)) from += 1;
        else if (ws[from + 2] && parseDate(`${ws[from].str} ${ws[from + 1].str} ${ws[from + 2].str}`)) from += 3;
        const description = ws
            .slice(from, firstAmount)
            .map((w) => w.str)
            .filter((s) => !parseDate(s) && !/^-?\d+$/.test(s) && !/^\d{1,2}:\d{2}(:\d{2})?$/.test(s)) // no dates, serials, times
            .filter((s) => !/^[+C₹l|#]$/.test(s)) // signs and stray glyphs (HDFC's rupee sign comes through as "C")
            .join(" ");
        const row = {
            date,
            description,
            amount: entry.value,
            mark: entry.mark,
            direction,
            sure,
            balance: balance ? balance.value * (balance.mark === "dr" ? -1 : 1) : null,
        };
        rows.push(row);
    }

    // the closing balance: the running balance on the newest line (statements list oldest first or newest first)
    let closing = null;
    const withBalance = rows.filter((r) => r.balance != null);
    if (kind === "bank" && withBalance.length) {
        const newestFirst = rows[0].date > rows.at(-1).date;
        const last = newestFirst ? withBalance[0] : withBalance.at(-1);
        closing = { balance: Math.round(last.balance * 100) / 100, date: last.date };
    }

    // card statements mark only credits (Cr); when this one does, an unmarked row is surely a purchase
    if (kind === "card" && rows.some((r) => r.mark === "cr")) for (const r of rows) if (!r.mark) r.sure = true;
    for (const r of rows) {
        delete r.mark;
        const raw = r.description;
        r.original = cleanNote(raw); // the bank's wording without numbers, shown under the sentence for checking
        r.description = describe(raw, r.direction, kind) ?? tidy(r.original);
        r.bill = kind === "bank" && r.direction === "out" && CARD_PAYMENT_IN_BANK.test(r.original); // pays a credit card
        r.transfer =
            kind === "card"
                ? r.direction === "in" && CARD_PAYMENT_IN_CARD.test(r.original) && !/refund|reversal|cashback/i.test(r.original)
                : r.bill || // the bank's words, not our sentence
                  (!!holder && ownName(r.description, holder));
        delete r.balance;
    }
    return { kind, bank, rows, opening, closing, statement: kind === "card" ? cardStatement(lines, rows) : null };
}
