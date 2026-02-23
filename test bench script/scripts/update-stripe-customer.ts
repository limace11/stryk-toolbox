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
  const [result] = await db
    .update(users)
    .set({ stripeCustomerId: "cus_XXXXXXXXXXXXXX" })
    .where(eq(users.email, "test@example.com"))
    .returning({
      email: users.email,
      stripeCustomerId: users.stripeCustomerId,
    });

  console.log("Updated:", result.email, "→", result.stripeCustomerId);
}

main()
  .catch((e) => {
    console.error("Error:", e.message);
    process.exit(1);
  })
  .finally(() => pool.end());
