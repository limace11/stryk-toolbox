/**
 * AI Chat Test Bench
 *
 * CLI tool for testing the Stryk AI chat system — tools, LLM calls,
 * streaming, and conversation persistence — without a running dev server.
 * Each run produces a detailed markdown log in logs/chat-test-bench/
 *
 * Usage:
 *   tsx scripts/chat-test-bench.ts --test <command> [options]
 *
 * Examples:
 *   tsx scripts/chat-test-bench.ts --test list-tools
 *   tsx scripts/chat-test-bench.ts --test tool --tool getAccountOverview --from-db user@example.com
 *   tsx scripts/chat-test-bench.ts --test ask --prompt "What are my top creatives?" --from-db user@example.com
 *   tsx scripts/chat-test-bench.ts --test ask --prompt "Show spend trend" --from-db user@example.com --no-stream
 *   tsx scripts/chat-test-bench.ts --test conversations --from-db user@example.com
 *   tsx scripts/chat-test-bench.ts --test conversation --conversation <id> --from-db user@example.com
 *   tsx scripts/chat-test-bench.ts --test ping-model
 *   tsx scripts/chat-test-bench.ts --test system-prompt
 */

// CRITICAL: Load env BEFORE any project import that triggers @/lib/db
import { config as dotenvConfig } from "dotenv";
dotenvConfig({ path: ".env.local" });

import * as fs from "fs";
import * as path from "path";
import { pathToFileURL } from "url";

// AI SDK imports (no side-effects on DB)
import { generateText, streamText, stepCountIs } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";

// DB imports (standalone — for resolveUserAndAccount / conversations)
import { drizzle } from "drizzle-orm/node-postgres";
import { eq, and, desc, asc } from "drizzle-orm";
import { Pool } from "pg";

// Schema-only import (no Pool creation, just table definitions)
import { users, facebookAdAccounts, chatConversations, chatMessages } from "../src/lib/db/schema";

// Project imports loaded lazily (they trigger @/lib/db Pool creation)
// Must be after dotenv so DATABASE_URL is available
let _createScopedTools: typeof import("../src/lib/ai/tools").createScopedTools;
let _getPrompt: typeof import("../src/lib/ai/prompt-service").getPrompt;
let _getToolDescriptions: typeof import("../src/lib/ai/prompt-service").getToolDescriptions;
let _systemPrompt: string;

async function loadProjectModules() {
  // Dynamic imports need file:// URLs on Windows
  const base = path.resolve(process.cwd(), "src/lib/ai");
  const toolsUrl = pathToFileURL(path.join(base, "tools", "index.ts")).href;
  const promptUrl = pathToFileURL(path.join(base, "prompt-service.ts")).href;

  const toolsMod = await import(toolsUrl);
  _createScopedTools = toolsMod.createScopedTools;

  const promptMod = await import(promptUrl);
  _getPrompt = promptMod.getPrompt;
  _getToolDescriptions = promptMod.getToolDescriptions;
}

// ============================================================
// TYPES
// ============================================================

type TestCommand =
  | "list-tools"
  | "tool"
  | "ask"
  | "multi-ask"
  | "conversations"
  | "conversation"
  | "system-prompt"
  | "ping-model";

type Config = {
  test: TestCommand;
  fromDb: string | null;
  account: string | null;
  prompt: string | null;
  promptsFile: string | null;
  toolName: string | null;
  params: string | null;
  model: string;
  maxSteps: number;
  conversationId: string | null;
  days: number;
  limit: number;
  sortBy: string | null;
  mediaType: string | null;
  verbose: boolean;
  noLog: boolean;
  noStream: boolean;
};

type ChatTestResult = {
  command: string;
  durationMs: number;
  status: "ok" | "error";
  toolCalls?: Array<{ name: string; args: unknown; result: unknown }>;
  response?: string;
  tokensUsed?: { input: number; output: number };
  rawData?: unknown;
  error?: string;
};

// ============================================================
// TOOL METADATA (for display — runtime Zod schemas are opaque)
// ============================================================

const TOOL_PARAMS: Record<string, Array<{ name: string; type: string; default: string }>> = {
  getAccountOverview: [
    { name: "daysBack", type: "number", default: "30" },
    { name: "fromDate", type: "string?", default: "(optional, YYYY-MM-DD)" },
    { name: "toDate", type: "string?", default: "(optional, YYYY-MM-DD)" },
  ],
  getTopCreatives: [
    { name: "daysBack", type: "number", default: "30" },
    { name: "sortBy", type: "enum(roas,ctr,cpc,spend,costPerResult)", default: "costPerResult" },
    { name: "mediaType", type: "enum(ALL,VIDEO,IMAGE)", default: "ALL" },
    { name: "limit", type: "number", default: "10" },
    { name: "createdAfter", type: "string?", default: "(optional, YYYY-MM-DD)" },
  ],
  getCreativeDetails: [
    { name: "adId", type: "string", default: "(required)" },
    { name: "daysBack", type: "number", default: "30" },
  ],
  detectCreativeFatigue: [
    { name: "thresholdPercent", type: "number", default: "20" },
    { name: "periodDays", type: "number", default: "7" },
  ],
  compareCreatives: [
    { name: "adIds", type: "string[]", default: "(required, 2-5)" },
    { name: "daysBack", type: "number", default: "30" },
  ],
  getCampaignBreakdown: [{ name: "daysBack", type: "number", default: "30" }],
  getSpendTrend: [{ name: "daysBack", type: "number", default: "30" }],
  getAdSetPerformance: [
    { name: "daysBack", type: "number", default: "30" },
    { name: "campaignId", type: "string?", default: "(optional)" },
  ],
  searchCreatives: [
    { name: "query", type: "string?", default: "(optional, single term)" },
    { name: "queries", type: "string[]?", default: "(optional, multi-term OR)" },
    { name: "daysBack", type: "number", default: "90" },
    { name: "createdAfter", type: "string?", default: "(optional, YYYY-MM-DD)" },
  ],
  getVideoPerformance: [
    { name: "daysBack", type: "number", default: "30" },
    {
      name: "sortBy",
      type: "enum(spend,watchTime,hookRate,completionRate,plays)",
      default: "spend",
    },
    { name: "limit", type: "number", default: "10" },
    { name: "createdAfter", type: "string?", default: "(optional, YYYY-MM-DD)" },
  ],
  listCampaigns: [{ name: "status", type: "enum(ACTIVE,PAUSED,ARCHIVED,ALL)", default: "ALL" }],
  getMediaTypeComparison: [{ name: "daysBack", type: "number", default: "30" }],
};

