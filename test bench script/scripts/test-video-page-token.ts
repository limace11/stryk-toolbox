import { config } from "dotenv";
config({ path: ".env.local" });

import { safeDecrypt } from "../src/lib/security/token-cipher";

async function main() {
  const dbUrl = process.env.DATABASE_URL!;
  const { Pool } = await import("pg");
  const schema = new URL(dbUrl).searchParams.get("schema") || "public";
  const pool = new Pool({ connectionString: dbUrl.split("?")[0] });
  await pool.query(`SET search_path TO ${schema}`);

  // Get user token
  const res = await pool.query(`SELECT "accessToken" FROM facebook_integrations LIMIT 1`);
  const userToken = safeDecrypt(res.rows[0].accessToken);

  // Step 1: Get all page tokens
  console.log("=== STEP 1: Get Page Tokens via /me/accounts ===");
  const pagesUrl = `https://graph.facebook.com/v24.0/me/accounts?fields=id,name,access_token&limit=100`;
  const pagesRes = await fetch(pagesUrl, { headers: { Authorization: `Bearer ${userToken}` } });
  const pagesJson = (await pagesRes.json()) as any;

  if (pagesJson.error) {
    console.log(`ERROR: ${pagesJson.error.code} - ${pagesJson.error.message}`);
    await pool.end();
    return;
  }

  const pages = pagesJson.data || [];
  console.log(`  Found ${pages.length} pages:`);
  for (const page of pages) {
    console.log(`    - ${page.id}: ${page.name}`);
  }

  if (pages.length === 0) {
    console.log("  No pages found — cannot get page tokens");
    await pool.end();
    return;
  }

  // Step 2: Get page_id from creatives that have failing videos
  console.log("\n=== STEP 2: Get page_ids from creatives with failing videos ===");
  const failingVideos = await pool.query(`
    SELECT ca.video_id, ca.id as asset_id, ac.page_id, ac.name as creative_name
    FROM creative_assets ca
    JOIN ad_creatives ac ON ac.id = ca.creative_id
    JOIN creative_analyses an ON an.id = ca.analysis_id
    WHERE ca.asset_type = 'VIDEO'
      AND an.status = 'ERROR'
      AND an.error LIKE '%No video source%'
    LIMIT 10
  `);

  console.log(`  Found ${failingVideos.rows.length} failing video assets:`);
  const pageIdSet = new Set<string>();
  for (const row of failingVideos.rows) {
    console.log(
      `    Video ${row.video_id} | page_id=${row.page_id || "NULL"} | creative="${row.creative_name}"`,
    );
    if (row.page_id) pageIdSet.add(row.page_id);
  }

  // Step 3: Match pages to page_ids
  console.log("\n=== STEP 3: Match pages to failing video page_ids ===");
  const pageTokenMap = new Map<string, string>();
  for (const page of pages) {
    pageTokenMap.set(page.id, page.access_token);
  }

  for (const pageId of pageIdSet) {
    const hasToken = pageTokenMap.has(pageId);
    console.log(
      `  Page ${pageId}: ${hasToken ? "TOKEN AVAILABLE" : "NO TOKEN (not in /me/accounts)"}`,
    );
  }

  // Step 4: Try accessing video source with page token
  console.log("\n=== STEP 4: Access video source with page token ===");
  const testVideoIds = failingVideos.rows
    .slice(0, 3)
    .map((r: any) => ({ videoId: r.video_id, pageId: r.page_id }));

  for (const { videoId, pageId } of testVideoIds) {
    if (!pageId || !pageTokenMap.has(pageId)) {
      console.log(`  Video ${videoId}: No page token for page ${pageId}`);
      continue;
    }

    const pageToken = pageTokenMap.get(pageId)!;
    const url = `https://graph.facebook.com/v24.0/${videoId}?fields=source,id,length,title`;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${pageToken}` } });
    const j = (await r.json()) as any;

    if (j.error) {
      console.log(`  Video ${videoId}: ERROR ${j.error.code} - ${j.error.message}`);
    } else {
      console.log(
        `  Video ${videoId}: source=${j.source ? "YES (" + j.source.substring(0, 80) + "...)" : "NO/NULL"} | length=${j.length}`,
      );
    }
  }

  // Step 5: Also try user token with /me/advideos (different from /act_{id}/advideos)
  console.log("\n=== STEP 5: Try /me/advideos (user-level, not account-level) ===");
  const testVid = testVideoIds[0]?.videoId;
  if (testVid) {
    // Try direct with each page token
    for (const page of pages.slice(0, 3)) {
      const url = `https://graph.facebook.com/v24.0/${page.id}/videos?fields=id,source,length&limit=5`;
      const r = await fetch(url, { headers: { Authorization: `Bearer ${page.access_token}` } });
      const j = (await r.json()) as any;
      const count = j.data?.length ?? 0;
      const hasTarget = j.data?.some((v: any) => v.id === testVid);
      console.log(
        `  Page ${page.id} (${page.name}): ${count} videos | target ${testVid} found: ${hasTarget ? "YES" : "NO"}`,
      );
    }
  }

  await pool.end();
}

main().catch(console.error);
