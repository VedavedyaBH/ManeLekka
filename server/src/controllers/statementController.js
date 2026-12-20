// Statements by email: the person's own settings, a test send, and the daily job Vercel's cron calls.
import { handle } from "./handle.js";
import * as mail from "../services/statementMailService.js";

export const getPref = handle((req) => mail.getMailPref(req.uid));
export const setPref = handle((req) => mail.setMailPref(req.uid, req.body));
export const test = handle((req) => mail.sendTest(req.uid));
export const cron = handle((req) => {
    mail.checkCron(req.headers.authorization);
    return mail.sendDue();
});
