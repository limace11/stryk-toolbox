/**
 * Facebook Marketing API Test Bench
 *
 * CLI tool for testing Facebook Graph API endpoints with real data.
 * Uses the same FacebookClient, types, and token encryption as the app.
 * Each run produces a detailed markdown log in logs/fb-test-bench/
 *
 * Usage:
 *   tsx scripts/fb-test-bench.ts --test <command> [options]
 *
 * Examples:
 *   tsx scripts/fb-test-bench.ts --test me --token "EAABwz..."
 *   tsx scripts/fb-test-bench.ts --test accounts --from-db user@example.com
 *   tsx scripts/fb-test-bench.ts --test full --from-db user@example.com --account act_123456
 *   tsx scripts/fb-test-bench.ts --test insights --days 7 --limit 20
 *   tsx scripts/fb-test-bench.ts --test single-ad --ad 120210456789 --verbose
 */

import "dotenv/config";
import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

import * as fs from "fs";
import * as path from "path";

// Reuse existing Facebook infrastructure (relative imports, no @/ alias)
import { createFacebookClient, FACEBOOK_API_VERSION } from "../src/lib/facebook/client";
import { FacebookApiError } from "../src/lib/facebook/errors";
import type {
  FacebookAdAccountResponse,
  FacebookPaginatedResponse,
  FacebookUserProfile,
} from "../src/lib/facebook/types";
import { safeDecrypt } from "../src/lib/security/token-cipher";

// DB clients (only needed for --from-db mode)
import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import { users, facebookIntegrations } from "../src/lib/db/schema";

// ============================================================
// TYPES
// ============================================================

type TestCommand =
  | "me"
  | "accounts"
  | "campaigns"
  | "adsets"
  | "ads"
  | "insights"
  | "creatives"
  | "full"
  | "single-campaign"
  | "single-ad"
  | "insights-phase2"
  | "insights-breakdown"
  | "adsets-by-campaign"
  | "comments";

type Config = {
  test: TestCommand;
  account: string | null;
  days: number;
  limit: number;
  verbose: boolean;
  noLog: boolean;
  fromDb: string | null;
  token: string | null;
  campaignId: string | null;
  adId: string | null;
  breakdown: string | null;
  postId: string | null;
};

type TestResult = {
  endpoint: string;
  durationMs: number;
  status: "ok" | "error";
  dataCount?: number;
  rawData: unknown;
  error?: string;
  hasNextPage?: boolean;
};

// ============================================================
// CLI ARGUMENT PARSING
// ============================================================

const VALID_TESTS: TestCommand[] = [
  "me",
  "accounts",
  "campaigns",
  "adsets",
  "ads",
  "insights",
  "creatives",
  "full",
  "single-campaign",
  "single-ad",
  "insights-phase2",
  "insights-breakdown",
  "adsets-by-campaign",
  "comments",
];

function parseArgs(): Config {
  const args = process.argv.slice(2);
  const opts: Record<string, string | boolean> = {};

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      if (["verbose", "no-log"].includes(key)) {
        opts[key] = true;
      } else {
        opts[key] = args[++i] || "";
      }
    }
  }

  const test = opts["test"] as string;

  if (!test || !VALID_TESTS.includes(test as TestCommand)) {
    console.log(`
Facebook Marketing API Test Bench

Usage:
  tsx scripts/fb-test-bench.ts --test <command> [options]

Commands:
  me                 GET /me - User profile
  accounts           GET /me/adaccounts - List all ad accounts
  campaigns          GET /act_{id}/campaigns - Campaigns with fields
  adsets             GET /act_{id}/adsets - Ad sets with targeting
  ads                GET /act_{id}/ads - Ads with creative data
  insights           GET /act_{id}/insights - Daily metrics per ad
  creatives          GET /act_{id}/adcreatives - Creative content
  full               Run all tests in sequence
  single-campaign    GET /{campaign_id} - Single campaign details
  single-ad          GET /{ad_id} - Single ad with creative details
  comments           GET /{post_id}/comments - Comments on ad posts

Phase 2 validation:
  insights-phase2    Insights with ALL PRD fields (reach, purchase_roas,
                     video metrics, quality rankings, frequency)
  insights-breakdown Insights with breakdown param (age, gender, country,
                     publisher_platform, platform_position, device_platform)
  adsets-by-campaign GET /{campaign_id}?fields=adsets{...} - Nested expansion

Token source (pick one):
  --token <token>    Plaintext token (e.g., from Graph Explorer)
  --from-db <email>  Read encrypted token from DB for this user
  (or set FACEBOOK_TEST_TOKEN in .env.local)

Options:
  --account <act_id>   Ad account ID (e.g., act_1234567890)
                       (or set FACEBOOK_TEST_AD_ACCOUNT_ID in .env.local)
  --days <n>           Insight date range in days (default: 30)
  --limit <n>          Max results per endpoint (default: 10)
  --verbose            Show full raw JSON in console
  --no-log             Skip log file creation
  --campaign <id>      Campaign ID for single-campaign test
  --ad <id>            Ad ID for single-ad test
  --post <id>          Post ID for comments test (pageId_postId format)
                       If omitted, auto-discovers posts from ads
  --breakdown <type>   Breakdown for insights-breakdown test
                       (age, gender, country, publisher_platform,
                        platform_position, device_platform)

Examples:
  tsx scripts/fb-test-bench.ts --test me --token "EAABwz..."
  tsx scripts/fb-test-bench.ts --test accounts --from-db user@example.com
  tsx scripts/fb-test-bench.ts --test full --from-db user@example.com --account act_123456 --verbose
  tsx scripts/fb-test-bench.ts --test insights --days 7 --limit 20
  tsx scripts/fb-test-bench.ts --test single-ad --ad 120210456789
`);
    process.exit(1);
  }

  return {
    test: test as TestCommand,
    account: (opts["account"] as string) || process.env.FACEBOOK_TEST_AD_ACCOUNT_ID || null,
    days: parseInt(opts["days"] as string) || 30,
    limit: parseInt(opts["limit"] as string) || 10,
    verbose: !!opts["verbose"],
    noLog: !!opts["no-log"],
    fromDb: (opts["from-db"] as string) || null,
    token: (opts["token"] as string) || null,
    campaignId: (opts["campaign"] as string) || null,
    adId: (opts["ad"] as string) || null,
    breakdown: (opts["breakdown"] as string) || null,
    postId: (opts["post"] as string) || null,
  };
}

