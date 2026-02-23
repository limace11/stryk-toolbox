---
name: "Go To Prod"
description: "Auto-fix all TypeScript, ESLint, and Prettier errors with massive parallelization (30-50 agents), then commit and push. Use when preparing for production, before merging, or when CI fails. TURBO mode: 1 agent per file for maximum speed (~8s for 50 errors)."
---

# Go To Prod — Optimized Auto-Fix & Deploy

## What This Skill Does

Fixes **all TypeScript, ESLint, and Prettier errors** using **3-tier parallelization**, then commits and pushes.

### Optimized Pipeline

```
1. Diagnose    → Run format + lint + ts IN PARALLEL
2. Classify    → Sort errors into 3 tiers by complexity
3. Fix Tier 1  → Direct Edit (instant, $0) - trivial fixes
4. Fix Tier 2  → Haiku agents in parallel - simple fixes
5. Fix Tier 3  → Sonnet agents in parallel - complex fixes
6. Verify      → Re-run checks (parallel)
7. Test        → Run unit + E2E tests (port 3010 isolated)
8. Commit      → Stage, commit, push
```

**Speed gains**:
- Parallel diagnosis: ~2x faster
- Tier 1 direct edits: 352x faster than spawning agents
- More agents in parallel: ~3x faster for large codebases

---

## 3-Tier Error Classification

### Tier 1: Instant Fixes (Direct Edit, <1ms, $0)

Fix these **directly with Edit tool** - no agent needed:

| Error Type | Example | Fix |
|------------|---------|-----|
| Unused imports | `'foo' is defined but never used` | Delete the import line |
| console.log | `Unexpected console statement` | Delete the line |
| Missing semicolon | `Missing semicolon` | Add `;` |
| Trailing spaces | `Trailing spaces not allowed` | Trim line |
| Empty blocks | `Empty block statement` | Add `// intentional` or remove |
| Debugger | `Unexpected debugger statement` | Delete line |
| Unused vars (simple) | `'x' is assigned but never used` | Delete or prefix with `_` |

**Rule**: If fix is < 5 characters change on 1 line → Tier 1

### Tier 2: Fast Fixes (Haiku Agent, ~500ms, $0.0002)

Spawn **Haiku model** Snipper agents for:

| Error Type | Example |
|------------|---------|
| Missing return types | `Missing return type on function` |
| Explicit any | `Unexpected any. Specify a different type` |
| Missing async | `Promise returned but not awaited` |
| Simple type errors | `Type 'string \| undefined' not assignable to 'string'` |
| Prefer const | `'x' is never reassigned. Use const` |
| Missing key prop | `Missing key prop for element in iterator` |

**Rule**: If fix requires reading context of 1-2 lines → Tier 2

### Tier 3: Complex Fixes (Sonnet Agent, 2-5s, $0.003+)

Spawn **Sonnet model** Snipper agents for:

| Error Type | Example |
|------------|---------|
| Type mismatches | `Type 'X' is not assignable to type 'Y'` (requires understanding types) |
| Missing properties | `Property 'foo' does not exist on type 'Bar'` |
| Generic type errors | Complex generic constraints |
| Refactoring needed | Multiple related errors in same function |
| Import resolution | `Cannot find module` (needs codebase search) |

**Rule**: If fix requires understanding broader context → Tier 3

---

## Execution Strategy

### Phase 1: Parallel Diagnosis

Run ALL checks simultaneously in ONE Bash call:

```bash
# Run in parallel with &, capture all output
(pnpm format 2>&1 | head -100) & \
(pnpm lint 2>&1 | head -200) & \
(pnpm ts 2>&1 | head -200) & \
wait
```

Or launch 3 separate Bash tools in the same message.

### Phase 2: Classify & Count

Parse errors and classify:

```
📊 Error Classification:
- Tier 1 (instant): 12 errors (unused imports, console.log)
- Tier 2 (haiku): 8 errors (missing types, prefer const)
- Tier 3 (sonnet): 5 errors (type mismatches, missing props)

Total: 25 errors across 15 files
```

### Phase 3: Fix Tier 1 Directly

**Main agent fixes these directly** using Edit tool:

```
🔧 Fixing 12 Tier 1 errors directly...

✓ Removed unused import 'lodash' from src/utils/helpers.ts:3
✓ Removed console.log from src/api/auth.ts:45
✓ Removed unused var '_temp' from src/lib/cache.ts:12
[...]

✅ Tier 1 complete (12/12 fixed in <2 seconds)
```

