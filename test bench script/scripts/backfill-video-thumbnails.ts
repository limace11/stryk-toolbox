/**
 * Backfill video thumbnails to R2.
 *
 * For existing video assets that have a Facebook thumbnailUrl but no r2ThumbnailUrl,
 * download the thumbnail and upload it to R2.
 *
 * Usage:
 *   pnpm tsx scripts/backfill-video-thumbnails.ts
 *   pnpm tsx scripts/backfill-video-thumbnails.ts --dry-run
 */

import { config } from "dotenv";
config({ path: ".env.local" });

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { eq, and, isNull, isNotNull, sql } from "drizzle-orm";
import * as schema from "../src/lib/db/schema";
import { uploadFile, isR2Configured } from "../src/lib/storage";

const dryRun = process.argv.includes("--dry-run");

async function main() {
  // Parse search_path from DATABASE_URL
  const dbUrl = process.env.DATABASE_URL!;
  const schemaParam = new URL(dbUrl).searchParams.get("schema") || "stryk";

  const pool = new Pool({
    connectionString: dbUrl,
    options: `-c search_path=${schemaParam}`,
  });

  const db = drizzle(pool, { schema });

  if (!isR2Configured()) {
    console.error("R2 is not configured. Set R2_* env vars.");
    process.exit(1);
  }

  // Find video assets with thumbnailUrl but no r2ThumbnailUrl
  const assets = await db
    .select({
      id: schema.creativeAssets.id,
      thumbnailUrl: schema.creativeAssets.thumbnailUrl,
    })
    .from(schema.creativeAssets)
    .where(
      and(
        eq(schema.creativeAssets.assetType, "VIDEO"),
        isNotNull(schema.creativeAssets.thumbnailUrl),
        isNull(schema.creativeAssets.r2ThumbnailUrl),
      ),
    );

  console.log(`Found ${assets.length} video assets without R2 thumbnails`);

  if (dryRun) {
    console.log("Dry run — no changes made.");
    await pool.end();
    return;
  }

  let success = 0;
  let failed = 0;

  for (const asset of assets) {
    try {
      const response = await fetch(asset.thumbnailUrl!);
      if (!response.ok) {
        console.warn(`  [SKIP] ${asset.id} — thumbnail download failed: ${response.status}`);
        failed++;
        continue;
      }

      const buffer = Buffer.from(await response.arrayBuffer());
      const contentType = response.headers.get("content-type") ?? "image/jpeg";
      const ext = contentType.includes("png") ? "png" : "jpg";

      const { pathname, url } = await uploadFile(
        `thumbnails/${asset.id}.${ext}`,
        buffer,
        contentType,
      );

      await db
        .update(schema.creativeAssets)
        .set({
          r2ThumbnailKey: pathname,
          r2ThumbnailUrl: url,
          updatedAt: new Date(),
        })
        .where(eq(schema.creativeAssets.id, asset.id));

      success++;
      console.log(`  [OK] ${asset.id} → ${url}`);
    } catch (e) {
      console.warn(`  [FAIL] ${asset.id}:`, e instanceof Error ? e.message : e);
      failed++;
    }
  }

  console.log(`\nDone: ${success} uploaded, ${failed} failed`);
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