// ============================================================
// TOKEN RESOLUTION
// ============================================================

async function resolveAccessToken(config: Config): Promise<string> {
  // 1. Direct token flag
  if (config.token) {
    console.log("  Token source: --token flag");
    return config.token;
  }

  // 2. From database (query by user email, decrypt)
  if (config.fromDb) {
    console.log(`  Token source: DB (user: ${config.fromDb})`);
    const schemaName = process.env.DATABASE_URL?.match(/[?&]schema=([a-zA-Z_]\w*)/)?.[1];
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ...(schemaName ? { options: `-c search_path="${schemaName}"` } : {}),
    });
    const db = drizzle(pool);

    try {
      const [integration] = await db
        .select({
          accessToken: facebookIntegrations.accessToken,
          facebookUserName: facebookIntegrations.facebookUserName,
          expiresAt: facebookIntegrations.expiresAt,
        })
        .from(facebookIntegrations)
        .innerJoin(users, eq(users.id, facebookIntegrations.userId))
        .where(eq(users.email, config.fromDb))
        .limit(1);

      if (!integration) {
        throw new Error(`No Facebook integration found for user: ${config.fromDb}`);
      }

      console.log(`  Facebook user: ${integration.facebookUserName}`);
      if (integration.expiresAt) {
        const now = new Date();
        if (integration.expiresAt < now) {
          console.warn(`  WARNING: Token expired on ${integration.expiresAt.toISOString()}`);
        } else {
          console.log(`  Token expires: ${integration.expiresAt.toISOString()}`);
        }
      }

      return safeDecrypt(integration.accessToken);
    } finally {
      await pool.end();
    }
  }

  // 3. Environment variable
  const envToken = process.env.FACEBOOK_TEST_TOKEN;
  if (envToken) {
    console.log("  Token source: FACEBOOK_TEST_TOKEN env var");
    return envToken;
  }

  throw new Error(
    "No Facebook access token provided.\n" +
      "  Use --token <value>, --from-db <email>, or set FACEBOOK_TEST_TOKEN in .env.local",
  );
}

// ============================================================
// CONSOLE OUTPUT HELPERS
// ============================================================

const SEP = "=".repeat(60);

function printHeader(title: string) {
  console.log(`\n${SEP}`);
  console.log(`  ${title}`);
  console.log(SEP);
}

function printKV(entries: Record<string, string | number | boolean | null | undefined>) {
  for (const [k, v] of Object.entries(entries)) {
    console.log(`  ${k}: ${v ?? "(none)"}`);
  }
}

// ============================================================
// LOG WRITER
// ============================================================

class LogWriter {
  private lines: string[] = [];
  private logDir: string;
  private logPath: string;

  constructor(testCommand: string, accountId: string | null) {
    this.logDir = path.join(process.cwd(), "logs", "fb-test-bench");
    fs.mkdirSync(this.logDir, { recursive: true });

    const now = new Date();
    const ts = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const accountSlug = accountId?.replace("act_", "") || "no-account";
    const filename = `${ts}_${testCommand}_${accountSlug}.md`;
    this.logPath = path.join(this.logDir, filename);
  }

  get filePath() {
    return this.logPath;
  }

  write(text: string) {
    this.lines.push(text);
  }
  blank() {
    this.lines.push("");
  }
  h1(text: string) {
    this.lines.push(`# ${text}`);
    this.blank();
  }
  h2(text: string) {
    this.blank();
    this.lines.push(`## ${text}`);
    this.blank();
  }
  h3(text: string) {
    this.blank();
    this.lines.push(`### ${text}`);
    this.blank();
  }
  hr() {
    this.lines.push("---");
    this.blank();
  }

  kv(entries: Record<string, string | number | boolean | null | undefined>) {
    for (const [k, v] of Object.entries(entries)) {
      this.lines.push(`- **${k}**: ${v ?? "(none)"}`);
    }
    this.blank();
  }

  table(headers: string[], rows: string[][]) {
    this.lines.push(`| ${headers.join(" | ")} |`);
    this.lines.push(`| ${headers.map(() => "---").join(" | ")} |`);
    for (const row of rows) {
      this.lines.push(`| ${row.join(" | ")} |`);
    }
    this.blank();
  }

  codeBlock(content: string, lang = "") {
    this.lines.push("```" + lang);
    this.lines.push(content);
    this.lines.push("```");
    this.blank();
  }

  json(data: unknown) {
    const str = JSON.stringify(data, null, 2);
    if (str.length > 50_000) {
      this.codeBlock(
        str.slice(0, 50_000) + `\n\n... (truncated, ${str.length} chars total)`,
        "json",
      );
    } else {
      this.codeBlock(str, "json");
    }
  }

  flush() {
    fs.writeFileSync(this.logPath, this.lines.join("\n"), "utf-8");
  }
}

// ============================================================
// AD ACCOUNT HELPERS
// ============================================================

