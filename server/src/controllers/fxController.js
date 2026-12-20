// Exchange rates and the family's home currency.
import { handle } from "./handle.js";
import { lookupRate, setHomeCurrency } from "../services/fxService.js";

export const rate = handle((req) => lookupRate(req.query));
export const setHome = handle((req) => setHomeCurrency(req.uid, req.params.id, req.body));
