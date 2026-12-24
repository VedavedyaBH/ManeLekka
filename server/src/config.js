// Reads and checks the environment once, so the rest of the code imports plain values.
// The .env file is loaded by `tsx --env-file=.env` (see the start script in package.json).
const {
    DATABASE_URL,
    JWT_SECRET,
    INVITE_CODE,
    PORT,
    GMAIL_USER,
    GMAIL_APP_PASSWORD,
    ADMIN_EMAILS,
    APP_URL,
    CRON_SECRET,
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI,
    GMAIL_TOKEN_KEY,
} = process.env;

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
    // Optional: Gmail address and app password for "Forgot password" emails. Without them, that feature is off.
    gmailUser: GMAIL_USER,
    gmailAppPassword: GMAIL_APP_PASSWORD?.replace(/\s+/g, ""), // Google shows it in groups of four
    // App admins (comma-separated emails) see invite requests and approve them. Not the same as a family's Super Owner.
    adminEmails: (ADMIN_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean),
    // The site's address for links in emails, e.g. https://manelekka.vercel.app. Fixed here, never taken
    // from a request, so nobody can make the app email a link to another site.
    appUrl: APP_URL?.replace(/\/+$/, ""),
    // Vercel's cron sends it as "Authorization: Bearer <CRON_SECRET>"; without it the daily statement emails are off.
    cronSecret: CRON_SECRET,
    // Optional: a Google OAuth client (Gmail API, read-only) so people can connect Gmail for bank alerts.
    // The redirect defaults to APP_URL + /api/gmail/callback; set GOOGLE_REDIRECT_URI for local testing.
    googleClientId: GOOGLE_CLIENT_ID,
    googleClientSecret: GOOGLE_CLIENT_SECRET,
    googleRedirectUri: GOOGLE_REDIRECT_URI,
    // Encrypts the stored Gmail access (a long random string, kept apart from JWT_SECRET). Gmail alerts are off without it.
    gmailTokenKey: GMAIL_TOKEN_KEY,
};
