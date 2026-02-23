/**
 * Backfill language + hookConcept on existing creative_analyses.
 *
 * - Videos (hookText/videoTranscript exists): classify language + hookConcept via LLM
 * - Images (detectedText exists, no hookText): classify language only via LLM
 * - Idempotent: skips rows where language is already filled
 * - Groups similar hooks to minimize LLM calls
 *
 * Usage: pnpm tsx scripts/backfill-hook-intelligence.ts
 */

import { config } from "dotenv";
config({ path: ".env.local" });

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { generateObject } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { z } from "zod";
import { eq, and, isNull, isNotNull, or } from "drizzle-orm";
import { creativeAnalyses } from "../src/lib/db/schema";

const schemaName = process.env.DATABASE_URL?.match(/[?&]schema=([a-zA-Z_]\w*)/)?.[1];
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ...(schemaName ? { options: `-c search_path="${schemaName}"` } : {}),
});
const db = drizzle(pool);

const openrouter = createOpenRouter({ apiKey: process.env.OPENROUTER_API_KEY! });
const MODEL = "google/gemini-2.0-flash-001";

function groupByHookPrefix<T extends { id: string; hookText: string | null }>(
  rows: T[],
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = (row.hookText ?? "").slice(0, 40).trim().toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return groups;
}

async function main() {
  // 1. Fetch all analyses where status = 'DONE' AND language IS NULL
  const rows = await db
    .select()
    .from(creativeAnalyses)
    .where(and(eq(creativeAnalyses.status, "DONE"), isNull(creativeAnalyses.language)));

  console.log(`Found ${rows.length} analyses to backfill`);

  if (rows.length === 0) {
    console.log("Nothing to do.");
    return;
  }

  // 2. Split into videos and images
  const videos = rows.filter((r) => r.hookText !== null || r.videoTranscript !== null);
  const images = rows.filter((r) => r.hookText === null && r.videoTranscript === null);

  console.log(`  ${videos.length} videos (hookText or videoTranscript)`);
  console.log(`  ${images.length} images`);

  let videoClassified = 0;
  let videoGroups = 0;
  let imageClassified = 0;
  let skipped = 0;

  // 3. Process videos — group by similar hookText prefix
  const groups = groupByHookPrefix(videos);
  console.log(`\nProcessing ${groups.size} video groups...`);

  for (const [prefix, groupRows] of groups) {
    videoGroups++;
    const representative = groupRows[0];
    const hookText = representative.hookText ?? "";
    const hookVisual = representative.hookVisual ?? "";
    const transcript = representative.videoTranscript ?? "";

    try {
      const { object } = await generateObject({
        model: openrouter(MODEL),
        schema: z.object({
          language: z.string().nullable().describe("ISO 639-1 language code"),
          hookConcept: z
            .string()
            .nullable()
            .describe("Normalized lowercase_snake_case hook concept slug"),
        }),
        prompt: `Classify this video ad hook.

1. language: ISO 639-1 code of the primary language spoken/written (e.g. "fr", "es", "en", "de"). null if undetermined.
2. hookConcept: A normalized lowercase_snake_case semantic slug capturing the specific hook idea.
   Same concept across languages/variants MUST produce the same slug.
   Examples: "urgence_aide_isolation", "ugc_temoignage_3_facons_litiere", "stat_choc_question_rhetorique", "storytelling_rats_livre_enfant", "comparatif_avant_apres_litiere"

Hook text: "${hookText}"
Hook visual: "${hookVisual}"
Transcript (first 500 chars): "${transcript.slice(0, 500)}"`,
      });

      // Apply result to ALL rows in the group
      for (const row of groupRows) {
        await db
          .update(creativeAnalyses)
          .set({
            language: object.language,
            hookConcept: object.hookConcept,
            updatedAt: new Date(),
          })
          .where(eq(creativeAnalyses.id, row.id));
        videoClassified++;
      }

      console.log(
        `  [video] group "${prefix.slice(0, 30)}..." (${groupRows.length} rows) → lang=${object.language}, hook=${object.hookConcept}`,
      );
    } catch (err: any) {
      console.error(
        `  [video] ERROR group "${prefix.slice(0, 30)}..." (${groupRows.length} rows): ${err.message}`,
      );
    }

    await new Promise((r) => setTimeout(r, 200));
  }

  // 4. Process images — language only
  console.log(`\nProcessing ${images.length} images...`);

  for (const row of images) {
    const detectedText = row.detectedText ?? "";
    const imageDescription = row.imageDescription ?? "";

    // Skip images with no text and no description
    if (!detectedText && !imageDescription) {
      skipped++;
      continue;
    }

    try {
      const { object } = await generateObject({
        model: openrouter(MODEL),
        schema: z.object({
          language: z.string().nullable().describe("ISO 639-1 language code"),
        }),
        prompt: `Detect the language of this ad image text. Return the ISO 639-1 code (e.g. "fr", "es", "en"). null if no text or undetermined.

Detected text: "${detectedText}"
Image description: "${imageDescription}"`,
      });

      await db
        .update(creativeAnalyses)
        .set({
          language: object.language,
          updatedAt: new Date(),
        })
        .where(eq(creativeAnalyses.id, row.id));

      imageClassified++;
      console.log(`  [image] ${row.id} → lang=${object.language}`);
    } catch (err: any) {
      console.error(`  [image] ERROR ${row.id}: ${err.message}`);
    }

    await new Promise((r) => setTimeout(r, 200));
  }

  // 5. Summary
  console.log(
    `\nBackfill complete: ${videoClassified} videos classified (${videoGroups} groups), ${imageClassified} images classified, ${skipped} skipped`,
  );
}

main()
  .catch((e) => {
    console.error("Error:", e.message);
    process.exit(1);
  })
  .finally(async () => {
    await pool.end();
  });