### Phase 4: Launch Tier 2 Agents (Parallel)

Launch Haiku Snipper agents - **10+ agents OK** since they're fast:

```javascript
// All in ONE message, run_in_background: true
Task({ subagent_type: "Snipper", model: "haiku", prompt: "Fix: src/api/auth.ts - add return type line 23, 45, 67" })
Task({ subagent_type: "Snipper", model: "haiku", prompt: "Fix: src/lib/db.ts - add explicit types line 12, 34" })
Task({ subagent_type: "Snipper", model: "haiku", prompt: "Fix: src/utils/*.ts - prefer const errors (5 files)" })
// ... more agents
```

### Phase 5: Launch Tier 3 Agents (Parallel)

Launch Sonnet Snipper agents for complex fixes:

```javascript
// All in ONE message with Tier 2, run_in_background: true
Task({ subagent_type: "Snipper", model: "sonnet", prompt: "Fix type mismatch: src/features/auth/login.ts:42 - Type 'User | null' not assignable to 'User'" })
Task({ subagent_type: "Snipper", model: "sonnet", prompt: "Fix missing property: src/components/Form.tsx - 'onSubmit' missing on Props" })
```

### Phase 6: Verify (Parallel)

```bash
pnpm lint && pnpm ts
```

If errors remain → classify remaining and repeat phases 3-5.

### Phase 7: Run Tests

Run ALL tests before committing:

```bash
# Unit & Integration tests (fast, ~3s)
pnpm test:run

# E2E tests (uses isolated server on port 3010)
pnpm test:e2e
```

**If tests fail:**
1. Show failing test names and errors
2. Fix the failures (spawn Snipper agents if needed)
3. Re-run tests until all pass
4. Only then proceed to commit

**Note**: E2E tests automatically start a dedicated server on port 3010 (isolated from dev on 3000).

### Phase 8: Commit & Push

```bash
git add . && git diff --cached --stat
git commit -m "fix(lint): resolve TypeScript and ESLint errors"
git push
```

---

## Quick Start

```
/go-to-prod
```

### Expected Output

```
📋 Phase 1: Parallel diagnosis...
   lint: 18 errors | ts: 7 errors | Total: 25

📊 Phase 2: Classification
   Tier 1 (instant): 10 errors
   Tier 2 (haiku):   9 errors
   Tier 3 (sonnet):  6 errors

🔧 Phase 3: Fixing Tier 1 directly... ✅ (10/10, 1.2s)

🚀 Phase 4-5: Launching 8 parallel agents...
   - 5x Haiku agents (Tier 2)
   - 3x Sonnet agents (Tier 3)
   ⏳ Working...

✅ Phase 6: Verification
   lint: 0 errors | ts: 0 errors

🧪 Phase 7: Running tests...
   Unit/Integration: 109 passed (3s)
   E2E (port 3010):  15 passed (45s)

📝 Phase 8: Committing...
   git push ✅

🎉 Done! 25 errors fixed, all tests pass, code is production-ready.
```

---

## Parallelization Strategy: MAXIMUM AGGRESSION

### The Only Real Limit: File Conflicts

Two agents cannot edit the same file simultaneously. That's the ONLY constraint.

**Strategy**: **1 agent = 1 file** (or group of files with same error type)

### Recommended Parallelization

| Codebase Size | Errors | Agents | Strategy |
|---------------|--------|--------|----------|
| Small (<20 files) | <15 | 10-15 | 1 agent per file |
| Medium (20-50 files) | 15-40 | 20-30 | 1 agent per file |
| Large (50+ files) | 40+ | **30-50** | 1 agent per file, batch similar |

### Example: 50 Errors Across 35 Files

```
🚀 Launching 35 agents in parallel:

Agent 1:  src/api/auth.ts (3 errors)
Agent 2:  src/api/users.ts (2 errors)
Agent 3:  src/api/products.ts (1 error)
Agent 4:  src/lib/db.ts (2 errors)
Agent 5:  src/lib/cache.ts (1 error)
...
Agent 35: src/components/Footer.tsx (1 error)

⏳ All 35 agents working simultaneously...
✅ Done in ~8 seconds (vs ~60s sequential)
```

### Why Not 100 Agents?

- **Diminishing returns**: After ~40 agents, coordination overhead increases
- **Context limits**: Each agent response adds to conversation context
- **File conflicts**: More agents = higher chance of conflicts on shared files

