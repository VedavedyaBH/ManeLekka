import { handle } from "./handle.js";
import * as nw from "../services/netWorthService.js";
import * as rules from "../services/ruleService.js";
import { setOpening } from "../services/accountService.js";

export const get = handle((req) => nw.getNetWorth(req.uid, req.params.id, req.query.scope));
export const addHolding = handle((req) => nw.addHolding(req.uid, req.params.id, req.body));
export const updateHolding = handle((req) => nw.updateHolding(req.uid, req.params.id, req.body));
export const removeHolding = handle((req) => nw.removeHolding(req.uid, req.params.id));
export const opening = handle((req) => setOpening(req.uid, req.params.id, req.body));
export const addRule = handle((req) => rules.addRule(req.uid, req.params.id, req.body));
export const updateRule = handle((req) => rules.updateRule(req.uid, req.params.id, req.body));
export const removeRule = handle((req) => rules.removeRule(req.uid, req.params.id));
