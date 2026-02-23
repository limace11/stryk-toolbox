import { execSync } from "child_process";
import { config } from "dotenv";

// Load .env.local (Next.js convention) — on Vercel, env vars are injected directly
config({ path: ".env.local" });

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("DATABASE_URL is not set");
    process.exit(1);
  }

  console.log("Running drizzle-kit migrate...");
  try {
    execSync("npx drizzle-kit migrate", { stdio: "inherit" });
    console.log("Migrations applied successfully!");
  } catch {
    console.error("Migration failed");
    process.exit(1);
  }

  console.log("Seeding prompts (new entries only)...");
  try {
    execSync("npx tsx scripts/seed-prompts.ts", { stdio: "inherit" });
    console.log("Prompts seeded successfully!");
  } catch {
    // Non-fatal: app works without seeds (tools use toolName as fallback)
    console.warn("Prompt seeding failed (non-fatal, continuing build)");
  }

  console.log("All done!");
}

main();
