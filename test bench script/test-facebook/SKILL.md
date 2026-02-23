---
name: "Test Facebook API"
description: "Facebook Marketing API test bench and knowledge base. Use when testing API endpoints, exploring ad account data, debugging sync issues, discovering response formats, or verifying Facebook API behavior."
---

# Facebook API Test Bench

Test and explore the Facebook Marketing API with real data from connected ad accounts.

## Quick Start

```bash
# Connectivity check
pnpm fb:test --test me --from-db user@example.com

# List ad accounts
pnpm fb:test --test accounts --from-db user@example.com --limit 50

# Full test on an account
pnpm fb:test --test full --from-db user@example.com --account act_XXXXXXXXXXXXXXXXX --verbose

# Comments on ad posts
pnpm fb:test --test comments --from-db user@example.com --account act_XXXXXXXXXXXXXXXXX

# Comments on a specific post
pnpm fb:test --test comments --from-db user@example.com --post 123456789_987654321
```

**Default**: Always use `--from-db user@example.com` unless the user specifies otherwise.

## Available Commands

| Command | What it does | Needs `--account` |
|---|---|---|
| `me` | User profile (GET /me) | No |
| `accounts` | List ad accounts | No |
| `campaigns` | Campaigns with status, objective, budget | Yes |
| `adsets` | Ad sets with targeting JSON | Yes |
| `ads` | Ads with nested creative data | Yes |
| `insights` | Daily metrics per ad (spend, CTR, CPC, ROAS) | Yes |
| `creatives` | Creative content (images, videos, copy, CTA) | Yes |
| `comments` | Comments on ad posts (via effective_object_story_id) | Yes (or `--post`) |
| `full` | Run all tests in sequence | Yes |
| `single-campaign` | One campaign details (`--campaign`) | No |
| `single-ad` | One ad with creative (`--ad`) | No |
| `insights-phase2` | Insights with 2-call split (actions + rankings) | Yes |
| `insights-breakdown` | Insights by breakdown (`--breakdown`) | Yes |
| `adsets-by-campaign` | Ad sets for a specific campaign (`--campaign`) | No |

## Options

```
--account act_XXXXXXX    Ad account ID
--campaign <id>          Campaign ID (for single-campaign, adsets-by-campaign)
--ad <id>                Ad ID (for single-ad)
--post <id>              Post ID for comments test (pageId_postId format, if omitted discovers from ads)
--breakdown <key>        Breakdown key (for insights-breakdown, e.g. age, gender, country)
--days <n>               Insight period (default: 30)
--limit <n>              Max results (default: 10)
--verbose                Show full raw JSON
--no-log                 Skip markdown log file
--from-db <email>        Read token from DB
--token <value>          Use plaintext token directly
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

31 accounts total. Run `--test accounts --limit 50` for full list.

## Available Tools

| Need | Tool |
|---|---|
| Check actual DB data (tokens, accounts, sync jobs) | `mcp__postgres__query` |
| Verify Facebook API docs / field names | Context7 MCP |
| Explore project code (client, sync, types) | Grep / Glob / Read |

## Quand utiliser une Team

Pour les tâches lourdes ou multi-axes, créer une **agent team** (TeamCreate) avec des teammates spécialisés :

- **Tests multi-comptes** : un agent par ad account qui teste en parallèle
- **A/B tests API** : un agent teste une approche (ex. champs X), un autre teste l'approche alternative (ex. champs Y), puis comparaison des résultats
- **Audit complet** : un agent sur les insights, un sur les creatives, un sur les campaigns — chacun rapporte ses findings
- **Debug complexe** : un agent reproduit le bug via le test bench, un autre explore le code sync, un troisième vérifie la DB

Chaque teammate peut utiliser le test bench indépendamment et reporter via TaskCreate/SendMessage.

## After Running Tests

1. **Analyze the output** — new fields? missing data? pagination?
2. **Check the log** in `logs/fb-test-bench/` for full raw responses
3. **If you discover something new**, update in this order:
   - `logs/fb-test-bench/LEARNINGS.md` — append a dated one-liner (journal)
   - `docs/API-REFERENCE.md` — if it's a new field, format, or endpoint behavior
   - `docs/GOTCHAS.md` — if it's a new pitfall or silent bug
   - `docs/TROUBLESHOOTING.md` — if it's a new error pattern + fix
4. **Si le script est modifié** (nouvelle commande, nouvelle option, changement de comportement) → mettre à jour ce SKILL.md (tables "Available Commands" et "Options") pour rester synchronisé avec `scripts/fb-test-bench.ts`

## Deep Reference

- [API Reference](docs/API-REFERENCE.md) — All endpoints, fields, formats, response examples
- [Gotchas](docs/GOTCHAS.md) — 12 critical pitfalls that cause silent bugs
- [Troubleshooting](docs/TROUBLESHOOTING.md) — Common errors and how to fix them

## Key Files in Project

| File | Purpose |
|---|---|
| `scripts/fb-test-bench.ts` | Test bench CLI |
| `src/lib/facebook/client.ts` | FacebookClient HTTP (retry, rate limits) |
| `src/lib/facebook/errors.ts` | FacebookApiError, safeResponseJson |
| `src/lib/facebook/types.ts` | Response types |
| `src/lib/security/token-cipher.ts` | AES-256-GCM encrypt/decrypt |
| `src/lib/facebook/sync/` | Data sync helpers (campaigns, creatives, insights) |
