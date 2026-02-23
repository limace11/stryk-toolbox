/**
 * One-time migration: Create creative_assets rows from existing adCreatives data.
 *
 * For each adCreative that has media (imageUrl, videoId, etc.),
 * creates the corresponding creative_assets row if it doesn't already exist.
 * Also backfills dcoType/pageId/assetCount from object_story_spec/asset_feed_spec.
 *
 * Usage: pnpm tsx scripts/migrate-creative-assets.ts
 */

import { config } from "dotenv";
config({ path: ".env.local" });
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { eq, sql } from "drizzle-orm";
import { adCreatives, creativeAssets, creativeAnalyses } from "../src/lib/db/schema";
import { extractCreativeData } from "../src/lib/facebook/sync/extract-assets";
import type { FacebookAdCreativeResponse } from "../src/lib/facebook/types";

const schemaName = process.env.DATABASE_URL?.match(/[?&]schema=([a-zA-Z_]\w*)/)?.[1];
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ...(schemaName ? { options: `-c search_path="${schemaName}"` } : {}),
});
const db = drizzle(pool);

async function main() {
  // 1. Get all existing creatives
  const allCreatives = await db.select().from(adCreatives);
  console.log(`Found ${allCreatives.length} existing creatives`);

  // 2. Check which already have assets
  const existingAssets = await db
    .select({ creativeId: creativeAssets.creativeId })
    .from(creativeAssets);
  const creativeIdsWithAssets = new Set(existingAssets.map((a) => a.creativeId));
  console.log(`${creativeIdsWithAssets.size} already have creative_assets rows`);

  let created = 0;
  let updated = 0;
  let skipped = 0;

  for (const creative of allCreatives) {
    // Skip if already has assets
    if (creativeIdsWithAssets.has(creative.id)) {
      skipped++;
      continue;
    }

    // Build a FacebookAdCreativeResponse-like object from the stored data
    const creativeData: FacebookAdCreativeResponse = {
      id: creative.facebookCreativeId,
      name: creative.name ?? undefined,
      image_url: creative.imageUrl ?? undefined,
      thumbnail_url: creative.thumbnailUrl ?? undefined,
      video_id: creative.videoId ?? undefined,
      object_story_spec:
        (creative.objectStorySpec as FacebookAdCreativeResponse["object_story_spec"]) ?? undefined,
      asset_feed_spec:
        (creative.assetFeedSpec as FacebookAdCreativeResponse["asset_feed_spec"]) ?? undefined,
      object_type: creative.objectType ?? undefined,
    };

    // Extract assets using the same logic as the sync pipeline
    const extracted = extractCreativeData(creativeData);

    // Update the creative with DCO fields
    await db
      .update(adCreatives)
      .set({
        dcoType: extracted.dcoType,
        pageId: extracted.pageId,
        assetCount: extracted.assets.length,
        textVariantCount:
          extracted.textVariants.bodies.length +
          extracted.textVariants.titles.length +
          extracted.textVariants.descriptions.length,
        textVariants:
          extracted.textVariants.bodies.length > 0 ||
          extracted.textVariants.titles.length > 0 ||
          extracted.textVariants.descriptions.length > 0
            ? extracted.textVariants
            : null,
        updatedAt: new Date(),
      })
      .where(eq(adCreatives.id, creative.id));
    updated++;

    // Create asset rows
    for (const asset of extracted.assets) {
      // Migrate existing analysis from creative to first asset (if exists)
      let analysisId: string | null = null;
      if (creative.analysisId && asset.position === 0) {
        // First asset inherits the creative's analysis
        analysisId = creative.analysisId;
      }

      await db
        .insert(creativeAssets)
        .values({
          creativeId: creative.id,
          adAccountId: creative.adAccountId,
          assetType: asset.assetType,
          source: asset.source,
          position: asset.position,
          imageHash: asset.imageHash ?? null,
          imageUrl: asset.imageUrl ?? null,
          videoId: asset.videoId ?? null,
          thumbnailUrl: asset.thumbnailUrl ?? null,
          analysisId,
        })
        .onConflictDoNothing();

      created++;
    }

    // If creative has media but extract found nothing, create from legacy fields
    if (extracted.assets.length === 0) {
      if (creative.imageUrl) {
        await db
          .insert(creativeAssets)
          .values({
            creativeId: creative.id,
            adAccountId: creative.adAccountId,
            assetType: "IMAGE",
            source: "direct",
            position: 0,
            imageUrl: creative.imageUrl,
            analysisId: creative.analysisId,
          })
          .onConflictDoNothing();
        created++;
      } else if (creative.videoId) {
        await db
          .insert(creativeAssets)
          .values({
            creativeId: creative.id,
            adAccountId: creative.adAccountId,
            assetType: "VIDEO",
            source: "direct",
            position: 0,
            videoId: creative.videoId,
            thumbnailUrl: creative.thumbnailUrl,
            analysisId: creative.analysisId,
          })
          .onConflictDoNothing();
        created++;
      }
    }
  }

  console.log(`\nMigration complete:`);
  console.log(`  ${updated} creatives updated (DCO fields)`);
  console.log(`  ${created} creative_assets rows created`);
  console.log(`  ${skipped} creatives skipped (already had assets)`);
}

main()
  .catch((e) => {
    console.error("Error:", e.message);
    process.exit(1);
  })
  .finally(async () => {
    await pool.end();
  });
