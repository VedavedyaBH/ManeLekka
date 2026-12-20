# ManeLekka

*Mane lekka* is Kannada for "house accounts". ManeLekka runs household finances like a company group: a family group, houses, members and accounts.

> This project is completely vibe coded.

- `server/`: Node, Express, Prisma 7 and Neon Postgres ([setup](server/README.md))
- `client/`: React and Vite ([setup](client/README.md))

Requires Node 20.19 or newer. Set up the server first, then the client.

## Project layout
```
server/    API: routes -> controllers -> services -> Prisma (see server/README.md)
client/    React app: views, components, hooks (see client/README.md)
scripts/   vercel-build.mjs: builds both for Vercel
```

## Deploy on Vercel
The client and the API deploy together as **one Vercel project**. The client is served as static files and the Express API runs as one serverless function at `/api`. `vercel.json` installs both folders, and `scripts/vercel-build.mjs` writes `.vercel/output` using Vercel's Build Output API.

1. Import the GitHub repo in Vercel. Keep the root directory as the repo root and the framework preset as **Other**; `vercel.json` sets the rest.
2. Under Settings → Environment Variables, add `DATABASE_URL` (Neon's pooled string), `JWT_SECRET` and `INVITE_CODE`.
3. Create the tables once from your machine: in `server/`, run `npm run db:deploy` (it uses `DIRECT_URL` from `server/.env`). Run it again after every new migration.
4. Deploy. For lower latency, set the function region (Settings → Functions) to match your Neon region.

To try the Vercel build locally: `node scripts/vercel-build.mjs`.

## House links
- Sister: add a house under the family group.
- Subsidiary: add or move a house under another house.
- Associate: the other family registers separately; paste their organisation ID under "Share totals".

## Not built yet
Statement parsing, splits, budgets, balance sheet, 2FA, editing entries, row-level security, tests.

## Roles
| Role | Added by | Sees | Can add |
|---|---|---|---|
| Super Owner (group owner) | Created on registration | All income and expenses in every house | Income and expenses, also on members' shared accounts |
| House owner | Super Owner | Own income and all expenses of the house | Income and expenses |
| Member | Super Owner or house owner | All expenses of the house | Expenses only |
| Viewer | Super Owner or house owner | All expenses of the house | Nothing |

Only the Super Owner adds, moves or deletes houses, and can delete accounts, entries and categories anywhere. A house owner adds and removes members of their house.

The Super Owner can also let a house owner view another house, read only: expenses only, or expenses and income. Set it under Settings of the house to be viewed.