const DEFAULT_PARAMS: Record<string, Record<string, unknown>> = {
  getAccountOverview: { daysBack: 30 },
  getTopCreatives: { daysBack: 30, sortBy: "costPerResult", mediaType: "ALL", limit: 10 },
  getCreativeDetails: {}, // requires adId
  detectCreativeFatigue: { thresholdPercent: 20, periodDays: 7 },
  compareCreatives: {}, // requires adIds
  getCampaignBreakdown: { daysBack: 30 },
  getSpendTrend: { daysBack: 30 },
  getAdSetPerformance: { daysBack: 30 },
  searchCreatives: {}, // requires query
  getVideoPerformance: { daysBack: 30, sortBy: "spend", limit: 10 },
  listCampaigns: { status: "ALL" },
  getMediaTypeComparison: { daysBack: 30 },
};

// ============================================================
// CLI ARGUMENT PARSING
// ============================================================

const VALID_TESTS: TestCommand[] = [
  "list-tools",
  "tool",
  "ask",
  "multi-ask",
  "conversations",
  "conversation",
  "system-prompt",
  "ping-model",
];

function parseArgs(): Config {
  const args = process.argv.slice(2);
  const opts: Record<string, string | boolean> = {};

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      if (["verbose", "no-log", "no-stream"].includes(key)) {
        opts[key] = true;
      } else {
        opts[key] = args[++i] || "";
      }
    }
  }

  const test = opts["test"] as string;

  if (!test || !VALID_TESTS.includes(test as TestCommand)) {
    console.log(`
AI Chat Test Bench

Usage:
  tsx scripts/chat-test-bench.ts --test <command> [options]

Commands:
  list-tools         List all available LLM tools with params
  tool               Execute a single tool directly (bypass LLM)
  ask                Send a prompt to the LLM with tools
  multi-ask          Run multiple prompts from a JSON file
  conversations      List recent conversations for a user
  conversation       Show messages in a conversation
  system-prompt      Print the system prompt
  ping-model         Verify model connectivity (pong test)

User/Account (DB):
  --from-db <email>  Resolve user from DB by email
  --account <id>     Ad account ID (internal Stryk ID). Auto-selects first if omitted.

Tool execution:
  --tool <name>      Tool name for --test tool (e.g., getAccountOverview)
  --params <json>    JSON params for the tool (overrides defaults)

LLM prompts:
  --prompt <text>    Prompt text for --test ask
  --prompts <file>   JSON file for --test multi-ask

LLM config:
  --model <model>    OpenRouter model (default: anthropic/claude-sonnet-4-5)
  --max-steps <n>    Max tool use steps (default: 5)

Conversation:
  --conversation <id>  Conversation ID for --test conversation

Options:
  --days <n>         Days back for tool queries (default: 30)
  --limit <n>        Result limit for tool queries (default: 10)
  --sort-by <m>      Override sortBy param (e.g., roas, ctr, hookRate, completionRate)
  --media-type <t>   Override mediaType filter (ALL, VIDEO, IMAGE) for getTopCreatives
  --verbose          Show full raw JSON in console
  --no-log           Skip log file creation
  --no-stream        Use generateText instead of streamText for --test ask

Examples:
  tsx scripts/chat-test-bench.ts --test list-tools
  tsx scripts/chat-test-bench.ts --test tool --tool getAccountOverview --from-db user@example.com
  tsx scripts/chat-test-bench.ts --test tool --tool getTopCreatives --from-db user@example.com --days 7 --limit 5
  tsx scripts/chat-test-bench.ts --test ask --prompt "What are my top 5 creatives by ROAS?" --from-db user@example.com
  tsx scripts/chat-test-bench.ts --test ask --prompt "Detect fatigue" --from-db user@example.com --no-stream
  tsx scripts/chat-test-bench.ts --test conversations --from-db user@example.com
  tsx scripts/chat-test-bench.ts --test conversation --conversation <id> --from-db user@example.com
  tsx scripts/chat-test-bench.ts --test ping-model
  tsx scripts/chat-test-bench.ts --test system-prompt
`);
    process.exit(1);
  }

  // Support camelCase aliases
  const aliases: Record<string, string> = {
    sortBy: "sort-by",
    mediaType: "media-type",
    fromDb: "from-db",
    noLog: "no-log",
    noStream: "no-stream",
    maxSteps: "max-steps",
  };
  for (const [camel, kebab] of Object.entries(aliases)) {
    if (opts[camel] !== undefined && opts[kebab] === undefined) {
      opts[kebab] = opts[camel];
    }
  }

  return {
    test: test as TestCommand,
    fromDb: (opts["from-db"] as string) || null,
    account: (opts["account"] as string) || null,
    prompt: (opts["prompt"] as string) || null,
    promptsFile: (opts["prompts"] as string) || null,
    toolName: (opts["tool"] as string) || null,
    params: (opts["params"] as string) || null,
    model:
      (opts["model"] as string) || process.env.CHAT_MODEL_ID || "google/gemini-3-flash-preview",
    maxSteps: parseInt(opts["max-steps"] as string) || 5,
    conversationId: (opts["conversation"] as string) || null,
    days: parseInt(opts["days"] as string) || 30,
    limit: parseInt(opts["limit"] as string) || 10,
    sortBy: (opts["sort-by"] as string) || null,
    mediaType: (opts["media-type"] as string) || null,
    verbose: !!opts["verbose"],
    noLog: !!opts["no-log"],
    noStream: !!opts["no-stream"],
  };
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

  constructor(testCommand: string, accountSlug: string | null) {
    this.logDir = path.join(process.cwd(), "logs", "chat-test-bench");
    fs.mkdirSync(this.logDir, { recursive: true });

    const now = new Date();
    const ts = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const slug = accountSlug || "no-account";
    const filename = `${ts}_${testCommand}_${slug}.md`;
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

  toolCallBlock(name: string, args: unknown, result: unknown) {
    this.h3(`Tool: ${name}`);
    this.write("**Args:**");
    this.json(args);
    this.write("**Result:**");
    this.json(result);
  }

  flush() {
    fs.writeFileSync(this.logPath, this.lines.join("\n"), "utf-8");
  }
}