/** Ensure account ID has act_ prefix */
function normalizeAccountId(accountId: string): string {
  return accountId.startsWith("act_") ? accountId : `act_${accountId}`;
}

/** Strip act_ prefix for display */
function accountIdShort(accountId: string): string {
  return accountId.replace("act_", "");
}

// ============================================================
// TEST RUNNER
// ============================================================

async function runTest(
  name: string,
  fn: () => Promise<TestResult>,
  log: LogWriter | null,
  verbose: boolean,
): Promise<TestResult> {
  printHeader(`TEST: ${name}`);
  log?.h2(name);

  const start = Date.now();
  try {
    const result = await fn();
    result.durationMs = Date.now() - start;

    console.log(`  Status: OK (${result.durationMs}ms)`);
    if (result.dataCount !== undefined) {
      console.log(`  Results: ${result.dataCount} items`);
    }
    if (result.hasNextPage) {
      console.log(`  Pagination: has more pages (only first page fetched)`);
    }

    // Console output
    const summary = JSON.stringify(result.rawData, null, 2);
    if (verbose) {
      console.log(summary);
    } else {
      console.log(summary.slice(0, 800));
      if (summary.length > 800)
        console.log(`\n  ... (${summary.length} chars total, use --verbose)`);
    }

    // Log to markdown
    log?.kv({
      Endpoint: result.endpoint,
      Status: "OK",
      Duration: `${result.durationMs}ms`,
      "Data count": result.dataCount ?? "N/A",
      "Has next page": result.hasNextPage ?? false,
    });
    log?.h3("Response");
    log?.json(result.rawData);

    return result;
  } catch (error) {
    const durationMs = Date.now() - start;
    const errorMsg =
      error instanceof FacebookApiError
        ? `[${error.error.code}] ${error.error.message}`
        : error instanceof Error
          ? error.message
          : String(error);

    console.error(`  Status: ERROR (${durationMs}ms)`);
    console.error(`  Error: ${errorMsg}`);

    if (verbose && error instanceof FacebookApiError) {
      console.error("  Full error:", JSON.stringify(error.error, null, 2));
    }

    log?.kv({
      Status: "ERROR",
      Duration: `${durationMs}ms`,
      Error: errorMsg,
    });
    if (error instanceof FacebookApiError) {
      log?.h3("Error Details");
      log?.json(error.error);
    }

    return {
      endpoint: "",
      durationMs,
      status: "error",
      rawData: null,
      error: errorMsg,
    };
  }
}

// ============================================================
// TEST FUNCTIONS
// ============================================================

async function testMe(client: ReturnType<typeof createFacebookClient>): Promise<TestResult> {
  const endpoint = "/me?fields=id,name,email";
  const data = await client.get<FacebookUserProfile & { email?: string }>(endpoint);
  return { endpoint, durationMs: 0, status: "ok", rawData: data };
}

async function testAccounts(
  client: ReturnType<typeof createFacebookClient>,
  limit: number,
): Promise<TestResult> {
  const fields = "id,account_id,name,account_status,currency,timezone_name";
  const endpoint = `/me/adaccounts?fields=${fields}&limit=${limit}`;
  const data = await client.get<FacebookPaginatedResponse<FacebookAdAccountResponse>>(endpoint);
  return {
    endpoint,
    durationMs: 0,
    status: "ok",
    dataCount: data.data.length,
    rawData: data,
    hasNextPage: !!data.paging?.next,
  };
}

async function testCampaigns(
  client: ReturnType<typeof createFacebookClient>,
  accountId: string,
  limit: number,
): Promise<TestResult> {
  const fields =
    "id,name,status,objective,daily_budget,lifetime_budget,buying_type,special_ad_categories,created_time,updated_time,start_time,stop_time";
  const endpoint = `/${normalizeAccountId(accountId)}/campaigns?fields=${fields}&limit=${limit}`;
  const data = await client.get<FacebookPaginatedResponse<Record<string, unknown>>>(endpoint);
  return {
    endpoint,
    durationMs: 0,
    status: "ok",
    dataCount: data.data.length,
    rawData: data,
    hasNextPage: !!data.paging?.next,
  };
}

async function testAdSets(
  client: ReturnType<typeof createFacebookClient>,
  accountId: string,
  limit: number,
): Promise<TestResult> {
  const fields =
    "id,name,status,campaign_id,daily_budget,lifetime_budget,targeting,optimization_goal,bid_strategy,billing_event,created_time,updated_time";
  const endpoint = `/${normalizeAccountId(accountId)}/adsets?fields=${fields}&limit=${limit}`;
  const data = await client.get<FacebookPaginatedResponse<Record<string, unknown>>>(endpoint);
  return {
    endpoint,
    durationMs: 0,
    status: "ok",
    dataCount: data.data.length,
    rawData: data,
    hasNextPage: !!data.paging?.next,
  };
}

async function testAds(
  client: ReturnType<typeof createFacebookClient>,
  accountId: string,
  limit: number,
): Promise<TestResult> {
  // Note: creative{...} field expansion uses curly braces in the fields param
  const creativeFields =
    "id,image_url,thumbnail_url,video_id,effective_object_story_id,body,title,call_to_action_type,link_url,object_story_spec,asset_feed_spec";
  const fields = `id,name,status,campaign_id,adset_id,creative{${creativeFields}},created_time,updated_time`;
  const endpoint = `/${normalizeAccountId(accountId)}/ads?fields=${encodeURIComponent(fields)}&limit=${limit}`;
  const data = await client.get<FacebookPaginatedResponse<Record<string, unknown>>>(endpoint);
  return {
    endpoint,
    durationMs: 0,
    status: "ok",
    dataCount: data.data.length,
    rawData: data,
    hasNextPage: !!data.paging?.next,
  };
}

