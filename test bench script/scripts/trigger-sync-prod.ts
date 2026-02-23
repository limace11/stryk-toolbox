/**
 * One-time script: Create a sync job in the production DB.
 * Then use Trigger.dev MCP to trigger the task in prod.
 * Usage: npx tsx scripts/trigger-sync-prod.ts
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import pg from "pg";
import { createId } from "@paralleldrive/cuid2";

const { Pool } = pg;

// Parse search_path from DATABASE_URL
const dbUrl = new URL(process.env.DATABASE_URL!);
const schema = dbUrl.searchParams.get("schema") || "stryk";
dbUrl.searchParams.delete("schema");

const pool = new Pool({
  connectionString: dbUrl.toString(),
  options: `-c search_path=${schema}`,
});

async function main() {
  const adAccountId = "your-ad-account-id-here";
  const syncJobId = createId();

  console.log("Creating sync job:", syncJobId);
  console.log("Ad account:", adAccountId);

  await pool.query(
    `INSERT INTO sync_jobs (id, ad_account_id, type, status, created_at, updated_at)
     VALUES ($1, $2, 'FULL', 'PENDING', NOW(), NOW())`,
    [syncJobId, adAccountId],
  );

  console.log("\nSync job created successfully!");
  console.log("\nNow trigger via MCP with these params:");
  console.log(
    JSON.stringify(
      {
        userId: "your-user-id-here",
        adAccountId,
        syncJobId,
        isFirstSync: true,
      },
      null,
      2,
    ),
  );

  await pool.end();
}

main().catch((err) => {
  console.error("Failed:", err);
  process.exit(1);
});
