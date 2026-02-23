/**
 * Backfill workspaces for existing users.
 *
 * For each user without a membership:
 * 1. Creates an organization (workspace)
 * 2. Creates a member row (role: "owner")
 * 3. Backfills workspace_id on facebook_integrations, facebook_ad_accounts,
 *    ad_account_groups, chat_conversations, creative_scripts, usage_logs
 * 4. Updates subscriptions.reference_id from userId to organizationId
 * 5. Updates Stripe subscription metadata (if STRIPE_SECRET_KEY is set)
 * 6. Sets users.default_workspace_id
 *
 * Usage:
 *   pnpm migrate:workspaces            # Run migration
 *   pnpm migrate:workspaces --dry-run  # Preview changes without applying
 */

import { config } from "dotenv";
config({ path: ".env.local" });

import { Pool } from "pg";
import { createId } from "@paralleldrive/cuid2";
import Stripe from "stripe";

// ---------------------------------------------------------------------------
// DB setup (standalone script pattern)
// ---------------------------------------------------------------------------

const rawUrl = process.env.DATABASE_URL;
if (!rawUrl) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}

const schemaName = rawUrl.match(/[?&]schema=([a-zA-Z_]\w*)/)?.[1];
// Strip schema param from URL (Neon pooler rejects it as a startup option)
const cleanUrl = rawUrl
  .replace(/[?&]schema=[a-zA-Z_]\w*/, (m) => (m.startsWith("?") ? "?" : ""))
  .replace(/\?$/, "")
  .replace(/\?&/, "?");
const pool = new Pool({ connectionString: cleanUrl });

