import { fail } from "../errors.js";

/** Turns '2026-12' into a [start, end) pair of dates. months = 3 gives the calendar quarter containing it. */
export function period(month, months = 1) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) fail(400, "Pick a month");
    const from = new Date(month + "-01");
    if (months === 3) from.setUTCMonth(Math.floor(from.getUTCMonth() / 3) * 3);
    const to = new Date(from);
    to.setUTCMonth(to.getUTCMonth() + months);
    return [from, to];
}

const DAY = 86400000;
const short = (d, opts) => d.toLocaleDateString("en-IN", { ...opts, timeZone: "UTC" });

/**
 * Buckets for the trend chart, oldest first, ending with the one that holds the end of `month` (or today, if
 * that comes first). step: "week" (8 weeks, Monday to Sunday), "month" (6 months) or "quarter" (6 quarters).
 * Each is { key, label, tip, range: [from, to) }.
 */
export function buckets(month, step = "month") {
    const [, monthEnd] = period(month);
    const today = new Date(new Date().toISOString().slice(0, 10));
    const last = new Date(Math.min(monthEnd - DAY, today));
    if (step === "week") {
        const monday = new Date(last - ((last.getUTCDay() + 6) % 7) * DAY);
        return Array.from({ length: 8 }, (_, i) => {
            const from = new Date(+monday - (7 - i) * 7 * DAY);
            const to = new Date(+from + 7 * DAY);
            return {
                key: from.toISOString().slice(0, 10),
                label: short(from, { day: "numeric", month: "short" }),
                tip: `Week of ${short(from, { day: "numeric", month: "short", year: "numeric" })}`,
                range: [from, to],
            };
        });
    }
    if (step === "quarter") {
        const q = new Date(Date.UTC(last.getUTCFullYear(), Math.floor(last.getUTCMonth() / 3) * 3, 1));
        return Array.from({ length: 6 }, (_, i) => {
            const from = new Date(q);
            from.setUTCMonth(from.getUTCMonth() - (5 - i) * 3);
            const to = new Date(from);
            to.setUTCMonth(to.getUTCMonth() + 3);
            const name = `Q${from.getUTCMonth() / 3 + 1}`;
            return {
                key: from.toISOString().slice(0, 7),
                label: `${name} ${String(from.getUTCFullYear()).slice(2)}`,
                tip: `${short(from, { month: "short" })} to ${short(new Date(to - DAY), { month: "short", year: "numeric" })}`,
                range: [from, to],
            };
        });
    }
    if (step !== "month") fail(400, "Choose week, month or quarter");
    return lastMonths(month).map((m) => ({
        key: m,
        label: short(new Date(m + "-01"), { month: "short" }),
        tip: short(new Date(m + "-01"), { month: "long", year: "numeric" }),
        range: period(m),
    }));
}

/** The last n months as 'YYYY-MM' keys, ending at the given month, oldest first. */
export function lastMonths(month, n = 6) {
    const [end] = period(month);
    return Array.from({ length: n }, (_, i) => {
        const d = new Date(end);
        d.setUTCMonth(d.getUTCMonth() - (n - 1 - i));
        return d.toISOString().slice(0, 7);
    });
}
