import { Pool } from "pg";
import * as dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();

  try {
    await client.query("SET search_path TO stryk, public");

    // 1. Set onboardingVersion=1 on ALL workspaces
    const r1 = await client.query(
      "UPDATE organizations SET onboarding_version = 1 WHERE onboarding_version IS NULL",
    );
    console.log(`Set onboardingVersion=1 on ${r1.rowCount} workspaces`);

    // 2. Mark completed for workspaces with FB connected + at least 1 chat message
    const r2 = await client.query(`
      UPDATE organizations SET onboarding_completed_at = NOW()
      WHERE onboarding_completed_at IS NULL
      AND id IN (SELECT DISTINCT workspace_id FROM facebook_integrations WHERE workspace_id IS NOT NULL)
      AND id IN (SELECT DISTINCT workspace_id FROM chat_conversations WHERE workspace_id IS NOT NULL)
    `);
    console.log(`Marked ${r2.rowCount} workspaces as onboarding completed (FB + chat)`);

    // 3. Show summary
    const r3 = await client.query(
      "SELECT COUNT(*) as total, COUNT(onboarding_completed_at) as completed FROM organizations",
    );
    const { total, completed } = r3.rows[0];
    console.log(`\nSummary: ${completed}/${total} workspaces completed, ${Number(total) - Number(completed)} will see onboarding`);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(console.error);
