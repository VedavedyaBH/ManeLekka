// Import rules, applied to statement lines in the browser (pure, so it can be tested in Node).
// A rule is { direction, category, kind, text: {op, value} | null, amount: {op, value, value2} | null } (see ruleService).
// Text rules look at both the bank's own wording and the sentence made from it, ignoring case and extra spaces.

const norm = (s) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();

/** True when the rule's description test (if any) fits this wording. */
function textFits(rule, text) {
    if (!rule.text) return true;
    const t = norm(text), v = norm(rule.text.value);
    if (!v) return false;
    if (rule.text.op === "is") return t === v;
    if (rule.text.op === "starts") return t.startsWith(v);
    return t.includes(v);
}

/** True when the rule's amount test (if any) fits this amount. */
function amountFits(rule, amount) {
    if (!rule.amount) return true;
    const a = Math.round(amount * 100) / 100;
    const lo = Number(rule.amount.value), hi = Number(rule.amount.value2 ?? rule.amount.value);
    return rule.amount.op === "between" ? a >= lo && a <= hi : a === lo;
}

/** True when one statement line ({ text, amount, direction }) matches one rule: same direction and every test it has. */
export function matches(rule, line) {
    if (rule.direction !== line.direction || (!rule.text && !rule.amount)) return false;
    return amountFits(rule, line.amount) && textFits(rule, line.text);
}

/** The first rule that matches, or null. `texts` are the wordings to look in (original and sentence). */
export function firstRule(rules, { texts, amount, direction }) {
    for (const rule of rules || [])
        if (texts.some((text) => matches(rule, { text, amount, direction }))) return rule;
    return null;
}

/** A rule as a sentence, for the Rules screen. */
export function describeRule(r, money, linked = []) {
    const what = r.direction === "in" ? "money comes in" : "money goes out";
    const tests = [];
    if (r.text)
        tests.push(`the description ${r.text.op === "is" ? "is" : r.text.op === "starts" ? "starts with" : "contains"} "${r.text.value}"`);
    if (r.amount)
        tests.push(
            r.amount.op === "between"
                ? `the amount is between ${money(Number(r.amount.value))} and ${money(Number(r.amount.value2))}`
                : `the amount is exactly ${money(Number(r.amount.value))}`,
        );
    const note = linked.includes(r.category)
        ? r.direction === "out"
            ? " (on the balance sheet: adds to the investment or pays the loan)"
            : " (on the balance sheet: takes from the investment or adds to the loan)"
        : r.kind === "transfer"
          ? ", as a transfer"
          : "";
    return { when: `When ${what} and ${tests.join(" and ")}`, then: `file it under ${r.category}${note}` };
}
