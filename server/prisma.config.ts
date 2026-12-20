import { defineConfig } from 'prisma/config';
// Locally the values come from .env; on Vercel there is no .env file, they come from the project settings.
try { process.loadEnvFile(); } catch {}
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DIRECT_URL || process.env.DATABASE_URL },
});