async function testInsights(
  client: ReturnType<typeof createFacebookClient>,
  accountId: string,
  days: number,
  limit: number,
): Promise<TestResult> {
  const sinceDate = new Date();
  sinceDate.setDate(sinceDate.getDate() - days);
  const since = sinceDate.toISOString().split("T")[0];
  const until = new Date().toISOString().split("T")[0];

  const fields =
    "ad_id,ad_name,campaign_id,campaign_name,adset_id,adset_name,spend,impressions,clicks,ctr,cpm,cpc,actions,cost_per_action_type,frequency";
  const timeRange = JSON.stringify({ since, until });
  const endpoint =
    `/${normalizeAccountId(accountId)}/insights?fields=${fields}` +
    `&time_range=${encodeURIComponent(timeRange)}` +
    `&time_increment=1&level=ad&limit=${limit}`;
  const data = await client.get<FacebookPaginatedResponse<Record<string, unknown>>>(endpoint);
  return {
    endpoint: `/${normalizeAccountId(accountId)}/insights?time_range=${since}..${until}&level=ad&limit=${limit}`,
    durationMs: 0,
    status: "ok",
    dataCount: data.data.length,
    rawData: data,
    hasNextPage: !!data.paging?.next,
  };
}

async function testCreatives(
  client: ReturnType<typeof createFacebookClient>,
  accountId: string,
  limit: number,
): Promise<TestResult> {
  const fields =
    "id,name,object_story_spec,asset_feed_spec,image_hash,image_url,video_id,thumbnail_url,effective_object_story_id,body,title,call_to_action_type,link_url,object_type,status";
  const endpoint = `/${normalizeAccountId(accountId)}/adcreatives?fields=${fields}&limit=${limit}`;
  const data = await client.get<FacebookPaginatedResponse<Record<string, unknown>>>(endpoint);
  return {
    endpoint,
    durationMs: 0,
    status: "ok",
    dataCount: data.data.length,
    rawData: data,
    hasNextPage: !!data.paging?.next,
  };
}

async function testSingleCampaign(
  client: ReturnType<typeof createFacebookClient>,
  campaignId: string,
): Promise<TestResult> {
  const fields =
    "id,name,status,objective,daily_budget,lifetime_budget,buying_type,bid_strategy,special_ad_categories,spend_cap,created_time,updated_time,start_time,stop_time";
  const endpoint = `/${campaignId}?fields=${fields}`;
  const data = await client.get<Record<string, unknown>>(endpoint);
  return { endpoint, durationMs: 0, status: "ok", rawData: data };
}

async function testSingleAd(
  client: ReturnType<typeof createFacebookClient>,
  adId: string,
): Promise<TestResult> {
  const creativeFields =
    "id,image_url,thumbnail_url,video_id,body,title,call_to_action_type,link_url,object_story_spec,asset_feed_spec,object_type,status";
  const fields = `id,name,status,campaign_id,adset_id,creative{${creativeFields}},created_time,updated_time,tracking_specs,conversion_specs`;
  const endpoint = `/${adId}?fields=${encodeURIComponent(fields)}`;
  const data = await client.get<Record<string, unknown>>(endpoint);
  return { endpoint, durationMs: 0, status: "ok", rawData: data };
}

// ============================================================
// PHASE 2 TEST FUNCTIONS
// ============================================================

/**
 * Test insights with ALL fields from PRD Phase 2:
 * - Core: spend, impressions, reach, clicks, ctr, cpm, cpc, frequency
 * - Conversions: actions, cost_per_action_type, purchase_roas
 * - Video: video_play_actions, video_p25/50/75/95/100_watched_actions
 * - Quality: quality_ranking, engagement_rate_ranking, conversion_rate_ranking
 */
async function testInsightsPhase2(
  client: ReturnType<typeof createFacebookClient>,
  accountId: string,
  days: number,
  limit: number,
): Promise<TestResult> {
  const sinceDate = new Date();
  sinceDate.setDate(sinceDate.getDate() - days);
  const since = sinceDate.toISOString().split("T")[0];
  const until = new Date().toISOString().split("T")[0];

  // ALL fields from PRD Phase 2
  const fields = [
    // IDs
    "ad_id",
    "ad_name",
    "campaign_id",
    "campaign_name",
    "adset_id",
    "adset_name",
    // Core metrics
    "spend",
    "impressions",
    "reach",
    "clicks",
    // Computed metrics
    "ctr",
    "cpm",
    "cpc",
    // Engagement
    "frequency",
    // Conversion metrics (actions-based)
    "actions",
    "cost_per_action_type",
    // ROAS (dedicated field)
    "purchase_roas",
    // Video metrics
    "video_play_actions",
    "video_p25_watched_actions",
    "video_p50_watched_actions",
    "video_p75_watched_actions",
    "video_p95_watched_actions",
    "video_p100_watched_actions",
    // Quality rankings
    "quality_ranking",
    "engagement_rate_ranking",
    "conversion_rate_ranking",
  ].join(",");

  const timeRange = JSON.stringify({ since, until });
  const endpoint =
    `/${normalizeAccountId(accountId)}/insights?fields=${fields}` +
    `&time_range=${encodeURIComponent(timeRange)}` +
    `&time_increment=1&level=ad&limit=${limit}`;
  const data = await client.get<FacebookPaginatedResponse<Record<string, unknown>>>(endpoint);
  return {
    endpoint: `/${normalizeAccountId(accountId)}/insights [PHASE2 ALL FIELDS] ${since}..${until}&level=ad&limit=${limit}`,
    durationMs: 0,
    status: "ok",
    dataCount: data.data.length,
    rawData: data,
    hasNextPage: !!data.paging?.next,
  };
}

