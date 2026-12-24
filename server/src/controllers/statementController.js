// Statements by email: the person's own settings, a test send, and the daily job Vercel's cron calls.
import { handle } from "./handle.js";
import * as mail from "../services/statementMailService.js";
import { syncAll } from "../services/gmailService.js";

export const getPref = handle((req) => mail.getMailPref(req.uid));
export const setPref = handle((req) => mail.setMailPref(req.uid, req.body));
export const test = handle((req) => mail.sendTest(req.uid));
export const cron = handle(async (req) => {
    mail.checkCron(req.headers.authorization);
    const gmail = await syncAll().catch(() => null); // bank alerts first, so the statements include them
    return { ...(await mail.sendDue()), gmail };
});
