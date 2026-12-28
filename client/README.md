# Client

React and Vite. No UI or chart library.

## Run
1. `npm install`
2. `npm run dev`, then open the address shown (usually http://localhost:5173). The server must be running; Vite forwards `/api` to port 3000.
3. `npm run build` creates `dist/`, which the server serves in production.

Register with the invite code and a password of 10+ characters. To add a second person, they register first, then you add their email under Settings, People.

## Structure (`src/`)
| Path | What it holds |
|---|---|
| `main.jsx`, `App.jsx` | Entry point, and the shell that picks sign-in or the signed-in screens |
| `api.js` | The only code that calls the server, plus token helpers |
| `format.js` | Money, date and percentage helpers |
| `hooks/useWorkspace.js` | Shared state: org tree, selected org, month, view, loaded data, and `send` / `confirmDo` |
| `views/` | `AuthPage`, `Overview`, `ReportView`, `Settings` (its cards are in `views/settings/sections.jsx`) |
| `components/` | `Form`, `Tree`, `AccountRow`, `Header`, `Charts` |
| `styles.css` | All styling: neutral dark and light themes with one blue, square tiles, print rules for the report |

## How it works
The server decides what each user may see and do, and sends flags such as `canAdd`, `canManage` and `superOwner`. The screens only show or hide things from those flags, so changing a rule means changing the server.

After any change, `send(...)` calls the API and reloads the current screen's data.
