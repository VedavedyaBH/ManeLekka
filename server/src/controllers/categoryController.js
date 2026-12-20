import { handle } from "./handle.js";
import * as categories from "../services/categoryService.js";

export const add = handle((req) =>
    categories.addCategory(req.uid, req.params.id, req.body),
);
export const remove = handle((req) =>
    categories.removeCategory(req.uid, req.params.id, req.body),
);
