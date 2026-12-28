import { handle } from "./handle.js";
import * as txns from "../services/txnService.js";

export const create = handle((req) => txns.createEntry(req.uid, req.body));
export const edit = handle((req) => txns.editEntry(req.uid, req.params.id, req.body));
export const recategorise = handle((req) => txns.recategorise(req.uid, req.body?.changes));
export const remove = handle((req) => txns.removeEntry(req.uid, req.params.id));
