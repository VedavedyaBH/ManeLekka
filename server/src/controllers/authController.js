import { handle } from "./handle.js";
import * as auth from "../services/authService.js";
import * as passwords from "../services/passwordService.js";

export const register = handle((req) => auth.register(req.body));
export const login = handle((req) => auth.login(req.body));
export const forgot = handle((req) => passwords.requestEmailCode(req.body));
export const reset = handle((req) => passwords.resetPassword(req.body));
