import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "../config/env.js";
import * as schema from "./schema.js";

const sqlClient = postgres(env.SUPABASE_DB_URL, {
  max: 5,
  ssl: env.DB_SSL ? "require" : false,
  prepare: false
});

export const db = drizzle(sqlClient, { schema });

export async function checkDatabase(): Promise<boolean> {
  await sqlClient`select 1`;
  return true;
}

export async function closeDatabase(): Promise<void> {
  await sqlClient.end({ timeout: 5 });
}
