import { handle } from "./handle.js";
import * as accounts from "../services/accountService.js";

export const create = handle((req) =>
    accounts.createAccount(req.uid, req.params.id, req.body),
);
export const update = handle((req) =>
    accounts.updateAccount(req.uid, req.params.id, req.body),
);
export const remove = handle((req) =>
    accounts.removeAccount(req.uid, req.params.id),
);
