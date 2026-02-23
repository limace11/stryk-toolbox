import { config } from "dotenv";
config({ path: ".env.local" });

import { processAssetTask } from "../src/trigger/process-asset";

const assetIds = [
  "gumhrtck5ib518bwuyjecs73",
  "ev5wnmvb2qq16h15oa3skhdp",
  "k9vj7le7z15tgh1dkab2eify",
  "i7s0320dvjzl7qk8ie3vlmp0",
  "y320s6ffdrh9s3gn4b27uacy",
  "hg75h9b245hx4smwymsxtv9e",
  "ck4e7ufkos44ueoy35art9d8",
  "dg8mp5qtdw3b9v0px1khcww5",
  "myi7ul685m0ny1s23mgl08jt",
  "hl2f1imjkh0p5ahayme43cay",
  "ofkljcz4lnisrwqf3vz93vje",
  "q3klnp1er7p3ijqwcd1zc8xg",
  "d1y7s6tg4s018s8yt58r6xm4",
  "sxt7tn323gx4e9w0jic50orw",
  "am0os0otehqctixwc5h96a97",
  "ctjmraa7qon1dmn1ayb0qfi5",
  "ybisynpz4ptct02hoa7rqozu",
  "njdkav8tuxxeir7uttu6f9vf",
  "xfo9hjd128ac0had20wwv9l3",
  "lri0tp43o9x4qh2uc4t6zl18",
  "t8z1ytozrgaydqu64nbp0cga",
  "xjbw9xyuymcnsnssm9xk7lzl",
  "pg034s3qosyw9171ap6qgek5",
  "ok0rj71s7mtt3higwb86np6u",
  "ssl1u7wo850omj6b5925om1q",
  "lq1z5fntw777szmns77qgq38",
  "vo5a4q8dcynkv4v8musy6gyc",
  "dwarwm5yu7orit6d62swdn4b",
  "ygpww1i3y2a2x968seonzw4a",
  "quv1mh4a9nt4tm5lau8uaczq",
  "iwnqdplrgomjc5fv68kh24o7",
  "goktryf5vbrlgebt2qqz43c9",
  "eiirmgtvrqcqh65wfcnszqm3",
  "dw7ehwsqd77uslk36gnfjd0y",
  "m7et2uccs0x2qkkb47v3jxio",
  "ap509b7javb3ffa934sgtw1q",
  "agnekzuqelz5yc6qeutssbwt",
  "z3o9pxaor01rclgx8krnhq03",
  "utiq7jpak7jgnoknkq9dk5gv",
  "cnyt9jpr4cd4ya3yow1z7dsd",
  "pp7porakgt2p4j4vajwo4nec",
  "rkn5rfd2r1eahyc1lvnffpb8",
  "ix3fy0e5zeqf8mla92q64tyc",
  "jcrpyz3nm2fpgztns1xcsf1b",
  "tki5951rgf7aj6qndkaklpmn",
  "br18supjmsa8n6ezsjfa2s5k",
  "qlwniw5k3i5lus6he8i03u5e",
  "oqwgumt3cnujpcvu9sohoau1",
  "umhze1jnn6rl7w04303rf3sl",
  "sw6j1okbkulxlukxse3p4ly0",
];

async function main() {
  console.log(`Batch triggering ${assetIds.length} process-asset tasks...`);

  const result = await processAssetTask.batchTrigger(
    assetIds.map((id) => ({ payload: { assetId: id } })),
  );

  console.log("Batch trigger result:", JSON.stringify(result, null, 2).substring(0, 500));
}

main().catch(console.error);