// ============================================================
// DB HELPER — standalone pool (not the app singleton)
// ============================================================

function createStandaloneDb() {
  const schemaName = process.env.DATABASE_URL?.match(/[?&]schema=([a-zA-Z_]\w*)/)?.[1];
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ...(schemaName ? { options: `-c search_path="${schemaName}"` } : {}),
  });
  const db = drizzle(pool);
  return { db, pool };
}

// ============================================================
// RESOLVE USER + AD ACCOUNT
// ============================================================

async function resolveUserAndAccount(config: Config): Promise<{
  userId: string;
  email: string;
  adAccountId: string;
  accountName: string;
}> {
  if (!config.fromDb) {
    throw new Error("--from-db <email> is required for this command");
  }

  const { db, pool } = createStandaloneDb();

  try {
    // 1. Find user by email
    const [user] = await db
      .select({ id: users.id, email: users.email, name: users.name })
      .from(users)
      .where(eq(users.email, config.fromDb))
      .limit(1);

    if (!user) {
      throw new Error(`No user found with email: ${config.fromDb}`);
    }

    console.log(`  User: ${user.name} (${user.email})`);

    // 2. Resolve ad account
    if (config.account) {
      // Support act_ prefix (Facebook account ID) or internal Stryk ID
      const isActPrefix = config.account.startsWith("act_");
      const lookupValue = isActPrefix ? config.account.replace("act_", "") : config.account;
      const lookupColumn = isActPrefix
        ? facebookAdAccounts.facebookAccountId
        : facebookAdAccounts.id;

      // Validate user owns this account
      const [account] = await db
        .select({
          id: facebookAdAccounts.id,
          name: facebookAdAccounts.name,
          isActive: facebookAdAccounts.isActive,
        })
        .from(facebookAdAccounts)
        .where(and(eq(lookupColumn, lookupValue), eq(facebookAdAccounts.userId, user.id)))
        .limit(1);

      if (!account) {
        // List available accounts
        const available = await db
          .select({
            id: facebookAdAccounts.id,
            name: facebookAdAccounts.name,
            isActive: facebookAdAccounts.isActive,
          })
          .from(facebookAdAccounts)
          .where(eq(facebookAdAccounts.userId, user.id));

        const list = available
          .map((a) => `    ${a.id} — ${a.name} (${a.isActive ? "active" : "inactive"})`)
          .join("\n");
        throw new Error(
          `Account ${config.account} not found for user.\nAvailable accounts:\n${list}`,
        );
      }

      if (!account.isActive) {
        console.warn(`  WARNING: Account "${account.name}" is inactive`);
      }

      return {
        userId: user.id,
        email: user.email,
        adAccountId: account.id,
        accountName: account.name,
      };
    }

    // Auto-select first active account
    const [account] = await db
      .select({
        id: facebookAdAccounts.id,
        name: facebookAdAccounts.name,
      })
      .from(facebookAdAccounts)
      .where(and(eq(facebookAdAccounts.userId, user.id), eq(facebookAdAccounts.isActive, true)))
      .limit(1);

    if (!account) {
      throw new Error(
        `No active ad accounts found for user ${user.email}. Connect a Facebook account first.`,
      );
    }

    console.log(`  Auto-selected account: ${account.name} (${account.id})`);

    return {
      userId: user.id,
      email: user.email,
      adAccountId: account.id,
      accountName: account.name,
    };
  } finally {
    await pool.end();
  }
}

