/**
 * Sync Benchmark — Measures each sync step independently
 *
 * Usage:
 *   pnpm tsx scripts/sync-benchmark.ts --from-db user@example.com
 *   pnpm tsx scripts/sync-benchmark.ts --from-db user@example.com --days 2
 *   pnpm tsx scripts/sync-benchmark.ts --from-db user@example.com --days 1,7,28
 *   pnpm tsx scripts/sync-benchmark.ts --from-db user@example.com --step insights --days 1
 *   pnpm tsx scripts/sync-benchmark.ts --from-db user@example.com --step campaigns,adsets,ads,insights
 *   pnpm tsx scripts/sync-benchmark.ts --from-db user@example.com --light --skip-enrichment
 *   pnpm tsx scripts/sync-benchmark.ts --from-db user@example.com --account <facebookAccountId>
 */

// CRITICAL: Load env BEFORE any project import that triggers @/lib/db
import { config as dotenvConfig } from "dotenv";
dotenvConfig({ path: ".env.local" });

// Only non-DB imports here (static)
import { eq, and, sql } from "drizzle-orm";

// ─── CLI Args ────────────────────────────────────────────────
const args = process.argv.slice(2);
function getArg(name: string): string | undefined {
  const idx = args.indexOf(`--${name}`);
  return idx >= 0 ? args[idx + 1] : undefined;
}

const fromDb = getArg("from-db");
const daysArg = getArg("days") ?? "1,7,28";
const stepArg = getArg("step");
const accountFilter = getArg("account");

const daysToTest = daysArg.split(",").map(Number).filter(Boolean);
const stepsToRun = stepArg
  ? stepArg.split(",").map((s) => s.trim())
  : ["campaigns", "adsets", "ads", "insights", "comments"];
const useLightFields = args.includes("--light");
const skipEnrichment = args.includes("--skip-enrichment");

