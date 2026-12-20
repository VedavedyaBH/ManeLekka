import { handle } from "./handle.js";
import * as auth from "../services/authService.js";

export const register = handle((req) => auth.register(req.body));
export const login = handle((req) => auth.login(req.body));
