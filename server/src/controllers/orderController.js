import { handle } from "./handle.js";
import * as orders from "../services/orderService.js";

export const list = handle((req) => orders.listOrders(req.uid, req.params.id));
export const check = handle((req) => orders.checkOrders(req.uid, req.params.id, req.body));
export const save = handle((req) => orders.saveOrders(req.uid, req.params.id, req.body));
export const setItems = handle((req) => orders.setItemCategories(req.uid, req.body?.changes));
export const setPayment = handle((req) => orders.setPayment(req.uid, req.params.id, req.body));
export const undo = handle((req) => orders.removeOrders(req.uid, req.params.id));