### Turbo Mode Rules

1. **NEVER batch multiple files to reduce agent count** - spawn more agents instead
2. **1 file = 1 agent** unless file has trivial error (then direct Edit)
3. **Skip tier classification** if you want speed - just spawn all as Sonnet
4. **Launch ALL agents in ONE message** - critical for true parallelism

---

## Speed Comparison

| Mode | 50 Errors / 35 Files | Time | Strategy |
|------|----------------------|------|----------|
| Sequential | 1 agent at a time | ~5 min | Slow, safe |
| Batched (old) | 5 agents × 10 errors | ~45s | Conservative |
| Tiered | 15 agents mixed | ~20s | Balanced |
| **TURBO** | **35 agents (1 per file)** | **~8s** | Maximum speed |

**TURBO mode**: Don't batch, don't tier, just spawn 1 agent per file and let them rip.

---

## When to Use

✅ **Use /go-to-prod when:**
- Preparing code for production
- Before merging to main
- CI/CD fails on lint/type errors
- After major refactoring
- End of sprint cleanup

❌ **Don't use when:**
- Build errors exist (fix build first)
- Want to understand errors (use `/audit-it`)
- Single file issue (just ask directly)

**Note**: Tests are now run automatically in Phase 7. If tests fail, the skill will attempt to fix them before committing.

---

## Agent Prompt Templates

### Tier 2 (Haiku) Template
```
Fix these simple errors quickly:

src/path/file.ts:
- Line 23: Missing return type on function 'getData'
- Line 45: 'x' is never reassigned. Use const instead of let
- Line 67: Missing return type on function 'processItem'

Just add the types/fixes, no explanation needed.
```

### Tier 3 (Sonnet) Template
```
Fix this type error - may require understanding the types:

src/features/auth/login.ts:42
Error: Type 'User | null' is not assignable to type 'User'
Context: The function returns User but the query might return null

Read the file, understand the types, and fix appropriately.
Options: add null check, update return type, or use non-null assertion if safe.
```

---

## Troubleshooting

### Issue: Tier classification wrong
**Solution**: If a "Tier 1" fix fails, promote to Tier 2 and retry.

### Issue: Circular fixes (fix A breaks B)
**Solution**: Group related errors to same agent so it sees full context.

### Issue: Too many Tier 3 errors
**Solution**: Check if there's a root cause (missing type definition, wrong import). Fix root first.

---

## Related Skills

- `/audit-it` - Analyze before fixing
- `/auto-fix` - Legacy single-tier approach
- `/commit` - Just commit, no fixes

---

## TURBO MODE (Skip Tiers, Maximum Speed)

If you don't care about cost and want **maximum speed**:

```
/go-to-prod --turbo
```

Or just tell Claude: "Fix everything, spawn as many agents as needed, I don't care about cost"

### Turbo Execution

```
📋 Phase 1: Parallel diagnosis... (2s)
   Found 50 errors across 35 files

🚀 Phase 2: TURBO - Spawning 35 agents (1 per file)...

   Agent 1:  src/api/auth.ts → 3 errors
   Agent 2:  src/api/users.ts → 2 errors
   Agent 3:  src/api/products.ts → 1 error
   Agent 4:  src/lib/db.ts → 2 errors
   ...
   Agent 35: src/components/Footer.tsx → 1 error

   ⏳ 35 agents working in parallel...
   ✅ All agents completed (8 seconds)

📋 Phase 3: Verification... (3s)
   lint: 0 errors | ts: 0 errors

🧪 Phase 4: Tests... (48s)
   Unit/Integration: 109 passed
   E2E (port 3010):  15 passed

📝 Phase 5: Commit & push... (2s)
   ✅ Done!

🎉 50 errors fixed, all tests pass in ~60 seconds total
```

### Turbo vs Normal

| Aspect | Normal | TURBO |
|--------|--------|-------|
| Agent count | 5-15 | 30-50 |
| File batching | Yes | No (1 file = 1 agent) |
| Tier classification | Yes | No (all Sonnet) |
| Speed | Fast | **MAXIMUM** |

---

## Philosophy

> "The only limit is file conflicts. Everything else is just being conservative."

- **1 file = 1 agent** — Maximum parallelism
- **Don't batch** — Spawning agents is free
- **Skip classification** — Just fix everything
- **Verify once** — Trust the agents