// ============================================================
// TEST RUNNER
// ============================================================

async function runTest(
  name: string,
  fn: () => Promise<ChatTestResult>,
  log: LogWriter | null,
  verbose: boolean,
): Promise<ChatTestResult> {
  printHeader(`TEST: ${name}`);
  log?.h2(name);

  const start = Date.now();
  try {
    const result = await fn();
    result.durationMs = Date.now() - start;

    console.log(`  Status: OK (${result.durationMs}ms)`);

    if (result.toolCalls && result.toolCalls.length > 0) {
      console.log(`  Tool calls: ${result.toolCalls.length}`);
      for (const tc of result.toolCalls) {
        console.log(`    - ${tc.name}(${JSON.stringify(tc.args ?? {}).slice(0, 120)})`);
      }
    }

    if (result.tokensUsed) {
      console.log(`  Tokens: ${result.tokensUsed.input} in / ${result.tokensUsed.output} out`);
    }

    // Console output
    if (result.response) {
      const preview = verbose ? result.response : result.response.slice(0, 1000);
      console.log(`\n  --- Response ---\n${preview}`);
      if (!verbose && result.response.length > 1000) {
        console.log(`\n  ... (${result.response.length} chars total, use --verbose)`);
      }
    }

    if (result.rawData) {
      const summary = JSON.stringify(result.rawData, null, 2);
      if (verbose) {
        console.log(summary);
      } else {
        console.log(summary.slice(0, 800));
        if (summary.length > 800) {
          console.log(`\n  ... (${summary.length} chars total, use --verbose)`);
        }
      }
    }

    // Log to markdown
    log?.kv({
      Command: result.command,
      Status: "OK",
      Duration: `${result.durationMs}ms`,
      "Tool calls": result.toolCalls?.length ?? 0,
      "Tokens (in)": result.tokensUsed?.input ?? "N/A",
      "Tokens (out)": result.tokensUsed?.output ?? "N/A",
    });

    if (result.toolCalls) {
      for (const tc of result.toolCalls) {
        log?.toolCallBlock(tc.name, tc.args, tc.result);
      }
    }

    if (result.response) {
      log?.h3("Response");
      log?.codeBlock(result.response, "markdown");
    }

    if (result.rawData) {
      log?.h3("Raw Data");
      log?.json(result.rawData);
    }

    return result;
  } catch (error) {
    const durationMs = Date.now() - start;
    const errorMsg = error instanceof Error ? error.message : String(error);

    console.error(`  Status: ERROR (${durationMs}ms)`);
    console.error(`  Error: ${errorMsg}`);

    if (verbose && error instanceof Error && error.stack) {
      console.error(error.stack);
    }

    log?.kv({
      Status: "ERROR",
      Duration: `${durationMs}ms`,
      Error: errorMsg,
    });

    return {
      command: name,
      durationMs,
      status: "error",
      error: errorMsg,
    };
  }
}

// ============================================================
// TEST COMMANDS
// ============================================================

async function testListTools(verbose: boolean): Promise<ChatTestResult> {
  const tools = _createScopedTools(
    ["placeholder"],
    new Map([["placeholder", "Test Account"]]),
    "test-workspace",
  );
  const entries = Object.entries(tools);

  console.log(`\n  Found ${entries.length} tools:\n`);

  const tableRows: string[][] = [];

  for (const [name, t] of entries) {
    const toolObj = t as { description?: string };
    const desc = toolObj.description ?? "(no description)";
    const params = TOOL_PARAMS[name] || [];
    const paramStr = params.map((p) => `${p.name}:${p.type}`).join(", ");

    console.log(`  ${name}`);
    console.log(`    ${desc.slice(0, 100)}`);
    if (params.length > 0) {
      console.log(`    Params: ${paramStr}`);
    }
    console.log("");

    tableRows.push([name, desc.slice(0, 60), paramStr || "-"]);

    if (verbose && params.length > 0) {
      for (const p of params) {
        console.log(`      - ${p.name}: ${p.type} (default: ${p.default})`);
      }
    }
  }

  return {
    command: "list-tools",
    durationMs: 0,
    status: "ok",
    rawData: {
      count: entries.length,
      tools: entries.map(([name]) => ({
        name,
        params: TOOL_PARAMS[name] || [],
      })),
    },
  };
}

