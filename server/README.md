# Server

Node, Express 5, Prisma 7 and Neon Postgres.

## Setup

1. `cp .env.example .env` and fill in all values. `DATABASE_URL` is Neon's pooled string (host has `-pooler`); `DIRECT_URL` is the direct one, used only for migrations.
2. `npm install`
3. `npx prisma migrate dev --name init` creates the tables.
4. `npm run db:generate` builds the Prisma client.
5. `npm start` runs the API on port 3000. `npm run dev` restarts it when files change.
6. Optional sample data: set `SEED_PASSWORD` in `.env`, then `npx tsx --env-file=.env seed.js`.

Needs Node 20.19 or newer.

## How a request flows

```
request -> routes -> middleware (login check) -> controller -> service -> Prisma -> database
```

- **routes** list every endpoint and who may call it.
- **controllers** are thin. They read the request and hand it to a service.
- **services** hold the rules: permissions, validation and queries. Each service asks `accessService` what the user may do before touching data.
- **middleware** checks the login token and turns thrown errors into JSON replies.

## Folders (`src/`)

| Path                                        | What it holds                                                                            |
| ------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `app.js`, `config.js`, `db.js`, `errors.js` | Express setup, environment values, the Prisma client, the `fail(status, message)` helper |
| `routes/index.js`                           | All endpoints in one place                                                               |
| `controllers/`                              | One file per area: auth, user, org, member, account, txn, category, link, grant, import  |
| `services/accessService.js`                 | Roles and permissions. Read this first                                                   |
| `services/reportService.js`                 | Totals, per-person contributions, six-month history                                      |
| `services/overviewService.js`               | The payload for the Overview and Settings screens                                        |
| `services/*Service.js`                      | Orgs, members, accounts, entries, categories, grants, links, auth, import (placeholder)  |
| `utils/`                                    | Date helpers, the org tree walk, display names                                           |
| `middleware/`                               | `requireAuth`, rate limiting, the error handler                                          |

## Roles

`owner` is the Super Owner, `admin` is a house owner, then `member` and `viewer`. A role applies to its org and everything below it. A **grant** gives read-only access to another house. See the root README for what each role sees.

## Changing the database

Edit `prisma/schema.prisma`, then `npx prisma migrate dev --name what_changed` and `npm run db:generate`. Commit `prisma/migrations`. In production run `npm run db:deploy`.

## Adding an endpoint

1. Put the rule and query in a service.
2. Add a controller function: `export const thing = handle(req => service.thing(req.uid, req.params.id, req.body));`
3. Register it in `routes/index.js`.

## AI summaries without a key
On Vercel the server can sign in to the Claude API with the deployment's own identity (Workload Identity Federation), so there is no API key to store, renew or leak. Access tokens last minutes and renew themselves.

In the Claude Console, open **Workload identity > Connect workload > Custom OIDC** (admin role needed):

| Field | Value |
|---|---|
| Issuer URL | `https://oidc.vercel.com/TEAM_SLUG` (key source: discovery) |
| Subject | `owner:TEAM_SLUG:project:PROJECT_NAME:environment:production` |
| Audience | `https://api.anthropic.com` |
| Scope | `workspace:developer` |

**Then raise the maximum token lifetime on the issuer to 2 hours (7200 seconds).** The default is 1 hour, and Vercel's function tokens last 2, so every sign-in would be refused.

Then set `ANTHROPIC_FEDERATION_RULE_ID` and `ANTHROPIC_ORGANIZATION_ID` on Vercel (Production); `ANTHROPIC_SERVICE_ACCOUNT_ID` is optional, and `ANTHROPIC_WORKSPACE_ID` is needed only if the rule covers several workspaces. They are IDs, not secrets. They are used instead of `ANTHROPIC_API_KEY` when both are set. Renaming the Vercel team or project changes the subject, so update the rule then. Locally, use a key. If sign-in fails, the reason is in the Console under Workload identity, history.
