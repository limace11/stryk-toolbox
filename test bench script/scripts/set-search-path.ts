/**
 * One-time script: Set default search_path for the Neon database role.
 * This makes all connections automatically use the stryk schema.
 * Usage: npx tsx scripts/set-search-path.ts
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import pg from "pg";
const { Client } = pg;

async function main() {
  const dbUrl = new URL(process.env.DATABASE_URL!);
  const schema = dbUrl.searchParams.get("schema") || "stryk";
  const user = dbUrl.username;

  // Use non-pooler direct connection for ALTER ROLE
  dbUrl.searchParams.delete("schema");
  const connStr = dbUrl.toString();

  console.log(`Connecting as ${user}...`);
  console.log(`Setting default search_path to: ${schema}, public`);

  const client = new Client({ connectionString: connStr });
  await client.connect();

  // Check current setting
  const before = await client.query(`SHOW search_path`);
  console.log(`Before: search_path = ${before.rows[0].search_path}`);

  // Set default search_path for this role
  await client.query(`ALTER ROLE ${user} SET search_path TO ${schema}, public`);

  // Verify
  await client.end();

  // Reconnect to verify the change takes effect
  const client2 = new Client({ connectionString: connStr });
  await client2.connect();
  const after = await client2.query(`SHOW search_path`);
  console.log(`After:  search_path = ${after.rows[0].search_path}`);
  await client2.end();

  console.log("\nDone! All new connections will use search_path = stryk, public");
}

main().catch((err) => {
  console.error("Failed:", err);
  process.exit(1);
});
