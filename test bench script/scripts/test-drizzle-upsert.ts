import "dotenv/config";
import { config } from "dotenv";
config({ path: ".env.local" });

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { sql } from "drizzle-orm";
import { campaigns } from "../src/lib/db/schema";

const schemaName = process.env.DATABASE_URL?.match(/[?&]schema=([a-zA-Z_]\w*)/)?.[1];

console.log("Schema from URL:", schemaName);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  ...(schemaName ? { options: `-c search_path="${schemaName}"` } : {}),
});

const db = drizzle(pool, { logger: true });

async function main() {
  try {
    // Test 1: Simple SELECT
    console.log("\n--- Test 1: SELECT from campaigns ---");
    const rows = await db
      .select({ id: campaigns.id, name: campaigns.name })
      .from(campaigns)
      .limit(2);
    console.log("SELECT OK:", rows.length, "rows");

    // Test 2: check search_path
    console.log("\n--- Test 2: Check search_path ---");
    const spResult = await pool.query("SHOW search_path");
    console.log("search_path:", spResult.rows[0]);

    // Test 3: INSERT ON CONFLICT (the one that fails)
    console.log("\n--- Test 3: INSERT ON CONFLICT into campaigns ---");
    await db
      .insert(campaigns)
      .values({
        facebookCampaignId: "TEST_CAMPAIGN_999",
        name: "Test Campaign",
        status: "PAUSED",
        objective: null,
        buyingType: null,
        dailyBudget: null,
        lifetimeBudget: null,
        specialAdCategories: [],
        adAccountId: "cmli0wcjj0007b0lb604wesld",
      })
      .onConflictDoUpdate({
        target: [campaigns.facebookCampaignId, campaigns.adAccountId],
        set: {
          name: sql`excluded.name`,
          status: sql`excluded.status`,
          updatedAt: new Date(),
        },
      });
    console.log("INSERT ON CONFLICT OK!");

    // Cleanup test row
    console.log("\n--- Cleanup ---");
    await pool.query(`DELETE FROM campaigns WHERE facebook_campaign_id = 'TEST_CAMPAIGN_999'`);
    console.log("Cleanup OK");
  } catch (error) {
    console.error("\n!!! ERROR !!!");
    console.error(error);
  } finally {
    await pool.end();
  }
}

main();
