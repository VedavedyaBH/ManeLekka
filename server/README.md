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

## AI (Google Gemini)
Set `GEMINI_API_KEY`. Without it the AI features are off and the chat adds simple entries by rules. On the free plan Google may use what is sent to improve its products, and reviewers may read it ([terms](https://ai.google.dev/gemini-api/terms)), so:

- The chat sends only what the person typed (without long numbers and addresses) and the category names. The server works out the answers itself.
- Summaries and sorting send figures and descriptions, so each person agrees first (`consentService.js`, checked by the server).

Models are listed in `aiService.js`, in the order they are tried when one is busy or out of free requests.