const dryRun = process.argv.includes("--dry-run");

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  if (dryRun) {
    console.log("=== DRY RUN MODE — no changes will be applied ===\n");
  }

  // Ensure search_path is set
  if (schemaName) {
    await pool.query(`SET search_path TO "${schemaName}", public`);
  }

  // Stripe client (optional — only for metadata update)
  let stripe: Stripe | null = null;
  if (process.env.STRIPE_SECRET_KEY) {
    stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    console.log("Stripe client initialized (will update subscription metadata)\n");
  } else {
    console.log("STRIPE_SECRET_KEY not set — skipping Stripe metadata updates\n");
  }

  // 1. Fetch all users
  const { rows: allUsers } = await pool.query<{
    id: string;
    name: string;
    email: string;
  }>(`SELECT id, name, email FROM users ORDER BY created_at ASC`);

  console.log(`Found ${allUsers.length} users total\n`);

  // 2. Fetch users who already have memberships (skip them)
  const { rows: existingMembers } = await pool.query<{ user_id: string }>(
    `SELECT DISTINCT user_id FROM members`,
  );
  const usersWithMembership = new Set(existingMembers.map((r) => r.user_id));

  // 3. Fetch existing org slugs for uniqueness check
  const { rows: existingSlugs } = await pool.query<{ slug: string }>(
    `SELECT slug FROM organizations WHERE slug IS NOT NULL`,
  );
  const slugSet = new Set(existingSlugs.map((r) => r.slug));

  // Stats
  let workspacesCreated = 0;
  let totalIntegrations = 0;
  let totalAdAccounts = 0;
  let totalAdAccountGroups = 0;
  let totalConversations = 0;
  let totalCreativeScripts = 0;
  let totalUsageLogs = 0;
  let totalSubscriptions = 0;
  let totalStripeUpdated = 0;
  let skipped = 0;

  for (let i = 0; i < allUsers.length; i++) {
    const user = allUsers[i];
    console.log(`Processing user ${i + 1} of ${allUsers.length}: ${user.name} (${user.email})`);

    // Skip if already has a membership
    if (usersWithMembership.has(user.id)) {
      console.log(`  -> Skipped (already has a membership)\n`);
      skipped++;
      continue;
    }

    // Generate unique slug
    let slug = slugify(user.name || "workspace");
    if (!slug) slug = "workspace";
    if (slugSet.has(slug)) {
      const suffix = createId().slice(0, 6);
      slug = `${slug}-${suffix}`.slice(0, 48);
    }
    slugSet.add(slug);

    const orgId = createId();
    const memberId = createId();
    const orgName = `${user.name}'s Workspace`;
    const now = new Date();

    if (dryRun) {
      console.log(`  -> Would create workspace: "${orgName}" (slug: ${slug}, id: ${orgId})`);
      console.log(`  -> Would create member: owner (id: ${memberId})`);

      // Count records that would be updated
      const counts = await countUserRecords(user.id);
      console.log(`  -> Would update workspace_id on:`);
      console.log(`     facebook_integrations: ${counts.integrations}`);
      console.log(`     facebook_ad_accounts: ${counts.adAccounts}`);
      console.log(`     ad_account_groups: ${counts.adAccountGroups}`);
      console.log(`     chat_conversations: ${counts.conversations}`);
      console.log(`     creative_scripts: ${counts.creativeScripts}`);
      console.log(`     usage_logs: ${counts.usageLogs}`);
      console.log(`  -> Would update subscriptions.reference_id: ${counts.subscriptions}`);
      console.log(`  -> Would set default_workspace_id on user\n`);

      totalIntegrations += counts.integrations;
      totalAdAccounts += counts.adAccounts;
      totalAdAccountGroups += counts.adAccountGroups;
      totalConversations += counts.conversations;
      totalCreativeScripts += counts.creativeScripts;
      totalUsageLogs += counts.usageLogs;
      totalSubscriptions += counts.subscriptions;
      workspacesCreated++;
      continue;
    }

    // Use a transaction per user for atomicity
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      // Set search_path inside the transaction connection
      if (schemaName) {
        await client.query(`SET search_path TO "${schemaName}", public`);
      }

      // Create organization
      await client.query(
        `INSERT INTO organizations (id, name, slug, created_at) VALUES ($1, $2, $3, $4)`,
        [orgId, orgName, slug, now],
      );

      // Create member (owner)
      await client.query(
        `INSERT INTO members (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, $4, $5)`,
        [memberId, orgId, user.id, "owner", now],
      );

      // Backfill workspace_id on facebook_integrations
      const r1 = await client.query(
        `UPDATE facebook_integrations SET workspace_id = $1 WHERE user_id = $2 AND workspace_id IS NULL`,
        [orgId, user.id],
      );
      totalIntegrations += r1.rowCount ?? 0;

      // Backfill workspace_id on facebook_ad_accounts
      const r2 = await client.query(
        `UPDATE facebook_ad_accounts SET workspace_id = $1 WHERE user_id = $2 AND workspace_id IS NULL`,
        [orgId, user.id],
      );
      totalAdAccounts += r2.rowCount ?? 0;

      // Backfill workspace_id on ad_account_groups
      const r3 = await client.query(
        `UPDATE ad_account_groups SET workspace_id = $1 WHERE user_id = $2 AND workspace_id IS NULL`,
        [orgId, user.id],
      );
      totalAdAccountGroups += r3.rowCount ?? 0;

      // Backfill workspace_id on chat_conversations
      const r4 = await client.query(
        `UPDATE chat_conversations SET workspace_id = $1 WHERE user_id = $2 AND workspace_id IS NULL`,
        [orgId, user.id],
      );
      totalConversations += r4.rowCount ?? 0;

      // Backfill workspace_id on creative_scripts
      const r5 = await client.query(
        `UPDATE creative_scripts SET workspace_id = $1 WHERE user_id = $2 AND workspace_id IS NULL`,
        [orgId, user.id],
      );
      totalCreativeScripts += r5.rowCount ?? 0;

      // Backfill workspace_id on usage_logs
      const r6 = await client.query(
        `UPDATE usage_logs SET workspace_id = $1 WHERE user_id = $2 AND workspace_id IS NULL`,
        [orgId, user.id],
      );
      totalUsageLogs += r6.rowCount ?? 0;

      // Update subscriptions.reference_id from userId to organizationId
      const r7 = await client.query(
        `UPDATE subscriptions SET reference_id = $1 WHERE reference_id = $2`,
        [orgId, user.id],
      );
      totalSubscriptions += r7.rowCount ?? 0;

      // Set default_workspace_id on user
      await client.query(`UPDATE users SET default_workspace_id = $1 WHERE id = $2`, [
        orgId,
        user.id,
      ]);

      await client.query("COMMIT");

      console.log(`  -> Created workspace: "${orgName}" (slug: ${slug})`);
      console.log(
        `  -> Updated: ${r1.rowCount ?? 0} integrations, ${r2.rowCount ?? 0} ad accounts, ${r3.rowCount ?? 0} groups, ${r4.rowCount ?? 0} conversations, ${r5.rowCount ?? 0} scripts, ${r6.rowCount ?? 0} usage logs, ${r7.rowCount ?? 0} subscriptions`,
      );

      // Update Stripe subscription metadata (outside transaction — non-critical)
      if (stripe && (r7.rowCount ?? 0) > 0) {
        const { rows: subs } = await pool.query<{
          stripe_subscription_id: string;
        }>(
          `SELECT stripe_subscription_id FROM subscriptions WHERE reference_id = $1 AND stripe_subscription_id IS NOT NULL`,
          [orgId],
        );

        for (const sub of subs) {
          try {
            await stripe.subscriptions.update(sub.stripe_subscription_id, {
              metadata: { organization_id: orgId },
            });
            totalStripeUpdated++;
            console.log(`  -> Updated Stripe subscription ${sub.stripe_subscription_id} metadata`);
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            console.warn(
              `  -> WARNING: Failed to update Stripe sub ${sub.stripe_subscription_id}: ${msg}`,
            );
          }
        }
      }

      workspacesCreated++;
      console.log();
    } catch (err) {
      await client.query("ROLLBACK");
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`  -> ERROR: ${msg} — rolled back\n`);
    } finally {
      client.release();
    }
  }

  // =========================================================================
  // PHASE 2: Backfill workspace_id for users who ALREADY have memberships
  // but still have data rows with workspace_id = NULL
  // (e.g., data created before the workspace migration was deployed)
  // =========================================================================

  console.log("\n" + "=".repeat(60));
  console.log("PHASE 2: Backfill NULL workspace_id for existing members");
  console.log("=".repeat(60) + "\n");

  let phase2Integrations = 0;
  let phase2AdAccounts = 0;
  let phase2AdAccountGroups = 0;
  let phase2Conversations = 0;
  let phase2CreativeScripts = 0;
  let phase2UsageLogs = 0;
  let phase2UsersProcessed = 0;

  // Find all users who have a membership with role=owner
  const { rows: ownedMemberships } = await pool.query<{
    user_id: string;
    organization_id: string;
  }>(`SELECT user_id, organization_id FROM members WHERE role = 'owner'`);

  for (const membership of ownedMemberships) {
    const userId = membership.user_id;
    const orgId = membership.organization_id;

    // Check if there are any NULL workspace_id rows for this user
    const counts = await countUserRecords(userId);
    const totalNull =
      counts.integrations +
      counts.adAccounts +
      counts.adAccountGroups +
      counts.conversations +
      counts.creativeScripts +
      counts.usageLogs;

    if (totalNull === 0) continue;

    phase2UsersProcessed++;
    console.log(`Backfilling user ${userId} → workspace ${orgId} (${totalNull} NULL rows)`);

    if (dryRun) {
      console.log(
        `  -> Would update: ${counts.integrations} integrations, ${counts.adAccounts} ad accounts, ${counts.adAccountGroups} groups, ${counts.conversations} conversations, ${counts.creativeScripts} scripts, ${counts.usageLogs} usage logs\n`,
      );
      phase2Integrations += counts.integrations;
      phase2AdAccounts += counts.adAccounts;
      phase2AdAccountGroups += counts.adAccountGroups;
      phase2Conversations += counts.conversations;
      phase2CreativeScripts += counts.creativeScripts;
      phase2UsageLogs += counts.usageLogs;
      continue;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (schemaName) {
        await client.query(`SET search_path TO "${schemaName}", public`);
      }

      const r1 = await client.query(
        `UPDATE facebook_integrations SET workspace_id = $1 WHERE user_id = $2 AND workspace_id IS NULL`,
        [orgId, userId],
      );
      const r2 = await client.query(
        `UPDATE facebook_ad_accounts SET workspace_id = $1 WHERE user_id = $2 AND workspace_id IS NULL`,
        [orgId, userId],
      );
      const r3 = await client.query(
        `UPDATE ad_account_groups SET workspace_id = $1 WHERE user_id = $2 AND workspace_id IS NULL`,
        [orgId, userId],
      );
      const r4 = await client.query(
        `UPDATE chat_conversations SET workspace_id = $1 WHERE user_id = $2 AND workspace_id IS NULL`,
        [orgId, userId],
      );
      const r5 = await client.query(
        `UPDATE creative_scripts SET workspace_id = $1 WHERE user_id = $2 AND workspace_id IS NULL`,
        [orgId, userId],
      );
      const r6 = await client.query(
        `UPDATE usage_logs SET workspace_id = $1 WHERE user_id = $2 AND workspace_id IS NULL`,
        [orgId, userId],
      );

      await client.query("COMMIT");

      phase2Integrations += r1.rowCount ?? 0;
      phase2AdAccounts += r2.rowCount ?? 0;
      phase2AdAccountGroups += r3.rowCount ?? 0;
      phase2Conversations += r4.rowCount ?? 0;
      phase2CreativeScripts += r5.rowCount ?? 0;
      phase2UsageLogs += r6.rowCount ?? 0;

      console.log(
        `  -> Updated: ${r1.rowCount ?? 0} integrations, ${r2.rowCount ?? 0} ad accounts, ${r3.rowCount ?? 0} groups, ${r4.rowCount ?? 0} conversations, ${r5.rowCount ?? 0} scripts, ${r6.rowCount ?? 0} usage logs\n`,
      );
    } catch (err) {
      await client.query("ROLLBACK");
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`  -> ERROR: ${msg} — rolled back\n`);
    } finally {
      client.release();
    }
  }

  // Summary
  console.log("=".repeat(60));
  console.log(dryRun ? "DRY RUN SUMMARY" : "MIGRATION SUMMARY");
  console.log("=".repeat(60));
  console.log(`Total users:                ${allUsers.length}`);
  console.log(`Skipped (already had membership): ${skipped}`);
  console.log(`Workspaces created:         ${workspacesCreated}`);
  console.log(`Records updated:`);
  console.log(`  facebook_integrations:    ${totalIntegrations}`);
  console.log(`  facebook_ad_accounts:     ${totalAdAccounts}`);
  console.log(`  ad_account_groups:        ${totalAdAccountGroups}`);
  console.log(`  chat_conversations:       ${totalConversations}`);
  console.log(`  creative_scripts:         ${totalCreativeScripts}`);
  console.log(`  usage_logs:               ${totalUsageLogs}`);
  console.log(`  subscriptions:            ${totalSubscriptions}`);
  if (stripe) {
    console.log(`  Stripe metadata updated:  ${totalStripeUpdated}`);
  }
  console.log();
  console.log(`Phase 2 (backfill existing members):`);
  console.log(`  Users with NULL data:     ${phase2UsersProcessed}`);
  console.log(`  facebook_integrations:    ${phase2Integrations}`);
  console.log(`  facebook_ad_accounts:     ${phase2AdAccounts}`);
  console.log(`  ad_account_groups:        ${phase2AdAccountGroups}`);
  console.log(`  chat_conversations:       ${phase2Conversations}`);
  console.log(`  creative_scripts:         ${phase2CreativeScripts}`);
  console.log(`  usage_logs:               ${phase2UsageLogs}`);
  console.log("=".repeat(60));
}

