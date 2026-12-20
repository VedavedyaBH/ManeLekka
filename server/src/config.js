// Reads and checks the environment once, so the rest of the code imports plain values.
// The .env file is loaded by `tsx --env-file=.env` (see the start script in package.json).
const { DATABASE_URL, JWT_SECRET, INVITE_CODE, PORT } = process.env;

if (!DATABASE_URL || !JWT_SECRET || !INVITE_CODE) {
    throw new Error(
        "Set DATABASE_URL, JWT_SECRET and INVITE_CODE in server/.env",
    );
}

export const config = {
    databaseUrl: DATABASE_URL, // pooled Neon connection used by the app
    jwtSecret: JWT_SECRET, // signs login tokens
    inviteCode: INVITE_CODE, // needed to register
    port: PORT || 3000,
};
