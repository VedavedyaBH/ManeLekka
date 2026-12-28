// The chat on Home, and consent to what the other AI features send.
import { handle } from "./handle.js";
import { chat } from "../services/chatService.js";
import { getConsent, setConsent } from "../services/consentService.js";

export const ask = handle((req) => chat(req.uid, req.params.id, req.body));
export const consent = handle((req) => getConsent(req.uid));
export const agree = handle((req) => setConsent(req.uid, req.body));
