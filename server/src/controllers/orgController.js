import { handle } from "./handle.js";
import * as orgs from "../services/orgService.js";
import { getOverview } from "../services/overviewService.js";
import { getReport, getTrend } from "../services/reportService.js";

export const tree = handle((req) => orgs.listTree(req.uid));
export const createHouse = handle((req) => orgs.createHouse(req.uid, req.body));
export const moveHouse = handle((req) =>
    orgs.moveHouse(req.uid, req.params.id, req.body),
);
export const rename = handle((req) =>
    orgs.rename(req.uid, req.params.id, req.body),
);
export const removeHouse = handle((req) =>
    orgs.removeHouse(req.uid, req.params.id),
);
export const overview = handle((req) =>
    getOverview(req.uid, req.params.id, req.query.month, req.query.scope),
);
export const trend = handle((req) =>
    getTrend(req.uid, req.params.id, req.query.month, req.query.step, req.query.scope),
);
export const report = handle((req) =>
    getReport(req.uid, req.params.id, req.query.month, req.query.scope),
);