async function testTool(
  config: Config,
  adAccountId: string,
  accountName: string,
): Promise<ChatTestResult> {
  if (!config.toolName) {
    const validNames = Object.keys(DEFAULT_PARAMS).join(", ");
    throw new Error(`--tool <name> is required. Valid tools: ${validNames}`);
  }

  const tools = _createScopedTools(
    [adAccountId],
    new Map([[adAccountId, accountName]]),
    "test-workspace",
  );
  const toolName = config.toolName as keyof typeof tools;
  const selectedTool = tools[toolName];

  if (!selectedTool) {
    const validNames = Object.keys(tools).join(", ");
    throw new Error(`Unknown tool "${config.toolName}". Valid tools: ${validNames}`);
  }

  // Build params: merge defaults with user-provided params
  // (user params override defaults, but missing fields keep defaults)
  const defaults = DEFAULT_PARAMS[config.toolName] || {};
  let params: Record<string, unknown> = config.params
    ? { ...defaults, ...JSON.parse(config.params) }
    : { ...defaults };

  // Override with --days and --limit if non-default
  if (config.days !== 30 && "daysBack" in params) {
    params.daysBack = config.days;
  }
  if (config.limit !== 10 && "limit" in params) {
    params.limit = config.limit;
  }
  if (config.sortBy && "sortBy" in params) {
    params.sortBy = config.sortBy;
  }
  if (config.mediaType && "mediaType" in params) {
    params.mediaType = config.mediaType;
  }

  console.log(`  Tool: ${config.toolName}`);
  console.log(`  Params: ${JSON.stringify(params)}`);

  const toolObj = selectedTool as unknown as {
    inputSchema?: { parse: (input: unknown) => unknown };
    parameters?: { parse: (input: unknown) => unknown };
    execute: (
      input: unknown,
      options: { toolCallId: string; messages: unknown[] },
    ) => Promise<unknown>;
  };
  // Apply Zod defaults before execute (tools use inputSchema, SDK tools use parameters)
  const schema = toolObj.inputSchema ?? toolObj.parameters;
  const validatedParams = schema ? schema.parse(params) : params;
  console.log(`  Validated params: ${JSON.stringify(validatedParams)}`);
  const result = await toolObj.execute(validatedParams, {
    toolCallId: `test-${Date.now()}`,
    messages: [],
  });

  // Check for error response
  const resultObj = result as Record<string, unknown>;
  if (resultObj && typeof resultObj === "object" && "error" in resultObj) {
    return {
      command: "tool",
      durationMs: 0,
      status: "error",
      error: String(resultObj.error),
      rawData: result,
      toolCalls: [{ name: config.toolName, args: params, result }],
    };
  }

  return {
    command: "tool",
    durationMs: 0,
    status: "ok",
    rawData: result,
    toolCalls: [{ name: config.toolName, args: params, result }],
  };
}

async function testAsk(
  config: Config,
  adAccountId: string,
  accountName: string,
): Promise<ChatTestResult> {
  if (!config.prompt) {
    throw new Error("--prompt <text> is required for --test ask");
  }

  if (!process.env.OPENROUTER_API_KEY) {
    throw new Error("OPENROUTER_API_KEY is not set in .env.local");
  }

  const openrouter = createOpenRouter({
    apiKey: process.env.OPENROUTER_API_KEY!,
  });
  const model = openrouter.chat(config.model);
  const tools = _createScopedTools(
    [adAccountId],
    new Map([[adAccountId, accountName]]),
    "test-workspace",
  );
  const toolCallLog: Array<{ name: string; args: unknown; result: unknown }> = [];

  if (config.noStream) {
    // Non-streaming: generateText
    console.log(`  Mode: generateText (no-stream)`);
    console.log(`  Model: ${config.model}`);
    console.log(`  Max steps: ${config.maxSteps}`);
    console.log(
      `  Prompt: "${config.prompt.slice(0, 120)}${config.prompt.length > 120 ? "..." : ""}"`,
    );

    const result = await generateText({
      model,
      system: _systemPrompt,
      messages: [{ role: "user" as const, content: config.prompt! }],
      tools,
      stopWhen: stepCountIs(config.maxSteps),
    });

    // Extract tool calls from steps
    for (const step of result.steps) {
      for (const tc of step.toolCalls) {
        const tcAny = tc as Record<string, unknown>;
        const args = tcAny.args ?? tcAny.input ?? {};
        const tr = step.toolResults.find(
          (r: Record<string, unknown>) => r.toolCallId === tcAny.toolCallId,
        );
        const trAny = tr as Record<string, unknown> | undefined;
        toolCallLog.push({
          name: (tcAny.toolName ?? tcAny.name) as string,
          args,
          result: trAny?.result ?? trAny?.output,
        });
      }
    }

    return {
      command: "ask",
      durationMs: 0,
      status: "ok",
      response: result.text,
      toolCalls: toolCallLog,
      tokensUsed: {
        input: result.usage.inputTokens ?? 0,
        output: result.usage.outputTokens ?? 0,
      },
      rawData: {
        steps: result.steps.length,
        finishReason: result.finishReason,
      },
    };
  }

  // Streaming: streamText
  console.log(`  Mode: streamText (streaming)`);
  console.log(`  Model: ${config.model}`);
  console.log(`  Max steps: ${config.maxSteps}`);
  console.log(
    `  Prompt: "${config.prompt.slice(0, 120)}${config.prompt.length > 120 ? "..." : ""}"`,
  );

  const result = streamText({
    model,
    system: _systemPrompt,
    messages: [{ role: "user" as const, content: config.prompt! }],
    tools,
    stopWhen: stepCountIs(config.maxSteps),
  });

  process.stdout.write("\n  [Stryk] ");
  let fullText = "";

  for await (const event of result.fullStream) {
    const ev = event as Record<string, unknown>;
    switch (event.type) {
      case "text-delta":
        // AI SDK v6: field is "text" (not "textDelta")
        const textChunk = (ev.text ?? ev.textDelta ?? "") as string;
        process.stdout.write(textChunk);
        fullText += textChunk;
        break;
      case "tool-call":
        console.log(
          `\n  [Tool Call] ${ev.toolName}(${JSON.stringify(ev.args ?? ev.input).slice(0, 200)})`,
        );
        break;
      case "tool-result":
        const resultData = ev.result ?? ev.output;
        const preview = JSON.stringify(resultData).slice(0, 300);
        console.log(
          `  [Tool Result] ${preview}${JSON.stringify(resultData).length > 300 ? "..." : ""}`,
        );
        toolCallLog.push({
          name: ev.toolName as string,
          args: ev.args ?? ev.input,
          result: resultData,
        });
        break;
    }
  }
  process.stdout.write("\n");

  const usage = await result.usage;

  return {
    command: "ask",
    durationMs: 0,
    status: "ok",
    response: fullText,
    toolCalls: toolCallLog,
    tokensUsed: {
      input: usage.inputTokens ?? 0,
      output: usage.outputTokens ?? 0,
    },
  };
}

