import { config } from "dotenv";
config({ path: ".env.local" });

import { safeDecrypt } from "../src/lib/security/token-cipher";

async function main() {
  const dbUrl = process.env.DATABASE_URL!;
  const { Pool } = await import("pg");
  const schema = new URL(dbUrl).searchParams.get("schema") || "public";
  const pool = new Pool({ connectionString: dbUrl.split("?")[0] });
  await pool.query(`SET search_path TO ${schema}`);

  // Get encrypted token and decrypt with safeDecrypt
  const res = await pool.query(`SELECT "accessToken" FROM facebook_integrations LIMIT 1`);
  const token = safeDecrypt(res.rows[0].accessToken);

  const videoIds = ["1111111111111111", "2222222222222222", "3333333333333333"];
  const actId = "XXXXXXXXXXXXXXXXX";

  console.log("=== TEST 1: /advideos with filtering (what process-asset does) ===");
  for (const vid of videoIds) {
    const filtering = JSON.stringify([{ field: "id", operator: "IN", value: [vid] }]);
    const url = `https://graph.facebook.com/v24.0/act_${actId}/advideos?fields=id,source,length,picture,title,status&filtering=${encodeURIComponent(filtering)}`;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const j = (await r.json()) as any;
    if (j.data && j.data.length > 0) {
      const v = j.data[0];
      console.log(
        `  Video ${vid}: FOUND | source=${v.source ? "YES (" + v.source.substring(0, 60) + "...)" : "NO/NULL"} | length=${v.length} | title=${v.title} | status=${v.status}`,
      );
    } else {
      console.log(`  Video ${vid}: NOT FOUND in advideos (empty data array)`);
    }
  }

  console.log("\n=== TEST 2: Direct /{videoId}?fields=source (gotcha #13) ===");
  for (const vid of videoIds) {
    const url = `https://graph.facebook.com/v24.0/${vid}?fields=source,id,length,title,status`;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const j = (await r.json()) as any;
    if (j.error) {
      console.log(`  Video ${vid}: ERROR ${j.error.code} - ${j.error.message}`);
    } else {
      console.log(
        `  Video ${vid}: source=${j.source ? "YES" : "NO/NULL"} | length=${j.length} | title=${j.title} | status=${j.status}`,
      );
    }
  }

  console.log("\n=== TEST 3: Just metadata (id, title, created_time) ===");
  for (const vid of videoIds) {
    const url = `https://graph.facebook.com/v24.0/${vid}?fields=id,title,created_time,updated_time,length`;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const j = (await r.json()) as any;
    if (j.error) {
      console.log(`  Video ${vid}: ERROR ${j.error.code} - ${j.error.message}`);
    } else {
      console.log(
        `  Video ${vid}: title="${j.title}" | created=${j.created_time} | length=${j.length}`,
      );
    }
  }

  console.log("\n=== TEST 4: /advideos WITHOUT filtering (list all, check count) ===");
  const url4 = `https://graph.facebook.com/v24.0/act_${actId}/advideos?fields=id&limit=500`;
  const r4 = await fetch(url4, { headers: { Authorization: `Bearer ${token}` } });
  const j4 = (await r4.json()) as any;
  const allVideoIds = new Set((j4.data || []).map((v: any) => v.id));
  console.log(`  Total advideos in account: ${allVideoIds.size}`);
  for (const vid of videoIds) {
    console.log(`  Video ${vid} in advideos list: ${allVideoIds.has(vid) ? "YES" : "NO"}`);
  }

  console.log("\n=== TEST 5: /advideos full list with source field ===");
  const url5 = `https://graph.facebook.com/v24.0/act_${actId}/advideos?fields=id,source,length&limit=1000`;
  const r5 = await fetch(url5, { headers: { Authorization: `Bearer ${token}` } });
  const j5 = (await r5.json()) as any;
  const videoMap = new Map<string, any>();
  for (const v of j5.data || []) {
    videoMap.set(v.id, v);
  }
  console.log(
    `  Total with source field: ${[...videoMap.values()].filter((v) => v.source).length} / ${videoMap.size}`,
  );
  for (const vid of videoIds) {
    const v = videoMap.get(vid);
    if (v) {
      console.log(
        `  Video ${vid}: source=${v.source ? "YES (" + v.source.substring(0, 60) + "...)" : "NO/NULL"} | length=${v.length}`,
      );
    } else {
      console.log(`  Video ${vid}: NOT in full list`);
    }
  }

  // Summary: count how many of our test videos are truly unreachable
  console.log("\n=== SUMMARY ===");
  let reachable = 0;
  let unreachable = 0;
  for (const vid of videoIds) {
    const inList = allVideoIds.has(vid);
    const hasSource = videoMap.get(vid)?.source;
    if (inList && hasSource) {
      console.log(`  Video ${vid}: REACHABLE (in list + has source)`);
      reachable++;
    } else if (inList && !hasSource) {
      console.log(`  Video ${vid}: IN LIST but NO SOURCE`);
      unreachable++;
    } else {
      console.log(`  Video ${vid}: NOT IN LIST (deleted/archived)`);
      unreachable++;
    }
  }
  console.log(`  Reachable: ${reachable} / ${videoIds.length}`);
  console.log(`  Unreachable: ${unreachable} / ${videoIds.length}`);

  await pool.end();
}

main().catch(console.error);