/**
 * Test insights with demographic/placement breakdowns.
 * Breakdowns: age, gender, country, publisher_platform, platform_position, device_platform
 */
async function testInsightsBreakdown(
  client: ReturnType<typeof createFacebookClient>,
  accountId: string,
  days: number,
  limit: number,
  breakdown: string,
): Promise<TestResult> {
  const sinceDate = new Date();
  sinceDate.setDate(sinceDate.getDate() - days);
  const since = sinceDate.toISOString().split("T")[0];
  const until = new Date().toISOString().split("T")[0];

  const fields = "ad_id,ad_name,spend,impressions,clicks,ctr,cpm,cpc,actions,purchase_roas";
  const timeRange = JSON.stringify({ since, until });
  const endpoint =
    `/${normalizeAccountId(accountId)}/insights?fields=${fields}` +
    `&time_range=${encodeURIComponent(timeRange)}` +
    `&time_increment=1&level=ad&limit=${limit}` +
    `&breakdowns=${breakdown}`;
  const data = await client.get<FacebookPaginatedResponse<Record<string, unknown>>>(endpoint);
  return {
    endpoint: `/${normalizeAccountId(accountId)}/insights [breakdown=${breakdown}] ${since}..${until}&level=ad&limit=${limit}`,
    durationMs: 0,
    status: "ok",
    dataCount: data.data.length,
    rawData: data,
    hasNextPage: !!data.paging?.next,
  };
}

/**
 * Test fetching ad sets via campaign-level nested expansion.
 * PRD suggests: GET /{campaign_id}?fields=adsets{id,name,status,...}
 * vs current approach: GET /act_{id}/adsets
 */
async function testAdSetsByCampaign(
  client: ReturnType<typeof createFacebookClient>,
  campaignId: string,
): Promise<TestResult> {
  const adsetFields =
    "id,name,status,optimization_goal,daily_budget,lifetime_budget,bid_strategy,targeting,billing_event,created_time,updated_time";
  const fields = `id,name,status,adsets{${adsetFields}}`;
  const endpoint = `/${campaignId}?fields=${encodeURIComponent(fields)}`;
  const data = await client.get<Record<string, unknown>>(endpoint);
  return {
    endpoint: `/${campaignId}?fields=adsets{...} [nested expansion]`,
    durationMs: 0,
    status: "ok",
    rawData: data,
    dataCount: Array.isArray((data as Record<string, unknown>).adsets)
      ? ((data as Record<string, unknown>).adsets as unknown[]).length
      : (data as Record<string, { data: unknown[] }>).adsets?.data?.length,
  };
}

// ============================================================
// COMMENTS TEST FUNCTIONS
// ============================================================

/**
 * Fetch page tokens for the authenticated user.
 * Returns a Map of pageId → pageAccessToken.
 * Tries /me/accounts first, then falls back to direct page lookup for BM-managed pages.
 */
async function getPageTokens(
  client: ReturnType<typeof createFacebookClient>,
  extraPageIds?: string[],
): Promise<Map<string, { token: string; name: string }>> {
  const endpoint = "/me/accounts?fields=id,name,access_token&limit=100";
  const data =
    await client.get<FacebookPaginatedResponse<{ id: string; name: string; access_token: string }>>(
      endpoint,
    );
  const map = new Map<string, { token: string; name: string }>();
  for (const page of data.data) {
    map.set(page.id, { token: page.access_token, name: page.name });
  }

  // Try to get page tokens for additional pages (BM-managed) not in /me/accounts
  if (extraPageIds) {
    for (const pageId of extraPageIds) {
      if (map.has(pageId)) continue;
      try {
        const pageData = await client.get<{ id: string; name?: string; access_token?: string }>(
          `/${pageId}?fields=id,name,access_token`,
        );
        if (pageData.access_token) {
          map.set(pageId, {
            token: pageData.access_token,
            name: pageData.name || `Page ${pageId}`,
          });
          console.log(`    BM page token resolved: ${pageData.name || pageId}`);
        }
      } catch {
        // Page not accessible — skip silently
      }
    }
  }

  return map;
}

/**
 * Discover effective_object_story_id from ads in the account.
 * Returns unique post IDs with their page IDs.
 */
async function discoverAdPosts(
  client: ReturnType<typeof createFacebookClient>,
  accountId: string,
  limit: number,
): Promise<Array<{ postId: string; pageId: string; adId: string; adName: string }>> {
  const fields = `id,name,creative{id,effective_object_story_id}`;
  const endpoint = `/${normalizeAccountId(accountId)}/ads?fields=${encodeURIComponent(fields)}&limit=${limit}`;
  const data = await client.get<
    FacebookPaginatedResponse<{
      id: string;
      name: string;
      creative?: { id: string; effective_object_story_id?: string };
    }>
  >(endpoint);

  const posts: Array<{ postId: string; pageId: string; adId: string; adName: string }> = [];
  const seen = new Set<string>();

  for (const ad of data.data) {
    const storyId = ad.creative?.effective_object_story_id;
    if (storyId && !seen.has(storyId)) {
      seen.add(storyId);
      // Format: "{pageId}_{postId}" but the full string IS the post ID for the API
      const pageId = storyId.split("_")[0];
      posts.push({ postId: storyId, pageId, adId: ad.id, adName: ad.name });
    }
  }

  return posts;
}

/**
 * Fetch comments for a post using a page token.
 * Falls back to "count only" mode if pages_read_user_content is not granted.
 */
