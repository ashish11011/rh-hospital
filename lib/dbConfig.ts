import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./../db/index";
import { DATABASE_URL } from "@/env";
import { databaseLogger } from "@/lib/logging/resource";

// Supabase's transaction pooler does not preserve named prepared statements.
const client = postgres(DATABASE_URL, { prepare: false });
const db = drizzle(client, { schema, logger: databaseLogger });
export { db };
