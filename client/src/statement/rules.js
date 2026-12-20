// Import rules, applied to statement lines in the browser (pure, so it can be tested in Node).
// A rule is { field: "text" | "amount", op, value, value2, direction, category, kind } (see ruleService on the server).
// Text rules look at both the bank's own wording and the sentence made from it, ignoring case and extra spaces.

const norm = (s) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();

/** True when one statement line ({ text, amount, direction }) matches one rule. */
export function matches(rule, line) {
    if (rule.direction !== line.direction) return false;
    if (rule.field === "amount") {
        const a = Math.round(line.amount * 100) / 100;
        const lo = Number(rule.value), hi = Number(rule.value2 ?? rule.value);
        return rule.op === "between" ? a >= lo && a <= hi : a === lo;
    }
    const text = norm(line.text), v = norm(rule.value);
    if (!v) return false;
    if (rule.op === "is") return text === v;
    if (rule.op === "starts") return text.startsWith(v);
    return text.includes(v);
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
    const when =
        r.field === "amount"
            ? r.op === "between"
                ? `the amount is between ${money(Number(r.value))} and ${money(Number(r.value2))}`
                : `the amount is exactly ${money(Number(r.value))}`
            : `the description ${r.op === "is" ? "is" : r.op === "starts" ? "starts with" : "contains"} "${r.value}"`;
    const note = linked.includes(r.category)
        ? r.direction === "out"
            ? " (on the balance sheet: adds to the investment or pays the loan)"
            : " (on the balance sheet: takes from the investment or adds to the loan)"
        : r.kind === "transfer"
          ? ", as a transfer"
          : "";
    return { when: `When ${what} and ${when}`, then: `file it under ${r.category}${note}` };
}