async function fetchPostComments(
  pageToken: string,
  postId: string,
  limit: number,
): Promise<{
  comments: Array<Record<string, unknown>>;
  postId: string;
  hasNextPage: boolean;
  totalCount?: number;
  countOnly?: boolean;
}> {
  const pageClient = createFacebookClient(pageToken);

  // Try full comment read first
  try {
    const fields = "id,message,from,created_time,like_count,comment_count,attachment,parent";
    const endpoint = `/${postId}/comments?fields=${fields}&limit=${limit}&filter=toplevel&order=reverse_chronological&summary=true`;
    const data = await pageClient.get<
      FacebookPaginatedResponse<Record<string, unknown>> & { summary?: { total_count: number } }
    >(endpoint);
    return {
      comments: data.data,
      postId,
      hasNextPage: !!data.paging?.next,
      totalCount: data.summary?.total_count,
    };
  } catch (error) {
    // Check if this is a permissions error (code 200 = Missing Permissions)
    const isPermissionError =
      (error instanceof FacebookApiError && error.error.code === 200) ||
      (error instanceof Error && error.message.includes("Missing Permissions"));

    if (!isPermissionError) throw error;

    // Fallback: get comment count via post fields (works with pages_read_engagement)
    try {
      const countEndpoint = `/${postId}?fields=comments.summary(true).limit(0)`;
      const countData = await pageClient.get<{ comments?: { summary?: { total_count: number } } }>(
        countEndpoint,
      );
      return {
        comments: [],
        postId,
        hasNextPage: false,
        totalCount: countData.comments?.summary?.total_count,
        countOnly: true,
      };
    } catch {
      // Even count fails — re-throw original error
      throw error;
    }
  }
}

/**
 * Test comments on ad posts.
 * Strategy:
 * 1. If --post is provided, fetch comments directly for that post ID
 * 2. Otherwise, discover posts from ads, get page tokens, then fetch comments
 */
async function testComments(
  client: ReturnType<typeof createFacebookClient>,
  accountId: string,
  limit: number,
  specificPostId: string | null,
): Promise<TestResult> {
  // Step 1: Get page tokens (initial set from /me/accounts)
  console.log("  Fetching page tokens...");
  let pageTokens = await getPageTokens(client);
  console.log(
    `  Found ${pageTokens.size} pages: ${[...pageTokens.values()].map((p) => p.name).join(", ")}`,
  );

  if (specificPostId) {
    // Direct post ID provided
    const pageId = specificPostId.split("_")[0];
    const pageInfo = pageTokens.get(pageId);
    if (!pageInfo) {
      return {
        endpoint: `/${specificPostId}/comments`,
        durationMs: 0,
        status: "error",
        rawData: {
          error: `No page token for page ${pageId}. Available pages: ${[...pageTokens.keys()].join(", ")}`,
        },
        error: `No page token for page ${pageId}`,
      };
    }

    console.log(`  Fetching comments for post ${specificPostId} (page: ${pageInfo.name})...`);
    const result = await fetchPostComments(pageInfo.token, specificPostId, limit);
    if (result.countOnly) {
      console.log(
        `  → ${result.totalCount ?? 0} comments (COUNT ONLY — needs pages_read_user_content)`,
      );
    } else {
      console.log(
        `  → ${result.comments.length} comments${result.totalCount ? ` (${result.totalCount} total)` : ""}`,
      );
    }
    return {
      endpoint: `/${specificPostId}/comments`,
      durationMs: 0,
      status: "ok",
      dataCount: result.countOnly ? (result.totalCount ?? 0) : result.comments.length,
      rawData: {
        postId: specificPostId,
        pageName: pageInfo.name,
        totalCount: result.totalCount,
        hasNextPage: result.hasNextPage,
        countOnly: result.countOnly || false,
        comments: result.comments,
        ...(result.countOnly
          ? { note: "pages_read_user_content permission required to read comment content" }
          : {}),
      },
      hasNextPage: result.hasNextPage,
    };
  }

  // Step 2: Discover posts from ads
  console.log(`  Discovering ad posts from ${normalizeAccountId(accountId)}...`);
  const adPosts = await discoverAdPosts(client, accountId, limit);
  console.log(`  Found ${adPosts.length} unique posts from ${limit} ads`);

  if (adPosts.length === 0) {
    return {
      endpoint: `/${normalizeAccountId(accountId)}/ads → comments`,
      durationMs: 0,
      status: "ok",
      dataCount: 0,
      rawData: { message: "No ads with effective_object_story_id found" },
    };
  }

  // Step 2b: Try to resolve page tokens for pages not in /me/accounts (BM-managed)
  const missingPageIds = [...new Set(adPosts.map((p) => p.pageId))].filter(
    (id) => !pageTokens.has(id),
  );
  if (missingPageIds.length > 0) {
    console.log(`  Trying BM page token lookup for ${missingPageIds.length} missing pages...`);
    pageTokens = await getPageTokens(client, missingPageIds);
    console.log(`  After BM lookup: ${pageTokens.size} pages`);
  }

  // Step 3: Fetch comments for each post (up to 5 posts to avoid rate limits)
  const maxPosts = Math.min(adPosts.length, 5);
  const allResults: Array<{
    postId: string;
    adId: string;
    adName: string;
    pageName: string;
    commentCount: number;
    totalCount?: number;
    hasNextPage: boolean;
    comments: Array<Record<string, unknown>>;
    error?: string;
    countOnly?: boolean;
  }> = [];

  let totalComments = 0;

  for (let i = 0; i < maxPosts; i++) {
    const post = adPosts[i];
    const pageInfo = pageTokens.get(post.pageId);

    if (!pageInfo) {
      // Last resort: try with user token directly
      console.log(
        `  [${i + 1}/${maxPosts}] No page token for page ${post.pageId}, trying user token...`,
      );
      try {
        const result = await fetchPostComments(
          client.get.bind(client) ? "" : "",
          post.postId,
          limit,
        );
        // If we get here with empty string token, it won't work. Use the original client instead:
        const userResult = await (async () => {
          const fields = "id,message,from,created_time,like_count,comment_count,attachment,parent";
          const ep = `/${post.postId}/comments?fields=${fields}&limit=${limit}&filter=toplevel&order=reverse_chronological&summary=true`;
          const data = await client.get<
            FacebookPaginatedResponse<Record<string, unknown>> & {
              summary?: { total_count: number };
            }
          >(ep);
          return {
            comments: data.data,
            hasNextPage: !!data.paging?.next,
            totalCount: data.summary?.total_count,
          };
        })();
        totalComments += userResult.comments.length;
        allResults.push({
          postId: post.postId,
          adId: post.adId,
          adName: post.adName,
          pageName: `(user token, page ${post.pageId})`,
          commentCount: userResult.comments.length,
          totalCount: userResult.totalCount,
          hasNextPage: userResult.hasNextPage,
          comments: userResult.comments,
        });
        console.log(
          `    → ${userResult.comments.length} comments (user token)${userResult.totalCount ? ` (${userResult.totalCount} total)` : ""}`,
        );
        continue;
      } catch (error) {
        const errMsg =
          error instanceof FacebookApiError
            ? `[${error.error.code}] ${error.error.message}`
            : error instanceof Error
              ? error.message
              : String(error);
        console.log(`    → user token also failed: ${errMsg}`);
        allResults.push({
          postId: post.postId,
          adId: post.adId,
          adName: post.adName,
          pageName: `(unknown page ${post.pageId})`,
          commentCount: 0,
          hasNextPage: false,
          comments: [],
          error: `No page token + user token failed: ${errMsg}`,
        });
        continue;
      }
    }

    try {
      console.log(
        `  [${i + 1}/${maxPosts}] Fetching comments for post ${post.postId} (${pageInfo.name})...`,
      );
      const result = await fetchPostComments(pageInfo.token, post.postId, limit);
      totalComments += result.countOnly ? (result.totalCount ?? 0) : result.comments.length;
      allResults.push({
        postId: post.postId,
        adId: post.adId,
        adName: post.adName,
        pageName: pageInfo.name,
        commentCount: result.countOnly ? (result.totalCount ?? 0) : result.comments.length,
        totalCount: result.totalCount,
        hasNextPage: result.hasNextPage,
        comments: result.comments,
        countOnly: result.countOnly,
      });
      if (result.countOnly) {
        console.log(
          `    → ${result.totalCount ?? 0} comments (COUNT ONLY — needs pages_read_user_content for full read)`,
        );
      } else {
        console.log(
          `    → ${result.comments.length} comments${result.totalCount ? ` (${result.totalCount} total)` : ""}`,
        );
      }
    } catch (error) {
      const errMsg =
        error instanceof FacebookApiError
          ? `[${error.error.code}] ${error.error.message}`
          : error instanceof Error
            ? error.message
            : String(error);
      console.log(`    → ERROR: ${errMsg}`);
      allResults.push({
        postId: post.postId,
        adId: post.adId,
        adName: post.adName,
        pageName: pageInfo.name,
        commentCount: 0,
        hasNextPage: false,
        comments: [],
        error: errMsg,
      });
    }
  }

  return {
    endpoint: `/${normalizeAccountId(accountId)}/ads → effective_object_story_id → /comments`,
    durationMs: 0,
    status: "ok",
    dataCount: totalComments,
    rawData: {
      summary: {
        postsChecked: maxPosts,
        totalPostsAvailable: adPosts.length,
        totalComments,
        pagesAvailable: pageTokens.size,
      },
      posts: allResults,
    },
  };
}

