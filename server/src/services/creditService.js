// How much of the month's AI allowance is used. Shared by the summaries and the sorting. Gemini's free plan costs nothing,
// so this only keeps one busy month from using up the free requests the chat needs too.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { config } from "../config.js";

export const thisMonth = () => new Date().toISOString().slice(0, 7);

/** For app admins: summaries and sorting runs this month, the whole app's, against the limit. */
export const aiUse = async () => ({
    runs: (await db.aiUse.findUnique({ where: { month: thisMonth() } }))?.runs ?? 0,
    limit: config.aiMonthlyLimit,
});

/** Counts one use of the AI against the app's monthly limit, or refuses. */
export async function spendOne() {
    const month = thisMonth();
    await db.aiUse.createMany({ data: [{ month }], skipDuplicates: true });
    const { count } = await db.aiUse.updateMany({
        where: { month, runs: { lt: config.aiMonthlyLimit } },
        data: { runs: { increment: 1 } },
    });
    if (!count) fail(429, "The app has used all the AI it can this month. Try again next month.");
}
