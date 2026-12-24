// Gmail bank alerts: connecting, checking for new alerts, and the alerts waiting for review.
import { handle } from "./handle.js";
import * as gmail from "../services/gmailService.js";

export const status = handle((req) => gmail.gmailStatus(req.uid));
export const connect = handle((req) => gmail.connectUrl(req.uid));
export const disconnect = handle((req) => gmail.disconnect(req.uid));
export const setSenders = handle((req) => gmail.setSenders(req.uid, req.body));
export const sync = handle((req) => gmail.syncGmail(req.uid, req.body?.force === true));
export const pending = handle((req) => gmail.pendingAlerts(req.uid));
export const addPending = handle((req) => gmail.addPending(req.uid, req.params.id, req.body));
export const dismiss = handle((req) => gmail.dismissPending(req.uid, req.params.id));

/** Google sends the person back here after they allow (or refuse) access; it answers with a redirect, not JSON. */
export async function callback(req, res, next) {
    try {
        res.redirect(await gmail.finishConnect(req.query));
    } catch (e) {
        next(e);
    }
}