async function countUserRecords(userId: string) {
  const [r1, r2, r3, r4, r5, r6, r7] = await Promise.all([
    pool.query(
      `SELECT count(*)::int as c FROM facebook_integrations WHERE user_id = $1 AND workspace_id IS NULL`,
      [userId],
    ),
    pool.query(
      `SELECT count(*)::int as c FROM facebook_ad_accounts WHERE user_id = $1 AND workspace_id IS NULL`,
      [userId],
    ),
    pool.query(
      `SELECT count(*)::int as c FROM ad_account_groups WHERE user_id = $1 AND workspace_id IS NULL`,
      [userId],
    ),
    pool.query(
      `SELECT count(*)::int as c FROM chat_conversations WHERE user_id = $1 AND workspace_id IS NULL`,
      [userId],
    ),
    pool.query(
      `SELECT count(*)::int as c FROM creative_scripts WHERE user_id = $1 AND workspace_id IS NULL`,
      [userId],
    ),
    pool.query(
      `SELECT count(*)::int as c FROM usage_logs WHERE user_id = $1 AND workspace_id IS NULL`,
      [userId],
    ),
    pool.query(`SELECT count(*)::int as c FROM subscriptions WHERE reference_id = $1`, [userId]),
  ]);

  return {
    integrations: r1.rows[0].c,
    adAccounts: r2.rows[0].c,
    adAccountGroups: r3.rows[0].c,
    conversations: r4.rows[0].c,
    creativeScripts: r5.rows[0].c,
    usageLogs: r6.rows[0].c,
    subscriptions: r7.rows[0].c,
  };
}

main()
  .catch((err) => {
    console.error("Migration failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await pool.end();
  });