// ============================================================
// SUMMARY
// ============================================================

function writeSummary(
  log: LogWriter | null,
  results: Array<{ name: string; result: TestResult }>,
  startTime: number,
) {
  const totalDuration = Date.now() - startTime;
  const ok = results.filter((r) => r.result.status === "ok").length;
  const errors = results.filter((r) => r.result.status === "error").length;

  printHeader("SUMMARY");
  printKV({
    "Total time": `${(totalDuration / 1000).toFixed(1)}s`,
    Tests: results.length,
    Passed: ok,
    Failed: errors,
  });
  console.log("");

  for (const { name, result } of results) {
    const icon = result.status === "ok" ? "OK  " : "FAIL";
    const count = result.dataCount !== undefined ? ` (${result.dataCount} items)` : "";
    const err = result.error ? ` - ${result.error}` : "";
    console.log(`  [${icon}] ${name}: ${result.durationMs}ms${count}${err}`);
  }

  // Log
  log?.h2("Summary");
  log?.kv({
    "Total duration": `${totalDuration}ms (${(totalDuration / 1000).toFixed(1)}s)`,
    Tests: results.length,
    Passed: ok,
    Failed: errors,
  });
  log?.table(
    ["Test", "Status", "Duration", "Items", "Error"],
    results.map(({ name, result }) => [
      name,
      result.status.toUpperCase(),
      `${result.durationMs}ms`,
      String(result.dataCount ?? "-"),
      result.error || "-",
    ]),
  );
}

// ============================================================
// MAIN
// ============================================================

