import { handle } from "./handle.js";
import { importEntries, removeImport as dropImport } from "../services/importService.js";

export const removeImport = handle((req) => dropImport(req.uid, req.params.id));
export const importMany = handle((req) => importEntries(req.uid, req.body));
