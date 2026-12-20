import { handle } from "./handle.js";
import * as users from "../services/userService.js";

export const renameSelf = handle((req) => users.renameSelf(req.uid, req.body));