// ─── Helpers ─────────────────────────────────────────────────
function formatMs(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

async function timed<T>(label: string, fn: () => Promise<T>): Promise<{ result: T; ms: number }> {
  const start = performance.now();
  const result = await fn();
  const ms = Math.round(performance.now() - start);
  console.log(`  ⏱  ${label}: ${formatMs(ms)}`);
  return { result, ms };
}

// ─── Main ────────────────────────────────────────────────────
async function main() {
  if (!fromDb) {
    console.error("Usage: tsx scripts/sync-benchmark.ts --from-db <email>");
    process.exit(1);
  }

  console.log(`\n🔬 Sync Benchmark`);
  console.log(`   User: ${fromDb}`);
  console.log(`   Steps: ${stepsToRun.join(", ")}`);
  console.log(`   Days to test: ${daysToTest.join(", ")}`);
  console.log(`   Light fields: ${useLightFields}`);
  console.log(`   Skip enrichment: ${skipEnrichment}`);
  console.log("");

  // Dynamic imports AFTER dotenv has loaded
  // CRITICAL: import tables from same module as db to avoid Drizzle field mismatch
  const dbMod = await import("../src/lib/db/index");
  const { db, pool, users, facebookAdAccounts, facebookIntegrations } = dbMod;
  const { safeDecrypt } = await import("../src/lib/security/token-cipher");
  const { createFacebookClient } = await import("../src/lib/facebook/client");
  const { syncCampaigns } = await import("../src/lib/facebook/sync/campaigns");
  const { syncAdSets } = await import("../src/lib/facebook/sync/adsets");
  const { syncAdsAndCreatives } = await import("../src/lib/facebook/sync/ads");
  const { syncInsights } = await import("../src/lib/facebook/sync/insights");
  const { syncComments } = await import("../src/lib/facebook/sync/comments");

  // Resolve user via raw SQL (avoids Drizzle module resolution issues in standalone scripts)
  const { rows: userRows } = await pool.query(
    `SELECT id, name FROM users WHERE email = $1 LIMIT 1`,
    [fromDb],
  );
  const user = userRows[0] as { id: string; name: string } | undefined;

  if (!user) {
    console.error(`❌ User not found: ${fromDb}`);
    process.exit(1);
  }

  // Get active accounts with valid tokens via raw SQL
  const { rows: accountRows } = await pool.query(
    `SELECT fa.id, fa.facebook_account_id, fa.name, fa.last_synced_at,
            fa.comments_last_synced_at, fi."accessToken"
     FROM facebook_ad_accounts fa
     INNER JOIN facebook_integrations fi ON fi.id = fa.integration_id
     WHERE fa.user_id = $1
       AND fa.is_active = true
       AND fi."accessToken" != ''`,
    [user.id],
  );
  const accounts = accountRows.map((r: any) => ({
    id: r.id as string,
    facebookAccountId: r.facebook_account_id as string,
    accountName: r.name as string,
    lastSyncedAt: r.last_synced_at ? new Date(r.last_synced_at) : null,
    commentsLastSyncedAt: r.comments_last_synced_at ? new Date(r.comments_last_synced_at) : null,
    accessToken: r.accessToken as string,
  }));

  if (accounts.length === 0) {
    console.error("❌ No active accounts found");
    process.exit(1);
  }

  // Pick account
  const account = accountFilter
    ? accounts.find((a) => a.facebookAccountId.includes(accountFilter))
    : accounts[0];

  if (!account) {
    console.error(`❌ Account not found: ${accountFilter}`);
    console.log(
      "Available:",
      accounts.map((a) => `${a.facebookAccountId} (${a.accountName})`),
    );
    process.exit(1);
  }

  console.log(`📊 Account: ${account.accountName} (${account.facebookAccountId})`);
  console.log(`   Last synced: ${account.lastSyncedAt?.toISOString() ?? "never"}`);
  console.log(`   Comments last synced: ${account.commentsLastSyncedAt?.toISOString() ?? "never"}`);
  console.log("");

  const accessToken = safeDecrypt(account.accessToken);
  if (!accessToken) {
    console.error("❌ Failed to decrypt access token");
    process.exit(1);
  }

  const client = createFacebookClient(accessToken);
  const fbAccountId = account.facebookAccountId;
  const adAccountId = account.id;

  const results: Array<{ step: string; ms: number; detail: string }> = [];

  // ─── Step: Campaigns ───────────────────────────────────────
  if (stepsToRun.includes("campaigns")) {
    console.log("━━━ Campaigns ━━━");
    const { result, ms } = await timed("syncCampaigns", () =>
      syncCampaigns(db, client, fbAccountId, adAccountId),
    );
    results.push({
      step: "campaigns",
      ms,
      detail: `${result.count} campaigns`,
    });
    console.log(`   → ${result.count} campaigns\n`);
  }

  // ─── Step: Ad Sets ─────────────────────────────────────────
  if (stepsToRun.includes("adsets")) {
    console.log("━━━ Ad Sets ━━━");
    const { result, ms } = await timed("syncAdSets", () =>
      syncAdSets(db, client, fbAccountId, adAccountId),
    );
    results.push({ step: "adsets", ms, detail: `${result.count} ad sets` });
    console.log(`   → ${result.count} ad sets\n`);
  }

  // ─── Step: Ads + Creatives ─────────────────────────────────
  if (stepsToRun.includes("ads")) {
    console.log("━━━ Ads + Creatives ━━━");
    const { result, ms } = await timed("syncAdsAndCreatives", () =>
      syncAdsAndCreatives(db, client, fbAccountId, adAccountId, {
        preferLightFields: useLightFields,
        skipEnrichment,
      }),
    );
    results.push({
      step: "ads+creatives",
      ms,
      detail: `${result.adsCount} ads, ${result.newAssetIds.length} new assets`,
    });
    console.log(`   → ${result.adsCount} ads, ${result.newAssetIds.length} new assets\n`);
  }

  // ─── Step: Insights (multiple daysBack) ────────────────────
  if (stepsToRun.includes("insights")) {
    for (const days of daysToTest) {
      console.log(`━━━ Insights (${days} days) ━━━`);
      const { result, ms } = await timed(`syncInsights(${days}d)`, () =>
        syncInsights(db, client, fbAccountId, adAccountId, days),
      );
      results.push({
        step: `insights-${days}d`,
        ms,
        detail: `${result.count} insight rows`,
      });
      console.log(`   → ${result.count} insight rows\n`);
    }
  }

  // ─── Step: Comments ────────────────────────────────────────
  if (stepsToRun.includes("comments")) {
    console.log("━━━ Comments ━━━");
    const since = account.commentsLastSyncedAt ?? undefined;
    const { result, ms } = await timed("syncComments", () =>
      syncComments(db, client, fbAccountId, adAccountId, { since }),
    );
    results.push({
      step: "comments",
      ms,
      detail: `${result.count} comments`,
    });
    console.log(`   → ${result.count} comments\n`);
  }

  // ─── Summary ───────────────────────────────────────────────
  console.log("═══════════════════════════════════════════");
  console.log("📋 RÉSUMÉ");
  console.log("═══════════════════════════════════════════");

  const totalMs = results.reduce((sum, r) => sum + r.ms, 0);

  for (const r of results) {
    const pct = ((r.ms / totalMs) * 100).toFixed(0);
    const bar = "█".repeat(Math.max(1, Math.round((r.ms / totalMs) * 30)));
    console.log(
      `  ${r.step.padEnd(16)} ${formatMs(r.ms).padStart(7)}  ${pct.padStart(3)}%  ${bar}  ${r.detail}`,
    );
  }

  console.log(`  ${"─".repeat(60)}`);
  console.log(`  ${"TOTAL".padEnd(16)} ${formatMs(totalMs).padStart(7)}`);
  console.log("");

  // Insights comparison if multiple days tested
  if (stepsToRun.includes("insights") && daysToTest.length > 1) {
    console.log("📊 Comparaison Insights par daysBack:");
    const insightResults = results.filter((r) => r.step.startsWith("insights-"));
    for (const r of insightResults) {
      console.log(`  ${r.step.padEnd(16)} ${formatMs(r.ms).padStart(7)}  ${r.detail}`);
    }

    if (insightResults.length >= 2) {
      const fast = insightResults[0];
      const slow = insightResults[insightResults.length - 1];
      const ratio = (slow.ms / fast.ms).toFixed(1);
      console.log(`\n  → ${slow.step} est ${ratio}x plus lent que ${fast.step}`);
    }
    console.log("");
  }

  await pool.end();
}

main().catch((err) => {
  console.error("❌ Fatal error:", err);
  process.exit(1);
});
