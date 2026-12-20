import { handle } from "./handle.js";
import { importEntries } from "../services/importService.js";

export const importMany = handle((req) => importEntries(req.uid, req.body));
