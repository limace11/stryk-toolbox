/**
 * Set a user as admin
 * Usage: pnpm tsx scripts/set-admin.ts admin@stryk.io
 */

import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { eq } from "drizzle-orm";
import { users } from "../src/lib/db/schema";

const schemaName = process.env.DATABASE_URL?.match(/[?&]schema=([a-zA-Z_]\w*)/)?.[1];
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ...(schemaName ? { options: `-c search_path="${schemaName}"` } : {}),
});
const db = drizzle(pool);

async function main() {
  const email = process.argv[2];

  if (!email) {
    console.error("Usage: pnpm tsx scripts/set-admin.ts <email>");
    process.exit(1);
  }

  const [user] = await db
    .update(users)
    .set({ isAdmin: true, role: "admin" })
    .where(eq(users.email, email))
    .returning();

  if (!user) {
    console.error(`User ${email} not found`);
    process.exit(1);
  }

  console.log(`User ${user.email} is now an admin`);
}

main()
  .catch((e) => {
    console.error("Error:", e.message);
    process.exit(1);
  })
  .finally(async () => {
    await pool.end();
  });
