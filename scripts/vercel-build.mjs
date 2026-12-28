// Builds the whole app for Vercel using the Build Output API (https://vercel.com/docs/build-output-api):
//   .vercel/output/static/              the React client (client/dist)
//   .vercel/output/functions/api.func/  the Express API, bundled into one file with the Prisma client
//   .vercel/output/config.json          routing: /api/* goes to the function, everything else to the client
// Run by Vercel (see vercel.json). Locally: `node scripts/vercel-build.mjs` after installing both folders.
import { execSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = root + ".vercel/output";
const run = (cmd, cwd) => execSync(cmd, { cwd: root + cwd, stdio: "inherit" });

rmSync(out, { recursive: true, force: true });

// 1. Client
run("npm run build", "client");
cpSync(root + "client/dist", out + "/static", { recursive: true });

// 2. API: generate the Prisma client, then bundle everything into one ES module.
run("npx prisma generate", "server");
const esbuild = createRequire(root + "server/package.json")("esbuild");
const fn = out + "/functions/api.func";
mkdirSync(fn, { recursive: true });
await esbuild.build({
    entryPoints: [root + "server/vercel.js"],
    outfile: fn + "/index.mjs",
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    external: ["pg-native"], // optional native driver that pg only loads on request
    // Express and other CommonJS packages call require(); give the ES module a real one.
    banner: {
        js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
    },
    logLevel: "info",
});
writeFileSync(
    fn + "/.vc-config.json",
    JSON.stringify({
        runtime: "nodejs22.x",
        handler: "index.mjs",
        launcherType: "Nodejs",
        maxDuration: 300, // the daily job may write several AI summaries
        regions: ["sin1"], // Singapore, next to the Neon database (aws-ap-southeast-1)
    }),
);

// 3. Routing
writeFileSync(
    out + "/config.json",
    JSON.stringify(
        {
            version: 3,
            routes: [
                { src: "^/api/(.*)$", dest: "/api?__path=$1" },
                { handle: "filesystem" },
                { src: "/.*", dest: "/index.html" }, // the client has no router, but keep deep links working
            ],
            // the statement emails: daily at 06:00 India time; the job sends only what is due (statementMailService)
            crons: [{ path: "/api/cron/statements", schedule: "30 0 * * *" }],
        },
        null,
        2,
    ),
);
console.log("Vercel output written to .vercel/output");
