// Consent to send household figures and descriptions to Gemini's free plan, where Google may use them to improve its
// products and reviewers may read them. Asked once per person, before their first summary or sorting run; it can be
// taken back in Settings. Every service that sends such data calls needConsent first, whatever the screen shows.
import { db } from "../db.js";
import { fail } from "../errors.js";
import { aiReady } from "./aiService.js";

export const hasConsent = async (uid) => !!(await db.user.findUnique({ where: { id: uid }, select: { aiConsentAt: true } }))?.aiConsentAt;

export async function needConsent(uid) {
    if (!(await hasConsent(uid))) fail(403, "Agree to what is sent to Google's Gemini first. You can do that in Settings, AI and your data.");
}

export const getConsent = async (uid) => ({ ready: aiReady(), agreed: await hasConsent(uid) });

export async function setConsent(uid, { agree } = {}) {
    if (typeof agree !== "boolean") fail(400, "Say yes or no");
    await db.user.update({ where: { id: uid }, data: { aiConsentAt: agree ? new Date() : null } });
    return { ok: true };
}
