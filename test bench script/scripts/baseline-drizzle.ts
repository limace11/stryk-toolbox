/**
 * Baseline script for Drizzle migrations.
 *
 * Use this ONCE when migrating from Prisma (or any other ORM) to Drizzle.
 * It marks the initial migration as already applied in drizzle-kit's tracking
 * table — so `drizzle-kit migrate` won't try to CREATE tables that already exist.
 *
 * IMPORTANT: drizzle-kit stores its tracking table in the "drizzle" schema,
 * NOT in the application schema (stryk). This script handles that.
 *
 * Usage: tsx scripts/baseline-drizzle.ts
 */
import { config } from "dotenv";
import { Pool } from "pg";
import { readFileSync } from "fs";
import { createHash } from "crypto";
import { join } from "path";

config({ path: ".env.local" });

async function main() {
  const rawUrl = process.env.DATABASE_URL;
  if (!rawUrl) {
    console.error("DATABASE_URL is not set");
    process.exit(1);
  }

  // Connect WITHOUT search_path override — we need to write to "drizzle" schema
  const pool = new Pool({ connectionString: rawUrl });

  try {
    // 1. Read the journal to find all migrations
    const journalPath = join(process.cwd(), "drizzle", "meta", "_journal.json");
    const journal = JSON.parse(readFileSync(journalPath, "utf-8"));
    const entries: { tag: string; when: number }[] = journal.entries;

    if (entries.length === 0) {
      console.log("No migrations found in journal");
      return;
    }

    // 2. Ensure "drizzle" schema exists (drizzle-kit creates it automatically)
    await pool.query(`CREATE SCHEMA IF NOT EXISTS "drizzle";`);

    // 3. Create the tracking table in "drizzle" schema if it doesn't exist
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
        id SERIAL PRIMARY KEY,
        hash text NOT NULL,
        created_at bigint
      );
    `);
    console.log("[Baseline] drizzle.__drizzle_migrations table ready");

    // 4. Check what's already applied
    const { rows: applied } = await pool.query(`SELECT hash FROM "drizzle"."__drizzle_migrations"`);
    const appliedHashes = new Set(applied.map((r: { hash: string }) => r.hash));

    // 5. For each journal entry, compute hash and mark as applied
    for (const entry of entries) {
      const sqlPath = join(process.cwd(), "drizzle", `${entry.tag}.sql`);
      const sqlContent = readFileSync(sqlPath, "utf-8");
      const hash = createHash("sha256").update(sqlContent).digest("hex");

      if (appliedHashes.has(hash)) {
        console.log(`[Baseline] ${entry.tag} — already applied, skipping`);
        continue;
      }

      await pool.query(
        `INSERT INTO "drizzle"."__drizzle_migrations" (hash, created_at) VALUES ($1, $2)`,
        [hash, entry.when],
      );
      console.log(`[Baseline] ${entry.tag} — marked as applied (NOT executed)`);
    }

    // 6. Clean up the erroneous table in application schema (if it exists)
    const { rows: wrongTable } = await pool.query(`
      SELECT 1 FROM pg_tables
      WHERE schemaname = 'stryk' AND tablename = '__drizzle_migrations'
    `);
    if (wrongTable.length > 0) {
      await pool.query(`DROP TABLE "stryk"."__drizzle_migrations";`);
      console.log("[Baseline] Cleaned up erroneous stryk.__drizzle_migrations");
    }

    console.log("\nBaseline complete! Future migrations will apply incrementally.");
    console.log("You can now safely run: pnpm db:migrate");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Baseline failed:", err);
  process.exit(1);
});
