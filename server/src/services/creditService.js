// What the AI has cost and how much of the month's allowance is left. Shared by the summaries and the import's sorting.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { config } from "../config.js";
import { FIRST_ESTIMATE } from "./aiService.js";
import { rateOn } from "./fxService.js";

export const thisMonth = () => new Date().toISOString().slice(0, 7);

/**
 * What the AI has cost, for app admins, in US dollars (as Claude bills it): what the next summary will probably cost
 * (the average so far), this calendar month's and the all-time total for the whole app, emails and other people's
 * use included. `rate` turns dollars into the family's currency, or is null when no rate is to be had.
 */
export async function creditUse(currency) {
    const [rows, rate] = await Promise.all([db.aiUse.findMany(), rateOn("USD", currency, new Date()).catch(() => null)]);
    const add = (list) => {
        const sum = (key) => list.reduce((s, r) => s + Number(r[key]), 0);
        return { cost: sum("cost") + sum("sortCost"), count: sum("billed"), sorts: sum("sorts") };
    };
    const billed = rows.reduce((s, r) => s + r.billed, 0);
    return {
        estimate: billed ? rows.reduce((s, r) => s + Number(r.cost), 0) / billed : FIRST_ESTIMATE,
        month: add(rows.filter((r) => r.month === thisMonth())),
        total: add(rows),
        currency,
        rate,
    };
}

/** Counts one use of the AI against the app's monthly limit, or refuses. Returns the month it was counted in. */
export async function spendOne() {
    const month = thisMonth();
    await db.aiUse.createMany({ data: [{ month }], skipDuplicates: true });
    const { count } = await db.aiUse.updateMany({
        where: { month, runs: { lt: config.aiMonthlyLimit } },
        data: { runs: { increment: 1 } },
    });
    if (!count) fail(429, "The app has used all the AI it can this month. Try again next month.");
    return month;
}
