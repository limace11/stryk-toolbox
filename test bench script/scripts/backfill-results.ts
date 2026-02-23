/**
 * One-time backfill: Compute results/costPerResult/resultType
 * for existing ad_insights rows using actions_json + campaign objectives.
 *
 * Usage: pnpm tsx scripts/backfill-results.ts
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { eq } from "drizzle-orm";
import { adInsights, campaigns } from "../src/lib/db/schema";
import { resolveResultMetric } from "../src/lib/facebook/helpers";
import type { FacebookActionEntry } from "../src/lib/facebook/types";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}

const schemaName = databaseUrl.match(/[?&]schema=([a-zA-Z_]\w*)/)?.[1];
const pool = new Pool({
  connectionString: databaseUrl,
  ...(schemaName ? { options: `-c search_path="${schemaName}"` } : {}),
});
const db = drizzle(pool);

async function main() {
  console.log("=== Backfill: objective-aware results ===");
  console.log(`Schema: ${schemaName ?? "public"}`);

  // 1. Build facebookCampaignId → objective map
  const campaignRows = await db
    .select({
      facebookCampaignId: campaigns.facebookCampaignId,
      objective: campaigns.objective,
    })
    .from(campaigns);

  const objectiveMap = new Map<string, string | null>();
  for (const c of campaignRows) {
    objectiveMap.set(c.facebookCampaignId, c.objective);
  }
  console.log(`Loaded ${objectiveMap.size} campaign objectives`);

  // 2. Fetch all insights
  const allInsights = await db
    .select({
      id: adInsights.id,
      facebookCampaignId: adInsights.facebookCampaignId,
      actionsJson: adInsights.actionsJson,
      impressions: adInsights.impressions,
      spend: adInsights.spend,
    })
    .from(adInsights);

  console.log(`Processing ${allInsights.length} insight rows...`);

  let updated = 0;

  for (let i = 0; i < allInsights.length; i++) {
    const insight = allInsights[i];

    const objective = insight.facebookCampaignId
      ? (objectiveMap.get(insight.facebookCampaignId) ?? null)
      : null;

    const actions = insight.actionsJson as FacebookActionEntry[] | null;
    const resultMetric = resolveResultMetric(objective, actions ?? undefined, insight.impressions);

    const costPerResult =
      resultMetric.count > 0 && insight.spend > 0 ? +(insight.spend / resultMetric.count) : 0;
    const resultType = resultMetric.type !== "none" ? resultMetric.type : null;

    await db
      .update(adInsights)
      .set({
        results: resultMetric.count,
        costPerResult,
        resultType,
        updatedAt: new Date(),
      })
      .where(eq(adInsights.id, insight.id));

    updated++;

    if ((i + 1) % 100 === 0 || i + 1 === allInsights.length) {
      console.log(`  Progress: ${i + 1}/${allInsights.length}`);
    }
  }

  console.log(`\nDone! Updated ${updated} rows`);
  console.log("=== Backfill complete ===");
  await pool.end();
}

main().catch((err) => {
  console.error("Backfill failed:", err);
  process.exit(1);
});
