// Insights: credit card spending by month, and the AI's monthly summary.
import { handle } from "./handle.js";
import * as cardService from "../services/cardService.js";
import * as sortService from "../services/sortService.js";
import * as insightService from "../services/insightService.js";

export const cards = handle((req) => cardService.getCards(req.uid, req.params.id, req.query.month));
export const setBill = handle((req) => cardService.setBill(req.uid, req.params.id, req.body));
export const settle = handle((req) => cardService.settleShown(req.uid, req.params.id, req.body?.month));
export const get = handle((req) => insightService.getInsight(req.uid, req.params.id, req.query.month));
export const write = handle((req) => insightService.writeInsight(req.uid, req.params.id, req.body?.month));
export const sortInfo = handle((req) => sortService.sortInfo(req.uid, req.params.id, req.query.count));
export const sortAllInfo = handle((req) => sortService.sortAllInfo(req.uid, req.params.id));
export const sortAll = handle((req) => sortService.sortAll(req.uid, req.params.id));
export const sort = handle((req) => sortService.sortRows(req.uid, req.params.id, req.body?.rows, req.body?.month));
