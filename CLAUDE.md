# CLAUDE.md: project map for Claude

> **Guardrail: never commit or push to `main`.** Every change (feature, fix, docs) goes on a new branch (`feature/...`, `fix/...`, `docs/...`) and into a pull request with `gh pr create`; the user reviews and merges it, never Claude. A push to `main` deploys straight to the live site. `.githooks/pre-push` blocks pushes to main (enabled here with `git config core.hooksPath .githooks`); never bypass it with `--no-verify`. If a PR adds a Prisma migration, say in the PR that prod must be migrated before merging. (User's rule, 2026-12-20.)

Read this first. It sums up the whole codebase (about 2,600 lines of source, checked 2026-12-20) so you don't have to reopen every file.
User-facing docs: `README.md` (roles table, house links), `server/README.md` (setup, request flow, how to add an endpoint), `client/README.md`.
**Update this file when you change the structure, the rules or the API.**

## What it is

**ManeLekka** (Kannada for "house accounts"; formerly "Household books"): household finances run like a company group. A **group** (the family) holds **houses**, which can hold sub-houses. Each house has members, bank **accounts** and income or expense **entries** (`Txn`). Amounts are in INR (`en-IN` formatting). It is a git repo, pushed to a public GitHub repo named ManeLekka. The README says it is completely vibe coded.

- `server/`: Node 20.19+, Express 5, Prisma 7 (`prisma-client` generator, output in `server/generated/prisma`, gitignored), `@prisma/adapter-pg`, Neon Postgres, JWT plus bcryptjs, ESM, run with `tsx`.
- Branding: the name "ManeLekka" appears in `client/index.html` (title), `Header.jsx` (brand plus the family group's name) and `AuthPage.jsx`. The icon is `client/public/favicon.svg` (a teal house with ₹), also used as the logo.
- `client/`: React 19 and Vite 6, plain JSX, no UI, router or chart library. Vite proxies `/api` to `:3000`. `npm run build` writes `client/dist`, which Express also serves.

## Deployment (Vercel, one project for both halves)
- `vercel.json`: `framework: null`, installs `server/` and `client/` with `npm ci`, then runs `node scripts/vercel-build.mjs`.
- `scripts/vercel-build.mjs` writes `.vercel/output` (Build Output API v3). Its steps: vite build → `static/`; `prisma generate`; esbuild bundles `server/vercel.js` (with the Prisma client, whose query compiler is base64 wasm, so nothing extra to copy) into `functions/api.func/index.mjs` (ESM with a `require` shim, `pg-native` external, nodejs22.x); routes send `^/api/(.*)` to `/api?__path=$1`, then the filesystem, then `index.html`.
- `server/vercel.js`: the function handler. It restores `req.url` from `__path`, so it works whether or not Vercel passes the original URL, then calls the Express app.
- Server changes made for Vercel: `app.set("trust proxy", 1)` when `VERCEL` is set; `prisma.config.ts` wraps `process.loadEnvFile()` in try, since there is no `.env` on Vercel; esbuild is a server devDependency.
- Env on Vercel: `DATABASE_URL`, `JWT_SECRET`, `INVITE_CODE`. Migrations are **not** run on deploy; run `npm run db:deploy` locally.
- Tested locally: the build succeeds, and the bundled function served by a node http server answers `/api/tree` → 401, a wrong invite code → 403, and Prisma loads. Deployed on 2026-12-20 as Vercel project `manelekka` → https://manelekka.vercel.app (checked live: page, icon, auth errors and a DB lookup all work).
- To deploy: `vercel deploy --prod` from the repo root. Use the CLI at `$(npm prefix -g)/vercel` (v69); an old v33 in `AppData/Roaming/npm` comes first on PATH and is rejected by Vercel's API. The GitHub repo is connected (2026-12-20): **every push to `main` (that is, every merged PR) deploys to production**; PR branches get preview deployments. The root README deliberately says nothing about Vercel (the user's wish); deployment notes live only here.
- Production env vars (`GMAIL_USER` and `GMAIL_APP_PASSWORD` set 2026-12-20, enabling forgot-password emails): `INVITE_CODE` (copied from server/.env), `JWT_SECRET` (its own random value, unlike local) and `DATABASE_URL` (the prod database's pooled string, switched on 2026-12-20 and checked live).
- Databases (Neon, both in aws-ap-southeast-1): **dev** = project `ved_postgres` (used by `server/.env`). **Prod** = project `manelekka-prod` (id `bold-star-99064837`, PG 18), created 2026-12-20; all 5 migrations applied (password_reset added the same day). **Run `migrate deploy` on prod before pushing a schema change**, since a push to main deploys immediately. Prod's `DATABASE_URL` on Vercel must be its pooled string (`neonctl connection-string --project-id bold-star-99064837 --pooled`). For prod migrations: `DIRECT_URL=<prod direct string> npx prisma migrate deploy` in server/. Explicitly set env vars beat `.env` because `process.loadEnvFile` doesn't override them.
- The function runs in `sin1` (Singapore), set in `.vc-config.json` by the build script, to sit next to Neon.

## Commands

| Where  | Command                                                                                                       |
| ------ | ------------------------------------------------------------------------------------------------------------- |
| server | `npm run dev` (tsx watch), `npm start`, `npm run db:migrate`, `npm run db:generate`, `npm run db:deploy`      |
| server | seed: `npx tsx --env-file=.env seed.js` (needs `SEED_PASSWORD`; users bsk1/bsk2/ragoad1/ragoad2 @example.com) |
| client | `npm run dev`, `npm run build`                                                                                |

Env vars (`server/.env`, never read or print it; see `.env.example`): `DATABASE_URL` (pooled), `DIRECT_URL` (migrations), `JWT_SECRET`, `INVITE_CODE`, `PORT` (optional), `GMAIL_USER`/`GMAIL_APP_PASSWORD` (optional), `ADMIN_EMAILS` (optional, comma-separated app admins), `APP_URL` (optional, link in emails; never taken from requests). `config.js` throws if the first three are missing. There are no tests and no linter.

## Data model (`server/prisma/schema.prisma`)

- `User` (email unique, `pass` bcrypt hash, `name` optional). The display name is `label(user)`, which falls back to the part of the email before the @.
- `Org` (`type`: group | house, `parentId` builds the tree).
- `Membership` (userId+orgId PK, `role`: owner | admin | member | viewer).
- `Account` (`orgId`, `ownerId` null means a joint account, `sharing`: private | summary | shared).
- `Txn` (`accountId`, `date` as a Date, `amount` Decimal(14,2), `direction` in | out, `kind` normal | transfer | interhouse, `counterOrgId`, `category` string, `note` optional description up to 200 chars).
- `Category` (custom categories, stored on the **root group**, PK orgId+direction+name). Defaults are hard-coded in `categoryService.DEFAULTS`.
- `Grant` (userId+orgId, `level` expenses | both): read-only view of another house for a house owner.
- `User.passwordChangedAt`: tokens with `iat` before it are rejected by `requireAuth` (one DB lookup per request).
- `ResetCode` (userId+purpose PK; purpose `email` | `owner`; `codeHash` = HMAC-SHA256 keyed with JWT_SECRET; `expiresAt`, `attempts`, `createdAt`): one live code per user per purpose.
- `OrgLink` (orgId to viewerOrgId, with shareRevenue, shareCosts and shareNet flags): "associate" totals shared with another family.
- `InviteRequest` (email unique, name, message, `status` pending | approved | rejected | used, `codeHash` HMAC, `expiresAt`, createdAt, decidedAt): "Request an invite" from the landing page.
- `ImportBatch` (accountId cascade, userId, `source` e.g. "HDFC Bank account statement", createdAt); `Txn.importId` (SetNull) links entries to the import that added them.
- `Account.opening` (Decimal, default 0): balance before the first entry, for the balance sheet.
- `Holding` (orgId, `type` asset | liability, name, `opening`, `category` optional, createdAt): an investment or a borrowing on the balance sheet, moved by entries in its linked category.
- `Rule` (orgId = **root group**, `field` text | amount, `op` contains | starts | is | between, value, value2, `direction`, category, `kind` normal | transfer): import rules.
- Migrations: init, categories, username, grants, password_reset, invite_requests, txn_note, import_batches, networth_rules. `db/schema.sql` is an **old raw-SQL draft that nothing uses**; Prisma is the source of truth.

## Server architecture

`index.js` → `src/app.js` (json, `/api` routes, static `client/dist`, errorHandler) → `routes/index.js` → `controllers/*` (one-liners using `handle(fn)` from `controllers/handle.js`, which returns `res.json(await fn(req))`) → `services/*` → `db` (`src/db.js`).

- Errors: `fail(status, msg)` in `errors.js` throws. `errorHandler` sends `{error}`. An error with no status is logged and becomes 400 "Check the details and try again". This covers Prisma errors such as bad enums or foreign keys.
- Auth: `requireAuth` reads `Authorization: Bearer <jwt>`, checks `passwordChangedAt`, and sets `req.uid`. Tokens expire after 7 days. Register, login, forgot, reset and `/me/password` are rate-limited (20 per 15 min per IP, per server instance; replies are JSON). Registering needs `INVITE_CODE` and a password of 10+ characters, and creates the group "My family" with the new user as `owner`.

### Permissions (`services/accessService.js`, the core of the app)

- `access(uid)` loads the user's memberships and grants, then only the **family trees containing them** (`treeService.familyOrgs`, never other families' orgs). It builds a `roles` Map from orgId to a list of roles; a role on an org applies to everything `below` it. A grant adds `viewer`, plus `viewall` when the level is `both`.
- Constants: `SUPER=['owner']`, `ADMIN=['owner','admin']`, `WRITE=['owner','admin','member']`.
- `need(uid, orgId, allowed = WRITE + viewer)` throws 403, otherwise returns `{orgs, roles}`. `hasRole`, `seesAll` (owner or viewall).
- Role names: owner = Super Owner, admin = House owner.
- Tree helpers (`utils/tree.js`, pure): `below(orgs,id)` (self plus descendants), `rootOf`, `withAncestors`. They work in memory on the orgs from `access`.
- Loading (`services/treeService.js`): `familyOrgs(ids)` walks up to the root groups, then down level by level (a few small queries). `subtreeIds(id)` is an org plus everything below it. **Never call `db.org.findMany()` without a filter.**

### Visibility rules (`services/reportService.js`)

- `visibleTo(uid)`: an account counts if it is not private, or if it is the user's own.
- `totals(ids, uid, [from,to], all)` takes the org ids to cover (usually `below(orgs, id)` from `need`, or `subtreeIds`). It leaves out `transfer`, and leaves out `interhouse` entries whose counterOrg is inside the view (they cancel out). If `!all`, only expenses plus the user's own income count. It returns `{revenue, costs, net, where}`, and callers reuse `where`. `history(ids, ...)` takes ids the same way.
- Account sharing: **private** is seen only by its holder. **summary** counts in totals, but its entries are not listed. **shared** has its entries listed, and the Super Owner can add or delete entries on it.
- `contributions`, `history` (6 months, via `utils/dates.lastMonths`), `getTrend` (via `utils/dates.buckets`: 8 Monday weeks, 6 months or 6 calendar quarters ending at the end of the month or today, whichever is first), `spendByCategory`, `getReport` (month plus calendar quarter, using `period(month, 3)`).

### Services, briefly

- `orgService`: listTree (reachable orgs, plus ancestors as `{id,parentId,type,name,locked:true}` so a house owner sees the family name above their houses; hides the user's own registration group while it is empty and they belong to another family), createHouse, moveHouse and removeHouse (SUPER; removeHouse is a cascading transaction that runs children before parents and nulls `counterOrgId` elsewhere), rename (ADMIN).
- `memberService`: add (ADMIN; naming an `admin` needs SUPER; the user must already be registered), remove (the owner cannot be removed; only SUPER removes an admin; someone who is no longer an admin anywhere loses all their grants).
- `accountService`: `usableAccount(uid,id)` is the shared check (WRITE on the org; the account must be your own, joint, or not private for the owner). It is also used by txnService, and returns the account plus `mine`, `orgs` and `roles`. create takes `owner` = 'me' | 'joint' | userId (a userId needs SUPER). Only the holder changes sharing; a joint account cannot be private.
- `txnService`: editEntry (date, accountId, category and/or note; same permission as remove, via usableAccount; a new account must pass usableAccount too, income needs ADMIN on it, an interhouse entry cannot move into its counter house; category re-checked against the (new) family), create (optional `note`, whitespace collapsed, max 200; income needs owner or admin; amount must be above 0; it checks the date and `kind`; for `interhouse`, `counterOrgId` must be another org in the **same family that the user has a role on**, and is stored as null for other kinds; the category must exist for the root group), remove.
- `categoryService`: `categoriesFor(groupId)` returns `{out, in, custom}`. add and remove need SUPER of the root group.
- `grantService`: give (SUPER, houses only, the target must be an admin somewhere in the same group; upsert), revoke.
- `linkService`: shareTotals (ADMIN; `viewerOrgId` must be an existing UUID and not the org itself), stopSharing (ADMIN, **one viewerOrgId at a time**; 404 if there is no such link), `sharedBy(orgId)` (lists links for Settings). `sharedWithMe` passes revenue and net on only to an owner on the viewing side.
- `overviewService.getOverview`: **one payload** for the Overview and Settings screens. It returns flags (`owner`, `superOwner`, `role`, `canAdd`, `canIncome`, `canManage`, `canAddCategory`), totals, people, history, spend, categories, accounts (with usable, canShare, canDelete), entries (max 200, shared accounts or your own only; transfers are not listed; each has id, accountId, `imported` ({id,source,at,count} or null), date, account, holder, house, category, note, direction, kind, otherHouse, amount, canDelete), team, grants, candidates, members ([id, name] pairs) and `links` (associates this org shares with, for owners and admins only: viewerOrgId, name, revenue, costs, net).
- `netWorthService` (the **Balance sheet**; UI uses corporate terms, code says net worth): `netWorthFor(orgs, ids, uid, roles)` = cash (account openings + all-time revenue − costs via `totals`, minus transfers into holding categories) + assets − liabilities; each holding's value = opening ± entries (normal or transfer) in its category within its org's subtree ∩ the view. Asset: out adds, in subtracts; liability: out repays, in borrows. `getNetWorth` needs `seesAll` (403 otherwise); add/update/remove holdings need ADMIN on the holding's org. Defaults gained the categories Investments, Loan payment (out) and Investment sold, Loan received (in). `accountService.setOpening` (holder or joint).
- `ruleService`: `rulesFor(rootId)` (oldest first = the order tried), `addRule`/`removeRule` (SUPER of the root; category must exist for the direction; up to 200). The overview returns `rules` and, for owners, `balance` {total, cash, assets, liabilities}.
- `passwordService`: `changePassword` (current password needed), `requestEmailCode` (503 without Gmail; same reply for unknown emails; one email a minute; 502 if Gmail fails), `resetPassword` (accepts an email or owner code; normalises case, spaces and dashes; a wrong guess adds a try to all the user's codes, max 5), `createOwnerCode` (Super Owner of the family root only; not for self or an owner; **refused if the target has grants or memberships outside this family, except their own still-empty registration group**). Each success sets `passwordChangedAt`, deletes the codes and returns a new token. New passwords must be 10 to 72 characters (bcrypt's limit).
- `src/mailer.js`: nodemailer with `service: "gmail"`, `GMAIL_USER` + `GMAIL_APP_PASSWORD` (spaces stripped); `mailReady()`, `sendResetEmail`, `sendInviteRequestNotice` (to GMAIL_USER, plain text only), `sendInviteCode`.
- `utils/codes.js`: shared one-time code helpers (`newCode` XXXX-XXXX, `newDigits`, `hmac` keyed with JWT_SECRET, `sameHash`, `cleanCode`), used by passwordService and inviteService.
- `inviteService`: `requestInvite` (public, rate-limited; name letters only, email checked, hidden `website` honeypot, same reply whatever happens, max 200 pending; emails GMAIL_USER), app-admin only (`isAppAdmin` = email in ADMIN_EMAILS, not a family role): `listInvites`, `approveInvite` (new personal code, valid 14 days, emailed if Gmail works, returned once to the admin), `rejectInvite` (they can ask again). `checkInviteCode(email, code)` is used by register: the shared INVITE_CODE, or that email's approved unexpired code, which is then marked `used`.
- `importService.importEntries` (`POST /txns/import`, own rate limit 30 per 15 min, JSON body limit raised to 512kb in app.js): saves up to 500 approved statement rows to one account with the same checks as `createEntry` (usableAccount, income needs ADMIN, category must exist, kind normal | transfer only, note max 200). Skips rows matching an existing entry on that account by date + amount + direction (each existing entry cancels one row). Creates one `ImportBatch` (with `source`) and tags the new entries with its id; returns `{ok, added, skipped, importId}` (importId null when nothing was added). `removeImport(uid,id)` (`DELETE /imports/:id`, usableAccount on the batch account) deletes the batch and its entries, returns `{ok, removed}`. The statement itself never reaches the server.
- `server/parser.js`: an unused placeholder.

### API (all under `/api`; everything except auth needs the token)

```
POST /auth/register {email,password,code,name}   POST /auth/login {email,password}  -> {token}
POST /auth/forgot {email} -> {ok,message}         POST /auth/reset {email,code,password} -> {token}
PATCH /me {name}             PATCH /me/password {current,password} -> {token}
POST /orgs/:id/members/:userId/reset-code -> {code: 'XXXX-XXXX', expiresAt}
GET /tree                    POST /orgs {parentId,name}      PATCH /orgs/:id/parent {parentId}
PATCH /orgs/:id {name}       DELETE /orgs/:id                GET /orgs/:id?month=YYYY-MM (overview)
GET /orgs/:id/report?month=
POST /orgs/:id/members {email,role}            DELETE /orgs/:id/members/:userId
POST /orgs/:id/grants {userId,level}           DELETE /orgs/:id/grants/:userId
POST|DELETE /orgs/:id/categories {name,direction}
POST /orgs/:id/links {viewerOrgId,revenue,costs,net}   DELETE /orgs/:id/links/:viewerOrgId   GET /shared?month=
POST /orgs/:id/accounts {name,sharing,owner}   PATCH /accounts/:id {name,sharing}   DELETE /accounts/:id
POST /txns {accountId,direction,amount,date,kind,counterOrgId,category}   PATCH /txns/:id {date,accountId,category,note}   DELETE /txns/:id
POST /invites {name,email,message,website} -> {ok,message}   (public, rate-limited)
GET /admin/invites   POST /admin/invites/:id/approve -> {code,expiresAt,emailed}   POST /admin/invites/:id/reject
POST /txns/import {accountId, source, rows:[{date,amount,direction,kind,category,note}]} -> {ok,added,skipped,importId}
DELETE /imports/:id -> {ok,removed}
GET /orgs/:id/balance-sheet   PATCH /accounts/:id/opening {opening}   POST /orgs/:id/holdings {type,name,opening,category}
PATCH|DELETE /holdings/:id    POST /orgs/:id/rules {field,op,value,value2,direction,category,kind}   DELETE /rules/:id      GET /orgs/:id/trend?month=&step=week|month|quarter -> [{key,label,tip,costs,revenue}]
```

Successful changes return `{ok:true}`.

## Client architecture (`client/src`)

- `api.js`: `api(path, body, method)` is the only fetch call. The token lives in `localStorage.token`. A non-OK reply throws `Error(data.error)`; a 401 outside `/auth` signs out and reloads.
- `hooks/useWorkspace.js` (`ws`): orgs, sel, data (overview), report, shared, month, view (`Overview` | `Report` | `Settings`), error, `send(...)` (calls the API, reloads everything, returns the API reply) and `confirmDo(msg, fn)`. It reloads when sel, month or view change.
- `App.jsx`: signed out shows `views/Landing.jsx` (or AuthPage after "Sign in", or with `#signin`); signed in shows Header plus Tree nav plus the current view. Overview is keyed by `sel`. Header tabs come from `VIEWS` (Overview, Balance sheet (owners only), Report, Rules, Settings), plus `Invitations` when overview `appAdmin` is true (`views/Invitations.jsx`).
- `views/Guide.jsx` ("Getting started", view `Guide`, not a tab): opened from the ☰ menu and from the Overview `GuideHint` card (shown until opened or dismissed, `localStorage.guideSeen`). Static walkthrough: setup, accounts and sharing levels, adding members (they register first, then Settings > People > Add a person; roles table), entries, reports, sharing totals by org ID (with a Copy button for the selected org), house-owner access, passwords, installing. **Keep it in step with the UI labels when they change.**
- `views/Landing.jsx`: light-themed page (`.lp-*` styles, separate from the dark app): hero, topic pills, two feature blocks with clips, a centred `IMPORT` card (`.lp-import`, statement import and editing entries; kept outside the deck, which is built for two cards), two text cards, numbers band, invite request form. Clips in `client/public/media/<name>-desktop.mp4|jpg` and `<name>-phone.mp4|jpg` (quick-add, overview, roles), shown as a browser window with a phone overlapping; videos play only while on screen. On phones (max 820px) the two `.lp-more` text cards start stacked like a deck (`useDeck` in Landing.jsx: class `deck` pulls the second, light teal card up over the first by `--lift`, measured with a ResizeObserver; it spreads once scrolled into view and restacks above; off with reduced motion). Card text and point lists are centred, points with faint dividers. `useReveal` fades sections in on scroll and smooth-scrolls in-page links (off with prefers-reduced-motion). The clips were recorded from the real app with demo data through headless Chrome screencast and ffmpeg (H.264, 30 fps); to re-record, rebuild the same way.
- `components/Form.jsx`: generic form. `fields` = `[name, label, options?, type?, defaultValue?]`; `type: "password"` renders `PasswordField` (eye button to show/hide, inline SVG; autocomplete new-password when the label says "new" or "10+"); optional `toggle` label hides the inputs behind a button (with Cancel; closes on success); optional `onCancel` adds Cancel without a toggle; the submit and Cancel buttons sit together in `.form-actions`. Placeholders are 0.85em. **All Settings forms use `toggle`** (the user wants no input boxes visible until they choose to change something); options are `[value, label]` pairs. An error thrown by onSubmit shows inline, and the form resets on success.
- `views/Overview.jsx`: Quick add **chat** (bubbles; the bot reply holds an editable `DraftCard` with amount, category, account, date, description; Save / Make it income / Not now; a new message closes open cards; replies are inserted after their card), stat tiles (colour dot by the label, no tinted strips; each has a small line under the figure, Revenue's being `change(history, "revenue")`, so the figures line up) and "Where it went", full-width Add income / Add expense buttons (soft tints) right under Quick add, a `BalanceCard` (owners: book value, cash, investments, borrowings, button to the Balance sheet), a full-width "Cash flow" trend card (`TrendCard`: Weekly / Monthly / Quarterly `.segmented` switch, choice kept in `localStorage.trendStep`; months come from the overview `history`, the others from `/trend`; `Trend` accepts `{month}` or `{key,label,tip}` points), the entries table (25 per page with `Pager`; the server sends up to 1000 for the month; rows open `EntryDetails` in `components/Modal.jsx`, which has Edit (date, account, category and description; entries carry `accountId`) and Delete when `canDelete`), contributions.
- `views/BalanceSheet.jsx`: book value head, Cash and bank (per-account starting balance with Set), Investments and Borrowings cards (add, edit by **current value**, which is stored as opening = value ∓ paid, delete). Loaded into `ws.sheet` by useWorkspace only on that view and only for owners.
- `views/Rules.jsx` + `statement/rules.js` (pure: `matches`, `firstRule`, `describeRule`): rules match the bank's wording or the sentence, case-insensitive; ImportStatement applies the first match before `guessCategory` and shows a `Rule` badge.
- `components/Modal.jsx`: portal into body; Esc, outside click and the close button close it; focus returns; a bottom sheet under 600px.
- Month picker (in `App.jsx`) shows only on Overview and Report. `views/ReportView.jsx` (printable month and quarter), `views/Settings.jsx` (shows cards by flag) and `views/settings/sections.jsx` (Profile, Rename, Categories, Accounts, People, Houses, Associates (lists `data.links`, each with its own Stop button), SharedViews, DeleteHouse).
- `components/Charts.jsx`: `Trend` is an SVG **line chart** (x = months, y = rupees with a nice-rounded top and ₹ compact en-IN labels, ResizeObserver sizing, hover/tap crosshair tooltip); `Legend` (`.key` with named swatches; never reuse the `.dots` class, which belongs to RowMenu); `Spend` bars all in the expense colour. Series colours are CSS vars `--in` #2ea58c / `--out` #dd7a3c on dark (validated with the dataviz validator), and #1f8f74 / #c4621f on the light report `.paper`, `Header` (menu has "Install app"), `Tree` (`locked` orgs are labels with an SVG lock; orgs whose parent isn't listed show at the top; each level's line is a `.tree-line` span ending in a dot, with a hover tip naming the parent house), `AccountRow` (read-only row; Edit in its menu), `RowMenu` (the ⋯ menu for row actions: people, accounts, shares, grants).
- `useWorkspace` opens the user's own group, else the first non-locked org; `others` excludes locked orgs.
- Installable web app: `public/manifest.webmanifest`, `public/sw.js` (navigation network-first with offline fallback to the cached `/`; hashed `/assets/*` cache-first; never `/api`), icons `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png` (rendered from the SVGs with headless Chrome), `src/pwa.js` (registers the SW in production, keeps `beforeinstallprompt`; iOS gets "Share, then Add to Home Screen" help). Overview order: Quick add first, then tiles.
- Statement import (`components/ImportStatement.jsx`, opened by the dashed "Import a statement" button under Add income / Add expense): pick a PDF, read **in the browser** by `statement/pdf.js` (pdfjs-dist 6, lazy-loaded with its worker so the main bundle stays small; `isEvalSupported:false`; asks for the PDF password, which is never sent; closes with `task.destroy()`, since pdf.js 6 documents have no destroy). `statement/parse.js` is pure (testable in Node): groups text into lines, finds the column header (needs a date, a description word and a money column), rejoins wrapped cells column by column (`entryLines`), reads Indian day-first dates, amounts with paise and Cr/Dr marks, and sets direction from the balance change, then the money column, then the mark (unmarked card rows count as sure purchases when the statement marks its credits). Strips card, account and reference numbers from descriptions, then `statement/narration.js` rewrites the narration as a sentence ("RDA Vostro FIR: IMPS from Wise Payme", "UPI payment to BMTC", "EMI instalment (interest)") from its `TYPES` table (one row per transaction type: `match` regex plus `say()`; `card: true` rows only on card statements; first match wins; **add rows there for new bank formats**) and an `ACRONYMS` set; unmatched rows keep the cleaned wording. The review shows the sentence in an editable box with the bank's wording (`original`) under it. Headers may be stacked over 3 lines (ICICI); text lines over 40 chars are never a header; descriptions printed just above their date line are attached to it; Withdrawal/Deposit/Balance columns mean a passbook; a heading never takes in a line with amounts; the bank falls back to the IFSC code on page 1 (`IFSC_BANKS`); wrapped lines join within the statement's own line pitch + 3pt (min 16); when most long cells share one length (HDFC cuts at ~40 chars mid-word) a full-width line joins the next without a space; the holder ("MR. NAME" near the top) is found and IMPS/NEFT/UPI to or from that name is suggested as a transfer; suggests card bill payments as transfers; takes the bank from the top of page 1. After saving: Undo this import. Imported entries show an `Imported` badge; their details window has "Delete whole import". Review table: tick, category (`quickAdd.guessCategory`), type (Expense / Income / Transfer), Check badge on guesses, income locked for non-owners, stacked blocks under 600px. Tested against made-up PDFs in HDFC, SBI, ICICI (savings and card) and Karnataka Bank layouts; real statements may need new rules.
- `format.js`: money, rupees, share, same, day, monthShort, change.
- `quickAdd.js`: exports `guessCategory` (used by the import) and the rule-based `parseEntry(text, ctx)` for the Overview Quick add chat (also returns `note`: the sentence minus amount, date, account words and filler; articles dropped only at the start) (amount incl. ₹/rs/2k; income words; category by own name, then a `HINTS` word list; account named in text, else `localStorage.lastAccount`, else first; dates today/yesterday/N days ago/"5 dec"/"5/12" in Indian day-month order). It only fills a confirm card; saving uses `POST /txns`. No AI (the user chose this on 2026-12-20; Claude API with a usage cap was the alternative, and a Claude Pro plan can't pay for API use).
- `AuthPage.jsx`: light style like the landing page (`.lp-auth-*`), one screen at a time: `signin`, `register`, `forgot` (email a code), `reset` (email or owner code plus new password), with links between them. `App` passes `start` (Landing's "Create your account" opens `register`; `#signin` / `#register` in the URL open those). Settings has `PasswordSection`; `PeopleSection` shows "Reset password" when `team[].canReset` (Super Owner).
- `client/src/charts.jsx` is a **stale, unused duplicate** of `components/Charts.jsx` plus `format.js`. Nothing imports it.
- `styles.css`: one file, teal dark theme, print rules for the report.
- Rule: **the client only shows or hides things based on server flags. All permission logic lives in the server.**

## Conventions

- Comments at the top of each file explain its purpose; JSDoc one-liners sit on exported functions. The style is plain-English, user-facing error messages.
- New endpoint: put the logic in a service (start with `need(...)`), add a one-line `handle` controller, then register it in `routes/index.js`.
- Schema change: edit `schema.prisma`, run `npx prisma migrate dev --name x`, then `npm run db:generate`.
- Not built yet (from the README): splits, budgets, market prices for investments, 2FA, editing the amount of entries, row-level security, tests.

## Possible issues noticed

Fixed on 2026-12-20: loading every org on each request, stop-sharing removing every link, and an unchecked `counterOrgId`.
- Since that fix, `access()` makes about 2 queries per tree level, one after another, instead of one query for everything. If latency matters on Neon, a single recursive-CTE `$queryRaw` could replace `familyOrgs`.
- `removeMember`'s `stillOwner` check removes **all** grants once the user is not an admin anywhere. That is intended, but it is broad.
