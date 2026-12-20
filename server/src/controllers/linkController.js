import { handle } from "./handle.js";
import * as links from "../services/linkService.js";

export const share = handle((req) =>
    links.shareTotals(req.uid, req.params.id, req.body),
);
export const stop = handle((req) =>
    links.stopSharing(req.uid, req.params.id, req.params.viewerOrgId),
);
export const sharedWithMe = handle((req) =>
    links.sharedWithMe(req.uid, req.query.month),
);
