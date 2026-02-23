# AI Chat Gotchas

14 critical pitfalls when testing the AI chat pipeline. Check this list before writing any test script or debugging tool behavior.

---

## 1. `.env.local` must load BEFORE imports

`tools.ts` imports `@/lib/db` which creates a `Pool` at module load time. If `DATABASE_URL` isn't set before the import resolves, the Pool constructor fails silently or connects to the wrong DB.

**Fix**: In standalone scripts, always load env first:

```ts
import { config } from "dotenv";
config({ path: ".env.local" });

// ONLY THEN import tools or db
const { createScopedTools } = await import("@/lib/ai/tools");
```

## 2. `tool.execute()` needs second arg

AI SDK tools expect `execute(params, context)`. The second argument must include `toolCallId` and `messages`. Calling `execute(params)` alone may work but can cause type errors or unexpected behavior in some SDK versions.

**Fix**: Always pass the full context:

```ts
const result = await tools.getAccountOverview.execute(
  { daysBack: 30 },
  { toolCallId: "test-001", messages: [] }
);
```

## 3. Tools return errors as values

Tools never throw exceptions. On failure, they return `{ error: "..." }` as a normal return value. If you `try/catch` around a tool call, the catch will never fire for business logic errors.

**Fix**: Always check the result for an `error` key:

```ts
const result = await tools.getCreativeDetails.execute({ adId: "xyz" }, ctx);
if ("error" in result) {
  console.error("Tool error:", result.error);
  return;
}
// Safe to use result.metrics, result.headline, etc.
```

## 4. `generateText` vs `streamText`

`generateText` returns a complete result object with `.steps`, `.text`, `.toolResults` — easy to inspect. `streamText` returns a ReadableStream that must be iterated with `fullStream`. For testing, prefer `generateText` unless you specifically need to test streaming.

**Fix**: Use the right one for the job:

```ts
// For testing tools and inspecting results:
const result = await generateText({ model, system, messages, tools });
console.log(result.steps); // All tool calls + results

// For testing streaming behavior:
const result = streamText({ model, system, messages, tools });
for await (const event of result.fullStream) {
  // Handle events
}
```

## 5. Token usage timing

`result.usage` (or `totalUsage`) is only available AFTER the stream completes. Accessing it before the stream finishes returns undefined or 0.

**Fix**: Always await the stream completion first:

```ts
const result = streamText({ ... });

// WRONG: usage not yet available
console.log(result.usage); // undefined

// RIGHT: wait for stream to finish
for await (const event of result.fullStream) { /* consume */ }
const usage = await result.usage;
console.log(usage); // { inputTokens: 1234, outputTokens: 567 }
```

## 6. chatMessages.content format

Messages in the DB are NOT plain text. The `content` column stores a JSON-stringified `parts[]` array (Vercel AI SDK UIMessage format). Reading raw content without parsing will give you `[{"type":"text","text":"Hello"}]` as a string.

**Fix**: Always parse the content:

```ts
const parts = JSON.parse(message.content);
const text = parts
  .filter((p: any) => p.type === "text")
  .map((p: any) => p.text)
  .join("");
```

Tool call results are stored in the `tool_calls` column (also JSON stringified).

## 7. DB Pool lifecycle

The test bench may create two pools: one from `@/lib/db` (for tool queries) and one standalone (for auth/account lookups via `--from-db`). The standalone pool must be closed explicitly or the script hangs.

**Fix**: Close the standalone pool at the end:

```ts
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
// ... do auth queries ...
await pool.end(); // Close standalone pool

// @/lib/db pool stays alive — process.exit() handles it
process.exit(0);
```

## 8. OpenRouter rate limits

OpenRouter free tier: 200 requests/min. Each `streamText` call = 1 request per step (initial + each tool call round-trip). A complex query with 5 tool steps = 5 requests. Running `multi-ask` with many prompts can quickly exhaust the limit.

**Fix**: For batch testing, use `--no-stream` (generateText = fewer requests) and add a delay between prompts:

```ts
await new Promise((r) => setTimeout(r, 1000)); // 1s between calls
```

## 9. fullStream event types

