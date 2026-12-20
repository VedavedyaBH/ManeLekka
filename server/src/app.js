// Builds the Express app: JSON parsing, the API routes, the built client and error handling.
import express from "express";
import { fileURLToPath } from "node:url";
import routes from "./routes/index.js";
import { errorHandler } from "./middleware/errorHandler.js";

const app = express();
// On Vercel requests arrive through its proxy; trust it so rate limiting sees the real client IP.
if (process.env.VERCEL) app.set("trust proxy", 1);
app.use(express.json({ limit: "512kb" })); // room for a statement import of up to 500 entries
app.use("/api", routes);

// After `npm run build` in client/, the API also serves the website.
app.use(
    express.static(
        fileURLToPath(new URL("../../client/dist", import.meta.url)),
    ),
);

app.use(errorHandler);
export default app;
