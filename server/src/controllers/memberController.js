import { handle } from "./handle.js";
import * as members from "../services/memberService.js";
import { createOwnerCode } from "../services/passwordService.js";

export const add = handle((req) =>
    members.addMember(req.uid, req.params.id, req.body),
);
export const remove = handle((req) =>
    members.removeMember(req.uid, req.params.id, req.params.userId),
);
export const resetCode = handle((req) =>
    createOwnerCode(req.uid, req.params.id, req.params.userId),
);
