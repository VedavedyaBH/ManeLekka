import { handle } from "./handle.js";
import * as users from "../services/userService.js";
import { changePassword } from "../services/passwordService.js";

export const renameSelf = handle((req) => users.renameSelf(req.uid, req.body));
export const changeOwnPassword = handle((req) => changePassword(req.uid, req.body));