async function main() {
  const config = parseArgs();
  const totalStart = Date.now();
  const results: Array<{ name: string; result: TestResult }> = [];

  // Header
  printHeader("FACEBOOK API TEST BENCH");

  // Resolve token
  const accessToken = await resolveAccessToken(config);
  console.log(`  Token: ${accessToken.slice(0, 10)}...${accessToken.slice(-5)}`);

  // Show config
  printKV({
    Test: config.test,
    Account: config.account ?? "(none)",
    Days: config.days,
    Limit: config.limit,
    "API Version": FACEBOOK_API_VERSION,
  });

  // Create client
  const client = createFacebookClient(accessToken);

  // Create log writer
  const log = config.noLog ? null : new LogWriter(config.test, config.account);

  log?.h1("Facebook API Test Bench");
  log?.kv({
    "Run date": new Date().toISOString(),
    Test: config.test,
    Account: config.account ?? "(none)",
    Days: config.days,
    Limit: config.limit,
    "API Version": FACEBOOK_API_VERSION,
    "Token source": config.token ? "flag" : config.fromDb ? `DB (${config.fromDb})` : "env",
  });
  log?.hr();

  // Validate ad account requirement
  const noAccountNeeded = ["me", "accounts", "single-campaign", "single-ad", "adsets-by-campaign"];
  // comments with --post doesn't need an account
  if (config.test === "comments" && config.postId) {
    // OK — direct post ID mode
  } else if (!noAccountNeeded.includes(config.test) && !config.account) {
    console.error("\n  ERROR: This test requires an ad account ID.");
    console.error("  Use --account act_XXXXXXX or set FACEBOOK_TEST_AD_ACCOUNT_ID in .env.local");
    process.exit(1);
  }

  // For full mode, also need account
  if (config.test === "full" && !config.account) {
    console.error("\n  ERROR: --test full requires an ad account ID.");
    console.error("  Use --account act_XXXXXXX or set FACEBOOK_TEST_AD_ACCOUNT_ID in .env.local");
    process.exit(1);
  }

  // Determine which tests to run
  const testsToRun: TestCommand[] =
    config.test === "full"
      ? ["me", "accounts", "campaigns", "adsets", "ads", "insights", "creatives"]
      : [config.test];

  // Execute tests
  for (const testName of testsToRun) {
    let result: TestResult;

    switch (testName) {
      case "me":
        result = await runTest("GET /me", () => testMe(client), log, config.verbose);
        break;

      case "accounts":
        result = await runTest(
          "GET /me/adaccounts",
          () => testAccounts(client, config.limit),
          log,
          config.verbose,
        );
        break;

      case "campaigns":
        result = await runTest(
          `GET /${normalizeAccountId(config.account!)}/campaigns`,
          () => testCampaigns(client, config.account!, config.limit),
          log,
          config.verbose,
        );
        break;

      case "adsets":
        result = await runTest(
          `GET /${normalizeAccountId(config.account!)}/adsets`,
          () => testAdSets(client, config.account!, config.limit),
          log,
          config.verbose,
        );
        break;

      case "ads":
        result = await runTest(
          `GET /${normalizeAccountId(config.account!)}/ads`,
          () => testAds(client, config.account!, config.limit),
          log,
          config.verbose,
        );
        break;

      case "insights":
        result = await runTest(
          `GET /${normalizeAccountId(config.account!)}/insights (${config.days} days)`,
          () => testInsights(client, config.account!, config.days, config.limit),
          log,
          config.verbose,
        );
        break;

      case "creatives":
        result = await runTest(
          `GET /${normalizeAccountId(config.account!)}/adcreatives`,
          () => testCreatives(client, config.account!, config.limit),
          log,
          config.verbose,
        );
        break;

      case "single-campaign":
        if (!config.campaignId) {
          console.error("  ERROR: --campaign <id> is required for single-campaign test");
          process.exit(1);
        }
        result = await runTest(
          `GET /${config.campaignId}`,
          () => testSingleCampaign(client, config.campaignId!),
          log,
          config.verbose,
        );
        break;

      case "single-ad":
        if (!config.adId) {
          console.error("  ERROR: --ad <id> is required for single-ad test");
          process.exit(1);
        }
        result = await runTest(
          `GET /${config.adId}`,
          () => testSingleAd(client, config.adId!),
          log,
          config.verbose,
        );
        break;

      case "insights-phase2":
        result = await runTest(
          `GET /${normalizeAccountId(config.account!)}/insights [PHASE2 ALL FIELDS] (${config.days} days)`,
          () => testInsightsPhase2(client, config.account!, config.days, config.limit),
          log,
          config.verbose,
        );
        break;

      case "insights-breakdown": {
        const breakdown = config.breakdown || "age";
        result = await runTest(
          `GET /${normalizeAccountId(config.account!)}/insights [breakdown=${breakdown}] (${config.days} days)`,
          () =>
            testInsightsBreakdown(client, config.account!, config.days, config.limit, breakdown),
          log,
          config.verbose,
        );
        break;
      }

      case "adsets-by-campaign":
        if (!config.campaignId) {
          console.error("  ERROR: --campaign <id> is required for adsets-by-campaign test");
          process.exit(1);
        }
        result = await runTest(
          `GET /${config.campaignId}?fields=adsets{...}`,
          () => testAdSetsByCampaign(client, config.campaignId!),
          log,
          config.verbose,
        );
        break;

      case "comments":
        result = await runTest(
          config.postId
            ? `GET /${config.postId}/comments`
            : `GET /${normalizeAccountId(config.account!)}/ads → comments`,
          () => testComments(client, config.account!, config.limit, config.postId),
          log,
          config.verbose,
        );
        break;

      default:
        continue;
    }

    results.push({ name: testName, result });
  }

  // Summary
  writeSummary(log, results, totalStart);
  log?.flush();
  if (log) console.log(`\n  Log: ${log.filePath}`);
}

main().catch((e) => {
  console.error("\nFATAL ERROR:", e.message);
  if (e.cause) console.error("Cause:", e.cause);
  process.exit(1);
});
