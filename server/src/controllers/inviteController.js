import { handle } from "./handle.js";
import * as invites from "../services/inviteService.js";

export const request = handle((req) => invites.requestInvite(req.body));
export const list = handle((req) => invites.listInvites(req.uid));
export const approve = handle((req) => invites.approveInvite(req.uid, req.params.id));
export const reject = handle((req) => invites.rejectInvite(req.uid, req.params.id));
