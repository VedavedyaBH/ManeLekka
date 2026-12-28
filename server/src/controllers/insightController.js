// Insights: credit card spending by month, and the AI's monthly summary.
import { handle } from "./handle.js";
import * as cardService from "../services/cardService.js";
import * as insightService from "../services/insightService.js";

export const cards = handle((req) => cardService.getCards(req.uid, req.params.id, req.query.month));
export const setBill = handle((req) => cardService.setBill(req.uid, req.params.id, req.body));
export const get = handle((req) => insightService.getInsight(req.uid, req.params.id, req.query.month));
export const write = handle((req) => insightService.writeInsight(req.uid, req.params.id, req.body?.month));
