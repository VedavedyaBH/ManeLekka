import { handle } from "./handle.js";
import { parseStatement } from "../services/importService.js";

export const importStatement = handle(() => parseStatement());
