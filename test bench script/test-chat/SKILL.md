---
name: "Test AI Chat"
description: "AI Chat test bench and knowledge base. Use when testing AI tools, LLM pipeline, conversation inspection, model connectivity, or verifying chat behavior."
---

# AI Chat Test Bench

Test and explore the AI chat pipeline: LLM tools, streaming, conversation persistence, and model connectivity.

## Quick Start

```bash
# List all 11 AI tools with parameters
pnpm chat:test --test list-tools

# Test a tool directly (bypass LLM)
pnpm chat:test --test tool --tool getAccountOverview --from-db user@example.com

# Ask the LLM with streaming
pnpm chat:test --test ask --prompt "What are my top 5 creatives by ROAS?" --from-db user@example.com

# Ping model connectivity
pnpm chat:test --test ping-model
```

**Default**: Always use `--from-db user@example.com` unless the user specifies otherwise.

## Available Commands

| Command | What it does | Needs `--from-db`? | Needs `--prompt`/`--tool`? |
|---|---|---|---|
| `list-tools` | List all 11 LLM tools with names, descriptions, parameters | No | No |
| `tool` | Execute a single tool directly (bypass LLM) | Yes | `--tool <name>` |
| `ask` | Send a prompt to the LLM with streaming + tool use | Yes | `--prompt <text>` |
| `multi-ask` | Send multiple prompts sequentially (same conversation context) | Yes | `--prompt <text>` (comma-separated) |
| `conversations` | List recent conversations for the user | Yes | No |
| `conversation` | Show messages from a specific conversation | Yes | `--conversation <id>` |
| `system-prompt` | Display the current system prompt | No | No |
| `ping-model` | Test OpenRouter connectivity + model response | No | No |

## Options

```
--test <command>          Test command to run (see table above)
--from-db <email>         Read ad account from DB for this user (usually user@example.com)
--account <id>            Override ad account ID (internal Stryk ID, not act_XXX)
--tool <name>             Tool name to execute directly (for --test tool)
--prompt <text>           Prompt text (for --test ask / multi-ask)
--conversation <id>       Conversation ID (for --test conversation)
--days <n>                Override daysBack parameter (default: 30)
--limit <n>               Override limit parameter (default: 10)
--sort-by <metric>        Override sortBy for getTopCreatives (roas|ctr|cpc|spend|costPerResult) or getVideoPerformance (spend|watchTime|hookRate|completionRate|plays)
--media-type <type>       Override mediaType filter (ALL|VIDEO|IMAGE) for getTopCreatives
--model <id>              Override model (default: anthropic/claude-sonnet-4-5)
--no-stream               Use generateText instead of streamText
--verbose                 Show full raw JSON responses
--no-log                  Skip markdown log file
```

## Known Ad Accounts

| Account ID | Name | Notes |
|---|---|---|
| `act_XXXXXXXXXXXXXXXXX` | My Account - 1 | Compte actif avec donnees |
| `act_YYYYYYYYYYYYYYYYY` | Brand A | |
| `act_ZZZZZZZZZZZZZZZZZ` | Brand A - US - $ | |
| `act_AAAAAAAAAAAAAAAA` | Solar Campaign - 7 | |
| `act_BBBBBBBBBBBBBBBB` | Account - 1 | |
| `act_CCCCCCCCCCCCCCCC` | Art Society Ad Account | |

31 accounts total. Use `pnpm fb:test --test accounts --limit 50 --from-db user@example.com` for full list.

## Available Tools (MCP/external)

| Need | Tool |
|---|---|
| Check actual DB data (conversations, messages, ad accounts) | `mcp__postgres__query` |
| Explore project code (tools, system prompt, chat route) | Grep / Glob / Read |
| Test bench script for structured testing | `pnpm chat:test` |

## When to Use a Team

Pour les taches lourdes ou multi-axes, creer une **agent team** (TeamCreate) avec des teammates specialises :

- **Tool-by-tool testing** : 11 tools x multiple param combos = un agent par groupe de tools
- **Model comparison** : un agent teste avec `--model anthropic/claude-sonnet-4-5`, un autre avec un modele alternatif, puis comparaison
- **Debugging tool vs LLM** : un agent execute les tools directement (`--test tool`), un autre pose la meme question via LLM (`--test ask`), comparaison des resultats
- **Conversation audit** : un agent verifie la persistence (DB messages), un autre verifie le streaming, un troisieme teste le rate limiting

Chaque teammate peut utiliser le test bench independamment et reporter via TaskCreate/SendMessage.

## After Running Tests

1. **Analyze the output** — tool result shape? correct metrics? streaming works?
2. **Check the log** in `logs/chat-test-bench/` for full raw responses
3. **If you discover something new**, update in this order:
   - `logs/chat-test-bench/LEARNINGS.md` — append a dated one-liner (journal)
   - `docs/TOOLS-REFERENCE.md` — if it's a new return shape, parameter behavior, or edge case
   - `docs/GOTCHAS.md` — if it's a new pitfall or silent bug
4. **Si le script est modifie** (nouvelle commande, nouvelle option, changement de comportement) → mettre a jour ce SKILL.md (tables "Available Commands" et "Options") pour rester synchronise avec `scripts/chat-test-bench.ts`

## Deep Reference

- [Tools Reference](docs/TOOLS-REFERENCE.md) — All 11 LLM tools with parameters, return shapes, and test commands
- [Gotchas](docs/GOTCHAS.md) — 10 critical pitfalls when testing the AI chat pipeline

## Key Files in Project

| File | Purpose |
|---|---|
| `src/lib/ai/tools.ts` | 11 LLM tools (`createScopedTools` factory, scoped by adAccountId) |
| `src/lib/ai/prompt-service.ts` | System prompt from DB (`getPrompt("system_prompt")`) + tool descriptions |
| `src/app/api/chat/route.ts` | Chat API endpoint (streamText, message persistence, rate limit) |
| `src/components/chat/ChatInterface.tsx` | Frontend chat (useChat hook, conversation management) |
| `src/lib/db/schema.ts` | `chatConversations`, `chatMessages` tables |
| `scripts/chat-test-bench.ts` | Test bench CLI script |