When iterating `result.fullStream`, events arrive in this order:
1. `text-delta` — streaming text chunks
2. `tool-call` — LLM decided to call a tool (fires BEFORE execution)
3. `tool-result` — tool execution completed (fires AFTER execution)
4. More `text-delta` — LLM responds to tool result
5. `step-finish` — one round-trip completed
6. `finish` — all steps done

**Gotcha**: `tool-call` fires before the tool runs. If you log "tool called with result" on `tool-call`, you don't have the result yet — wait for `tool-result`.

```ts
for await (const event of result.fullStream) {
  if (event.type === "tool-call") {
    console.log(`Calling ${event.toolName}...`); // No result yet!
  }
  if (event.type === "tool-result") {
    console.log(`${event.toolName} returned:`, event.result); // Now you have it
  }
}
```

## 10. inputSchema not parameters

In the `tool()` function from Vercel AI SDK, the Zod schema is passed as `inputSchema` (not `parameters`). However, when you access the tool object at runtime, the property name may vary by SDK version:

- AI SDK v4+: `tool.inputSchema` (Zod schema)
- Older versions: `tool.parameters` (JSON Schema)

**Fix**: When listing tools programmatically, check both:

```ts
const schema = tool.inputSchema ?? tool.parameters;
```

When creating tools, always use `inputSchema`:

```ts
const myTool = tool({
  description: "...",
  inputSchema: z.object({ ... }), // CORRECT
  // parameters: z.object({ ... }), // OLD — may still work but deprecated
  execute: async (params) => { ... },
});
```

## 11. Analyses liées via `creative_assets`, pas `ad_creatives` — RESOLVED

> **Fixé le 2026-02-12.** Tous les 6 tools créatifs (`getTopCreatives`, `getCreativeDetails`, `compareCreatives`, `searchCreatives`, `getVideoPerformance`, + gallery API) joignent maintenant via `creative_assets` avec `position = 0`.

Le bon chemin de join est :
```
ads → ad_creatives → creative_assets (position=0) → creative_analyses
```

---

## 12. `mediaType` filter ne filtre que si l'analyse existe

`getTopCreatives` accepte `mediaType: "VIDEO" | "IMAGE" | "ALL"`. Le filtre est `eq(adCreatives.mediaType, mediaType)` — il filtre sur `ad_creatives.media_type`.

**Gotcha** : Si un créatif n'a pas de `media_type` en DB (NULL), il n'apparaîtra dans AUCUN filtre (ni VIDEO, ni IMAGE). Seul `ALL` (pas de filtre) le retournera.

**Symptôme** : Le total avec `ALL` est supérieur à la somme de `VIDEO` + `IMAGE`.

---

## 13. `sortBy` defaults différents selon le tool

| Tool | Default `sortBy` | Options |
|---|---|---|
| `getTopCreatives` | `costPerResult` | roas, ctr, cpc, spend, costPerResult |
| `getVideoPerformance` | `spend` | spend, watchTime, hookRate, completionRate, plays |

**Gotcha** : `getTopCreatives` trie par `costPerResult` ASC (moins cher = mieux), pas par ROAS DESC. Le LLM peut demander "meilleures" sans préciser — le default donnera les plus efficaces en coût par résultat, pas les meilleurs ROAS.

**Gotcha `cpc`** : `cpc` et `costPerResult` utilisent ASC (lower is better), tous les autres DESC.

---

## 14. R2 URLs NULL pour les créatifs non processés

Les champs `imageUrl`, `thumbnailUrl`, `videoUrl` dans les réponses des tools viennent maintenant des URLs R2 (pas Facebook CDN). Le mapping est media-type-aware :

- **VIDEO** : `imageUrl` = `r2ThumbnailUrl`, `videoUrl` = `r2Url`
- **IMAGE** : `imageUrl` = `r2Url`, `videoUrl` = null

**Gotcha** : Si un créatif n'a pas été processé (pas d'asset en R2), TOUS ces champs seront `null`. Le frontend doit gérer ce cas (placeholder image).

**Vérification** :
```sql
SELECT COUNT(*) FROM stryk.creative_assets WHERE r2_url IS NOT NULL;
-- Compare avec :
SELECT COUNT(*) FROM stryk.creative_assets;
```
