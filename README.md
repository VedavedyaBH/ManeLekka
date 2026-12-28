# ManeLekka

*Mane lekka* is Kannada for "house accounts". ManeLekka tracks a family's income and expenses the way a company group tracks its companies: one family group, houses under it, the people in each house, and their bank accounts.

> This project is completely vibe coded.

## Features
- **Family tree:** a family group with houses and sub-houses. Each person sees only what their role allows.
- **Income and expenses** per bank account, with categories, monthly totals, a six-month trend and spending by category.
- **Chat:** type "vegetables 240 and an auto for 80 yesterday" and check the filled-in entries before saving, or ask "Where am I spending a lot this month?". Answers come from your own entries.
- **Reports:** a printable statement for the month and the quarter.
- **Insights:** an AI summary of the month with recommendations, in the app and in the monthly statement email, and credit card spending by the month it belongs to, whenever the bill was paid. Import both the bank and the card statement and nothing is counted twice.
- **Sharing:** let a house owner view another house, or share totals with another family.
- **Passwords:** change your password, reset it with an emailed code, or with a one-time code from the Super Owner.
- **Works on phones:** install it from the browser like an app.
- **Home page and invitations:** visitors see what the app does and can request an invite. App admins approve requests, which sends a personal one-time invite code.

## Roles
| Role | Sees | Can add |
|---|---|---|
| Super Owner (created on registration) | All income and expenses in every house | Income and expenses, houses, people, categories |
| House owner | Own income and all expenses of the house | Income and expenses, people in the house |
| Member | All expenses of the house | Expenses |
| Viewer | All expenses of the house | Nothing |

## Tech
- `server/`: Node, Express 5, Prisma 7, PostgreSQL ([details](server/README.md))
- `client/`: React 19 and Vite, no UI library ([details](client/README.md))

## Run it locally
You need Node 20.19 or newer and a PostgreSQL database (a free [Neon](https://neon.tech) database works).

1. **Server settings:** copy `server/.env.example` to `server/.env` and fill it in:
   - `DATABASE_URL`, and `DIRECT_URL` for migrations (with Neon: the pooled and the direct connection strings)
   - `JWT_SECRET`: any long random string
   - `INVITE_CODE`: the code people need to register
   - optional `GMAIL_USER` and `GMAIL_APP_PASSWORD`, to send "Forgot password" and invite emails
   - optional `ADMIN_EMAILS`: your email, to see and approve invite requests (Invitations tab), and to rewrite AI summaries as often as you like
   - optional `GEMINI_API_KEY`: a [Google Gemini](https://aistudio.google.com/apikey) key for the chat, the AI summaries and sorting. On the free plan Google may use and review what is sent, so the app asks each person before it sends any figures; `AI_MONTHLY_LIMIT` caps summaries and sorting runs a month (default 500)
2. **Server:**
   ```sh
   cd server
   npm install
   npx prisma migrate dev     # creates the tables
   npm run db:generate        # builds the database client
   npm run dev                # API on http://localhost:3000
   ```
3. **Client**, in a second terminal:
   ```sh
   cd client
   npm install
   npm run dev                # open http://localhost:5173
   ```
4. Register with your invite code. You become the Super Owner of your own family group.

Optional sample data: set `SEED_PASSWORD` in `server/.env`, then run `npx tsx --env-file=.env seed.js` in `server/`.

## Contributing
1. **Never commit or push to `main`.** Every change goes through a pull request.
2. Turn on the repo's git hooks once per clone. They stop accidental pushes to `main`:
   ```sh
   git config core.hooksPath .githooks
   ```
3. Start from an up-to-date `main` and create a branch named for the change:
   ```sh
   git switch main
   git pull
   git switch -c feature/short-description   # or fix/..., docs/...
   ```
4. Keep each pull request to one feature or fix. Explain what changed and how you tested it.
5. **Database changes:** edit `server/prisma/schema.prisma`, run `npx prisma migrate dev --name what_changed`, and commit the new folder in `server/prisma/migrations`. Say so in the pull request, because the production database has to be migrated before it is merged.
6. Before opening the pull request, check that the client builds (`npm run build` in `client/`) and try the change in the running app.
7. Push the branch and open a pull request into `main`. It is merged after review.

## Project layout
```
server/    API: routes -> controllers -> services -> Prisma
client/    React app: views, components, hooks
.githooks/ git hooks for contributors (blocks pushes to main)
```
