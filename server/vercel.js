// Entry point on Vercel: the whole Express API runs as one serverless function at /api.
// scripts/vercel-build.mjs bundles this file (with the Prisma client) into .vercel/output.
import app from "./src/app.js";

export default function handler(req, res) {
    // Vercel's routing sends every /api/... request here. If it passes the original path along as
    // ?__path=..., put it back so Express sees the normal URL (e.g. /api/orgs/123?month=2026-12).
    const url = new URL(req.url, "http://localhost");
    const path = url.searchParams.get("__path");
    if (path !== null) {
        url.searchParams.delete("__path");
        req.url = `/api/${path}${url.search}`;
    }
    return app(req, res);
}
