import { handle } from "./handle.js";
import * as grants from "../services/grantService.js";

export const give = handle((req) =>
    grants.giveAccess(req.uid, req.params.id, req.body),
);
export const revoke = handle((req) =>
    grants.revokeAccess(req.uid, req.params.id, req.params.userId),
);