async function testMultiAsk(
  config: Config,
  adAccountId: string,
  accountName: string,
): Promise<ChatTestResult> {
  if (!config.promptsFile) {
    throw new Error("--prompts <file> is required for --test multi-ask");
  }

  if (!process.env.OPENROUTER_API_KEY) {
    throw new Error("OPENROUTER_API_KEY is not set in .env.local");
  }

  const filePath = path.resolve(config.promptsFile);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Prompts file not found: ${filePath}`);
  }

  const prompts: Array<{ prompt: string; expectTools?: string[] }> = JSON.parse(
    fs.readFileSync(filePath, "utf-8"),
  );

  if (!Array.isArray(prompts) || prompts.length === 0) {
    throw new Error("Prompts file must be a non-empty JSON array");
  }

  console.log(`  Loaded ${prompts.length} prompts from ${config.promptsFile}`);

  const openrouter = createOpenRouter({
    apiKey: process.env.OPENROUTER_API_KEY!,
  });
  const model = openrouter.chat(config.model);
  const tools = _createScopedTools(
    [adAccountId],
    new Map([[adAccountId, accountName]]),
    "test-workspace",
  );

  const allResults: Array<{
    prompt: string;
    status: "ok" | "error";
    toolsCalled: string[];
    expectedTools?: string[];
    toolsMatch: boolean;
    responseLength: number;
    tokens: { input: number; output: number };
    error?: string;
  }> = [];

  for (let i = 0; i < prompts.length; i++) {
    const { prompt, expectTools } = prompts[i];
    console.log(`\n  [${i + 1}/${prompts.length}] "${prompt.slice(0, 80)}..."`);

    try {
      const result = await generateText({
        model,
        system: _systemPrompt,
        messages: [{ role: "user" as const, content: prompt }],
        tools,
        stopWhen: stepCountIs(config.maxSteps),
      });

      const calledTools: string[] = [];
      for (const step of result.steps) {
        for (const tc of step.toolCalls) {
          calledTools.push(tc.toolName);
        }
      }

      const toolsMatch = expectTools ? expectTools.every((t) => calledTools.includes(t)) : true;

      const matchLabel = expectTools ? (toolsMatch ? "MATCH" : "MISMATCH") : "N/A";

      console.log(`    Tools: [${calledTools.join(", ")}] (expected: ${matchLabel})`);
      console.log(
        `    Response: ${result.text.slice(0, 120)}${result.text.length > 120 ? "..." : ""}`,
      );

      allResults.push({
        prompt,
        status: "ok",
        toolsCalled: calledTools,
        expectedTools: expectTools,
        toolsMatch,
        responseLength: result.text.length,
        tokens: {
          input: result.usage.inputTokens ?? 0,
          output: result.usage.outputTokens ?? 0,
        },
      });
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : String(e);
      console.error(`    ERROR: ${errMsg}`);
      allResults.push({
        prompt,
        status: "error",
        toolsCalled: [],
        toolsMatch: false,
        responseLength: 0,
        tokens: { input: 0, output: 0 },
        error: errMsg,
      });
    }
  }

  const passed = allResults.filter((r) => r.status === "ok" && r.toolsMatch).length;
  const failed = allResults.length - passed;

  return {
    command: "multi-ask",
    durationMs: 0,
    status: failed > 0 ? "error" : "ok",
    rawData: {
      total: allResults.length,
      passed,
      failed,
      results: allResults,
    },
  };
}

async function testConversations(config: Config, userId: string): Promise<ChatTestResult> {
  const { db, pool } = createStandaloneDb();

  try {
    const conversations = await db
      .select({
        id: chatConversations.id,
        title: chatConversations.title,
        adAccountId: chatConversations.adAccountId,
        createdAt: chatConversations.createdAt,
        updatedAt: chatConversations.updatedAt,
      })
      .from(chatConversations)
      .where(eq(chatConversations.userId, userId))
      .orderBy(desc(chatConversations.updatedAt))
      .limit(config.limit);

    console.log(`\n  Found ${conversations.length} conversations:\n`);

    for (const conv of conversations) {
      const title = conv.title || "(untitled)";
      const created = conv.createdAt?.toISOString().slice(0, 16) ?? "?";
      const updated = conv.updatedAt?.toISOString().slice(0, 16) ?? "?";
      console.log(`  ${conv.id}`);
      console.log(`    Title: ${title}`);
      console.log(`    Account: ${conv.adAccountId || "(none)"}`);
      console.log(`    Created: ${created} | Updated: ${updated}`);
      console.log("");
    }

    return {
      command: "conversations",
      durationMs: 0,
      status: "ok",
      rawData: {
        count: conversations.length,
        conversations: conversations.map((c) => ({
          id: c.id,
          title: c.title,
          adAccountId: c.adAccountId,
          createdAt: c.createdAt?.toISOString(),
          updatedAt: c.updatedAt?.toISOString(),
        })),
      },
    };
  } finally {
    await pool.end();
  }
}

async function testConversation(config: Config, userId: string): Promise<ChatTestResult> {
  if (!config.conversationId) {
    throw new Error("--conversation <id> is required for --test conversation");
  }

  const { db, pool } = createStandaloneDb();

  try {
    // Validate ownership
    const [conv] = await db
      .select({
        id: chatConversations.id,
        title: chatConversations.title,
        adAccountId: chatConversations.adAccountId,
      })
      .from(chatConversations)
      .where(
        and(eq(chatConversations.id, config.conversationId), eq(chatConversations.userId, userId)),
      )
      .limit(1);

    if (!conv) {
      throw new Error(`Conversation ${config.conversationId} not found or access denied`);
    }

    console.log(`\n  Conversation: ${conv.title || "(untitled)"}`);
    console.log(`  Account: ${conv.adAccountId || "(none)"}`);
    console.log("");

    // Load messages
    const messages = await db
      .select({
        id: chatMessages.id,
        role: chatMessages.role,
        content: chatMessages.content,
        toolCalls: chatMessages.toolCalls,
        tokensUsed: chatMessages.tokensUsed,
        createdAt: chatMessages.createdAt,
      })
      .from(chatMessages)
      .where(eq(chatMessages.conversationId, config.conversationId))
      .orderBy(asc(chatMessages.createdAt));

    console.log(`  Messages: ${messages.length}\n`);

    for (const msg of messages) {
      const time = msg.createdAt?.toISOString().slice(11, 19) ?? "??:??:??";
      const roleLabel = msg.role.toUpperCase().padEnd(10);

      // Parse content (JSON-stringified parts array)
      let displayContent = "";
      try {
        const parts = JSON.parse(msg.content);
        if (Array.isArray(parts)) {
          for (const part of parts) {
            if (part.type === "text") {
              displayContent += part.text;
            } else if (part.type === "tool-invocation" || part.type === "tool-call") {
              displayContent += `[Tool: ${part.toolName || part.name || "?"}]`;
            } else if (part.type === "tool-result") {
              displayContent += `[Tool Result: ${JSON.stringify(part.result).slice(0, 100)}...]`;
            }
          }
        } else {
          displayContent = msg.content;
        }
      } catch {
        displayContent = msg.content;
      }

      const preview = displayContent.slice(0, 200);
      const truncated = displayContent.length > 200 ? "..." : "";
      console.log(`  [${time}] ${roleLabel} ${preview}${truncated}`);

      if (msg.toolCalls && config.verbose) {
        console.log(`           Tool calls: ${JSON.stringify(msg.toolCalls).slice(0, 300)}`);
      }
      if (msg.tokensUsed) {
        console.log(`           Tokens: ${msg.tokensUsed}`);
      }
    }

    return {
      command: "conversation",
      durationMs: 0,
      status: "ok",
      rawData: {
        conversationId: conv.id,
        title: conv.title,
        messageCount: messages.length,
        messages: config.verbose
          ? messages.map((m) => ({
              id: m.id,
              role: m.role,
              content: m.content,
              toolCalls: m.toolCalls,
              tokensUsed: m.tokensUsed,
              createdAt: m.createdAt?.toISOString(),
            }))
          : undefined,
      },
    };
  } finally {
    await pool.end();
  }
}

async function testSystemPrompt(): Promise<ChatTestResult> {
  console.log(`\n  System prompt (${_systemPrompt.length} chars):\n`);
  console.log(_systemPrompt);

  return {
    command: "system-prompt",
    durationMs: 0,
    status: "ok",
    response: _systemPrompt,
    rawData: { length: _systemPrompt.length },
  };
}

async function testPingModel(config: Config): Promise<ChatTestResult> {
  if (!process.env.OPENROUTER_API_KEY) {
    throw new Error("OPENROUTER_API_KEY is not set in .env.local");
  }

  console.log(`  Model: ${config.model}`);
  console.log(`  Sending: "Reply with exactly one word: pong"`);

  const openrouter = createOpenRouter({
    apiKey: process.env.OPENROUTER_API_KEY!,
  });

  const result = await generateText({
    model: openrouter.chat(config.model),
    messages: [{ role: "user" as const, content: "Reply with exactly one word: pong" }],
    maxOutputTokens: 10,
  });

  const text = result.text.trim().toLowerCase();
  const isPong = text.includes("pong");

  console.log(`  Response: "${result.text.trim()}"`);
  console.log(`  Pong: ${isPong ? "YES" : "NO"}`);
  console.log(
    `  Tokens: ${result.usage.inputTokens ?? 0} in / ${result.usage.outputTokens ?? 0} out`,
  );

  return {
    command: "ping-model",
    durationMs: 0,
    status: isPong ? "ok" : "error",
    response: result.text.trim(),
    tokensUsed: {
      input: result.usage.inputTokens ?? 0,
      output: result.usage.outputTokens ?? 0,
    },
    error: isPong ? undefined : `Expected "pong", got "${result.text.trim()}"`,
  };
}

// ============================================================
// SUMMARY
// ============================================================

function writeSummary(
  log: LogWriter | null,
  results: Array<{ name: string; result: ChatTestResult }>,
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
    const tools =
      result.toolCalls && result.toolCalls.length > 0
        ? ` (${result.toolCalls.length} tool calls)`
        : "";
    const tokens = result.tokensUsed
      ? ` [${result.tokensUsed.input}/${result.tokensUsed.output} tokens]`
      : "";
    const err = result.error ? ` - ${result.error.slice(0, 80)}` : "";
    console.log(`  [${icon}] ${name}: ${result.durationMs}ms${tools}${tokens}${err}`);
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
    ["Test", "Status", "Duration", "Tool Calls", "Tokens (in/out)", "Error"],
    results.map(({ name, result }) => [
      name,
      result.status.toUpperCase(),
      `${result.durationMs}ms`,
      String(result.toolCalls?.length ?? "-"),
      result.tokensUsed ? `${result.tokensUsed.input}/${result.tokensUsed.output}` : "-",
      result.error?.slice(0, 60) || "-",
    ]),
  );
}

// ============================================================
// MAIN
// ============================================================

async function main() {
  const config = parseArgs();
  const totalStart = Date.now();
  const results: Array<{ name: string; result: ChatTestResult }> = [];

  // Load project modules (dynamic imports — after dotenv)
  await loadProjectModules();

  // Load system prompt for commands that need it
  const needsPrompt: TestCommand[] = ["ask", "multi-ask", "system-prompt"];
  if (needsPrompt.includes(config.test)) {
    _systemPrompt = await _getPrompt("system_prompt");
    if (!_systemPrompt) {
      throw new Error("system_prompt not found in DB. Run: pnpm db:seed-prompts");
    }
  }

  // Header
  printHeader("AI CHAT TEST BENCH");
  printKV({
    Test: config.test,
    Model: config.model,
    "Max steps": config.maxSteps,
    User: config.fromDb ?? "(none)",
    Account: config.account ?? "(auto)",
    Days: config.days,
    Limit: config.limit,
    Stream: !config.noStream,
  });

  // Validate requirements per command
  const needsDb: TestCommand[] = ["tool", "ask", "multi-ask", "conversations", "conversation"];
  const needsLLM: TestCommand[] = ["ask", "multi-ask", "ping-model"];

  if (needsDb.includes(config.test) && !config.fromDb) {
    console.error("\n  ERROR: --from-db <email> is required for this command.");
    process.exit(1);
  }

  if (needsLLM.includes(config.test) && !process.env.OPENROUTER_API_KEY) {
    console.error("\n  ERROR: OPENROUTER_API_KEY is not set in .env.local.");
    process.exit(1);
  }

  if (!process.env.DATABASE_URL && needsDb.includes(config.test)) {
    console.error("\n  ERROR: DATABASE_URL is not set.");
    process.exit(1);
  }

  // Resolve user and account when needed
  let userId: string | null = null;
  let adAccountId: string | null = null;
  let accountName: string | null = null;

  if (needsDb.includes(config.test)) {
    const resolved = await resolveUserAndAccount(config);
    userId = resolved.userId;
    adAccountId = resolved.adAccountId;
    accountName = resolved.accountName;

    printKV({
      "Resolved account": `${accountName} (${adAccountId})`,
    });
  }

  // Create log writer
  const log = config.noLog
    ? null
    : new LogWriter(config.test, accountName?.replace(/\s+/g, "-") || null);

  log?.h1("AI Chat Test Bench");
  log?.kv({
    "Run date": new Date().toISOString(),
    Test: config.test,
    Model: config.model,
    "Max steps": config.maxSteps,
    User: config.fromDb ?? "(none)",
    Account: accountName ? `${accountName} (${adAccountId})` : "(none)",
    Days: config.days,
    Limit: config.limit,
    Stream: !config.noStream,
  });
  log?.hr();

  // Execute test command(s)
  let result: ChatTestResult;

  switch (config.test) {
    case "list-tools":
      result = await runTest(
        "list-tools",
        () => testListTools(config.verbose),
        log,
        config.verbose,
      );
      results.push({ name: "list-tools", result });
      break;

    case "tool":
      result = await runTest(
        `tool:${config.toolName || "?"}`,
        () => testTool(config, adAccountId!, accountName!),
        log,
        config.verbose,
      );
      results.push({ name: `tool:${config.toolName}`, result });
      break;

    case "ask":
      result = await runTest(
        "ask",
        () => testAsk(config, adAccountId!, accountName!),
        log,
        config.verbose,
      );
      results.push({ name: "ask", result });
      break;

    case "multi-ask":
      result = await runTest(
        "multi-ask",
        () => testMultiAsk(config, adAccountId!, accountName!),
        log,
        config.verbose,
      );
      results.push({ name: "multi-ask", result });
      break;

    case "conversations":
      result = await runTest(
        "conversations",
        () => testConversations(config, userId!),
        log,
        config.verbose,
      );
      results.push({ name: "conversations", result });
      break;

    case "conversation":
      result = await runTest(
        "conversation",
        () => testConversation(config, userId!),
        log,
        config.verbose,
      );
      results.push({ name: "conversation", result });
      break;

    case "system-prompt":
      result = await runTest("system-prompt", () => testSystemPrompt(), log, config.verbose);
      results.push({ name: "system-prompt", result });
      break;

    case "ping-model":
      result = await runTest("ping-model", () => testPingModel(config), log, config.verbose);
      results.push({ name: "ping-model", result });
      break;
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
