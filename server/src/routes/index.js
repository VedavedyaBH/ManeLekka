// Every endpoint in one place. Who may call each one is enforced in the matching service.
import * as fx from "../controllers/fxController.js";
import { Router } from "express";
import { authLimiter, chatLimiter, importLimiter, requireAuth } from "../middleware/auth.js";
import * as auth from "../controllers/authController.js";
import * as user from "../controllers/userController.js";
import * as org from "../controllers/orgController.js";
import * as member from "../controllers/memberController.js";
import * as account from "../controllers/accountController.js";
import * as txn from "../controllers/txnController.js";
import * as category from "../controllers/categoryController.js";
import * as order from "../controllers/orderController.js";
import * as link from "../controllers/linkController.js";
import * as grant from "../controllers/grantController.js";
import * as invite from "../controllers/inviteController.js";
import * as nw from "../controllers/netWorthController.js";
import { importMany, removeImport } from "../controllers/importController.js";
import * as ai from "../controllers/chatController.js";
import * as insights from "../controllers/insightController.js";
import * as statements from "../controllers/statementController.js";

const r = Router();

// Public: sign in and register (rate limited)
r.post("/auth/register", authLimiter, auth.register);
r.post("/auth/login", authLimiter, auth.login);
r.post("/auth/forgot", authLimiter, auth.forgot); // emails a reset code
r.post("/auth/reset", authLimiter, auth.reset); // new password with an emailed or Super Owner code
r.post("/invites", authLimiter, invite.request); // "Request an invite" on the landing page
r.get("/cron/statements", statements.cron); // Vercel cron, daily; needs Authorization: Bearer CRON_SECRET

// Everything below needs a valid login token
r.use(requireAuth);

r.patch("/me", user.renameSelf);
r.patch("/me/password", authLimiter, user.changeOwnPassword);
r.get("/me/ai-consent", ai.consent); // may summaries and sorting send data to Gemini's free plan?
r.post("/me/ai-consent", ai.agree); // {agree: true|false}
r.get("/me/statements", statements.getPref); // statements by email: monthly, quarterly, day, scope
r.patch("/me/statements", statements.setPref);
r.post("/me/statements/test", statements.test); // sends last month's and last quarter's now

// Organisation tree and houses
r.get("/tree", org.tree);
r.post("/orgs", org.createHouse); // Super Owner
r.patch("/orgs/:id/parent", org.moveHouse); // Super Owner
r.patch("/orgs/:id", org.rename); // Super Owner or house owner
r.patch("/orgs/:id/currency", fx.setHome); // the family's home currency: Super Owner, before any entries
r.get("/fx", fx.rate); // ?from=USD&to=INR&date=2026-12-01 -> {rate, date}
r.delete("/orgs/:id", org.removeHouse); // Super Owner
r.get("/orgs/:id", org.overview); // everything the Overview and Settings screens need
r.get("/orgs/:id/trend", org.trend); // ?month=YYYY-MM&step=week|month|quarter
r.get("/orgs/:id/report", org.report); // monthly and quarterly statement

// Home: the chat that adds entries and answers questions
r.post("/orgs/:id/chat", chatLimiter, ai.ask); // {message, earlier, today, month, scope} -> {kind, entries, answers}

// Insights: credit card spending by month, and the AI's monthly summary
r.get("/orgs/:id/cards", insights.cards); // ?month=
r.patch("/txns/:id/bill", insights.setBill); // {month} the spending it pays, {counts} expense or transfer
r.post("/orgs/:id/cards/settle", insights.settle); // {month} correct bills recorded before the app sorted them out
r.get("/orgs/:id/sort", insights.sortInfo); // is AI sorting available
r.get("/orgs/:id/sort/all", insights.sortAllInfo); // how many expenses under Other they may change, in every month
r.post("/orgs/:id/sort/all", importLimiter, insights.sortAll); // categories for all of them that this person may change; saves nothing
r.post("/orgs/:id/sort", importLimiter, insights.sort); // {rows} suggest categories for a statement's entries
r.get("/orgs/:id/insights", insights.get); // ?month=
r.post("/orgs/:id/insights", insights.write); // {month} the first one, or a rewrite (one each; app admins any number)

// People
r.post("/orgs/:id/members", member.add);
r.delete("/orgs/:id/members/:userId", member.remove);
r.post("/orgs/:id/members/:userId/reset-code", member.resetCode); // Super Owner

// Shared views of other houses (read only)
r.post("/orgs/:id/grants", grant.give); // Super Owner
r.delete("/orgs/:id/grants/:userId", grant.revoke); // Super Owner

// Categories
r.post("/orgs/:id/categories", category.add); // Super Owner
r.delete("/orgs/:id/categories", category.remove); // Super Owner

// Associates: totals shared between separate families
r.post("/orgs/:id/links", link.share);
r.delete("/orgs/:id/links/:viewerOrgId", link.stop);
r.get("/shared", link.sharedWithMe);

// Shop orders (Amazon): only the person who imported them sees them
r.get("/orgs/:id/orders", order.list);
r.post("/orgs/:id/orders/check", order.check); // which have a payment in the app; saves nothing
r.post("/orgs/:id/orders", importLimiter, order.save);
r.patch("/order-items", order.setItems); // {changes: [{id, category}]}
r.delete("/orders/imports/:id", order.undo);
r.patch("/orders/:id/payment", order.setPayment); // {txnId} confirm a near match, null takes it off

// Accounts and entries
r.post("/orgs/:id/accounts", account.create);
r.patch("/accounts/:id", account.update);
r.delete("/accounts/:id", account.remove);
r.post("/txns", txn.create);
r.post("/txns/import", importLimiter, importMany); // entries approved from a statement
r.delete("/imports/:id", removeImport); // undo one statement import
r.patch("/txns", txn.recategorise); // {changes: [{id, category}]} several entries at once
r.patch("/txns/:id", txn.edit); // category and description
r.delete("/txns/:id", txn.remove);

// Balance sheet (net worth): starting balances, investments and borrowings
r.get("/orgs/:id/balance-sheet", nw.get); // owners
r.patch("/accounts/:id/opening", nw.opening); // account holder
r.post("/orgs/:id/holdings", nw.addHolding); // house owners
r.patch("/holdings/:id", nw.updateHolding);
r.delete("/holdings/:id", nw.removeHolding);

// Import rules (family: Super Owner; one account: its house owner); the list comes with the overview
r.post("/orgs/:id/rules", nw.addRule);
r.patch("/rules/:id", nw.updateRule);
r.delete("/rules/:id", nw.removeRule);

// App admins (ADMIN_EMAILS): invite requests
r.get("/admin/invites", invite.list);
r.post("/admin/invites/:id/approve", invite.approve);
r.post("/admin/invites/:id/reject", invite.reject);


export default r;
