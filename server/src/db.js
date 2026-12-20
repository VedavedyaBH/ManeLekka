// One shared Prisma client for the whole app.
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.ts";
import { config } from "./config.js";

export const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: config.databaseUrl }),
});
