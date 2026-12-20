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

/** The last n months as 'YYYY-MM' keys, ending at the given month, oldest first. */
export function lastMonths(month, n = 6) {
    const [end] = period(month);
    return Array.from({ length: n }, (_, i) => {
        const d = new Date(end);
        d.setUTCMonth(d.getUTCMonth() - (n - 1 - i));
        return d.toISOString().slice(0, 7);
    });
}
