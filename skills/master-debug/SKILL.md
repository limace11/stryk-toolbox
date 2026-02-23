---
name: "Master Debug"
description: "Systematic debug workflow for complex bugs. Use when investigating runtime errors, intermittent issues, or unclear failures. Explores codebase with parallel agents, collects logs, performs root cause analysis, researches official solutions, and produces a detailed resolution plan. Does NOT write code - only proposes clean, validated solutions for approval."
---

# Master Debug

## What This Skill Does

Systematically investigates bugs without writing code. This skill:

1. **Understands** - Restates bug, identifies expected vs actual behavior
2. **Reproduces** - Documents exact reproduction steps
3. **Collects Logs** - Proposes strategic log placement, asks user to send logs
4. **Explores** - Launches parallel agents to gather context
5. **Analyzes** - Evidence-based root cause analysis with hypotheses
6. **Researches** - Finds official solutions (no hacks)
7. **Proposes** - Detailed resolution plan with validation strategy

**Output**: In-chat analysis with recommended solution and implementation plan. **No code written**.

## Prerequisites

- Bug report or technical issue from user
- Access to codebase for exploration
- User available to provide logs when requested

## When to Use

✅ **Use this skill when:**
- Runtime errors or exceptions
- Intermittent/flaky bugs
- Performance issues
- Unclear failure causes
- Complex multi-component bugs
- Need to understand before fixing

❌ **Don't use when:**
- Simple typo or obvious fix
- Feature request (use `/feature-planner`)
- User already knows the solution
- Quick config change needed

---

## Quick Start

### Typical Flow

```markdown
User: "The form submission fails randomly, about 30% of the time"

Claude: [Invokes master-debug skill]
1. Restates problem, asks clarifying questions
2. Documents reproduction steps
3. Proposes log placement, asks user to reproduce and send logs
4. Launches parallel exploration agents
5. Analyzes evidence, forms hypotheses
6. Researches official solutions
7. Presents resolution plan for approval

Output: Detailed analysis + implementation plan (no code yet)
```

### Typical Output

```markdown
# 🐛 Bug Analysis: Intermittent Form Submission Failure

## Root Cause
Race condition in async state update - evidence shows...

## Recommended Solution
Add proper await sequencing in handleSubmit...

## Implementation Plan
1. Add logs to confirm
2. Modify src/components/Form.tsx:45-67
3. Add unit test for race condition
4. Validate with 10x reproduction test

❌ NO CODE WRITTEN YET — Awaiting approval
```

---

## Step-by-Step Workflow

### Step 1: Understand the Problem

**Before doing anything:**

- **Restate the bug** in your own words to confirm understanding
- **Identify the gap:**
  - Expected behavior vs Actual behavior
  - Where it happens (component, file, API, client/server)
  - User impact (critical, major, minor)
- **If unclear** → ask questions before continuing

**Create TodoWrite tracking:**

```markdown
- [ ] Understand problem scope
- [ ] Reproduce bug
- [ ] Collect logs
- [ ] Analyze root cause
- [ ] Research solutions
- [ ] Propose plan
```

---

### Step 2: Reproduction Steps

**Critical:** A bug that can't be reproduced can't be debugged properly.

**Ask the user for:**

- **Exact steps to reproduce** (user actions, API calls)
- **Environment details:**
  - Dev/staging/production
  - Browser/OS (if frontend)
  - Node version (if backend)
- **Frequency:**
  - 100% reproducible?
  - Intermittent (race condition, timing)?
  - Only in specific conditions?
- **Sample data** or test case that triggers the bug

**If reproduction steps are unclear → ask before continuing.**

---

### Step 3: Logs Collection

**Your approach:**

1. **Identify key code paths** involved in the bug
2. **Propose strategic log placement:**
   - Before/after critical operations
   - Inside error boundaries
   - At function entry/exit points
   - Around external API calls
   - In try/catch blocks
3. **Ask user to:**
   - Add these logs (provide exact console.log statements)
   - Reproduce the bug
   - Send you the complete logs

**Example log statements to provide:**

```ts
console.log("[DEBUG] Function entry:", { userId, params });
try {
  // operation
  console.log("[DEBUG] Operation success:", result);
} catch (error) {
  console.log("[DEBUG] Operation failed:", error.message, error.stack);
}
```

---

### Step 4: Context Collection with Parallel Agents

**Launch multiple Task agents in ONE message:**

**Agent 1: File Explorer**
```javascript
Task({
  subagent_type: "Explore",
  description: "Find files related to bug",
  prompt: `Explore the codebase with thoroughness 'medium'.
Find all files related to [feature/component].
Return: file paths, key functions, dependencies.`
})
```

**Agent 2: Error Search**
```javascript
Task({
  subagent_type: "Explore",
  description: "Search for error patterns",
  prompt: `Search for error messages containing '[error text]'.
Find where they originate and what triggers them.`
})
```

**Agent 3: Git History**
```javascript
Task({
  subagent_type: "general-purpose",
  description: "Check recent changes",
  prompt: `Check git log for recent changes to [component] in the last 2 weeks.
Look for commits that might have introduced the bug.`
})
```

**Direct Investigation** (for specific files):
- **Read** relevant files directly
- **Grep** for specific patterns
- **Glob** to find related files

---

### Step 5: Root Cause Analysis

Based on logs and context, list **all possible root causes**.

For each hypothesis, document:

| Element | Description |
|---------|-------------|
| **Hypothesis** | Clear statement of suspected cause |
| **Why plausible** | Technical reasoning based on evidence |
| **Supporting evidence** | Logs, code inspection, stack traces |
| **How to validate** | Test that would prove it |
| **How to disprove** | Test that would disprove it |

**Example:**

```markdown
### Hypothesis 1: Race condition in async state update

**Why plausible:**
- Logs show inconsistent timing between API response and state update
- Bug is intermittent (70% reproduction rate)

**Supporting evidence:**
- Stack trace shows Promise.all() with unhandled rejection
- Code has multiple setState calls without proper await

**Validation test:**
- Add sequential await to each setState
- If bug disappears, hypothesis confirmed

**Disprove test:**
- Add mutex/lock around state updates
- If bug persists, it's not a race condition
```

---

### Step 6: Web Research (Only When Necessary)

Use **WebSearch** only if:
- Root cause involves framework/library behavior
- Need to verify API documentation
- Checking for known issues in dependencies

**Requirements:**
- **Official sources only:**
  - Official documentation
  - Framework GitHub issues (with resolution)
  - Official blog posts from maintainers
- **No hacks, no workarounds, no unverified forum posts**

**Document findings:**

```markdown
### Web Research Summary

**Source:** React Documentation - useEffect cleanup
**URL:** https://react.dev/reference/react/useEffect
**Relevance:** Explains cleanup behavior in StrictMode
**Key insight:** Double invocation is expected in dev mode
```

---

### Step 7: Solution Proposals

List **all clean and valid potential solutions**.

For each solution:

| Field | Description |
|-------|-------------|
| 📝 **Description** | What the solution does |
| 📁 **Files impacted** | Specific files that would change |
| ⚙️ **Implementation** | Technical approach |
| ✅ **Pros** | Benefits, best practices alignment |
| ⚠️ **Cons** | Complexity, risks |
| 🧪 **Testing** | How to verify the fix |
| ⏱️ **Effort** | Small (<1h), Medium (1-4h), Large (>4h) |
| ⭐ **Recommended?** | Yes/No + reasoning |

---

### Step 8: Final Resolution Plan

Choose the **best long-term solution** (not a workaround).

**Include:**

1. **Solution Overview**
   - Chosen solution and reasoning
   - Alternatives considered and rejected

2. **Implementation Steps**
   - Preparation (logs, failing test)
   - Files to modify with line numbers
   - Specific changes to make
   - Testing strategy
   - Deployment considerations

3. **Risk Assessment**
   - Probability and impact
   - Mitigation strategies
   - Rollback plan

4. **Validation Checklist**
   - Bug no longer reproduces (test 10x)
   - All existing tests pass
   - New tests added
   - Logs confirm correct behavior

---

## Final Output Format

```markdown
# 🐛 Bug Analysis: [Bug Title]

## 1. Problem Understanding
- **Expected:** [behavior]
- **Actual:** [behavior]
- **Impact:** Critical/Major/Minor
- **Environment:** [details]

## 2. Reproduction
- [Steps...]
- Frequency: [100% / intermittent]

## 3. Evidence Collected
- **Logs:** [key findings]
- **Code analysis:** [relevant paths]
- **Recent changes:** [if relevant]

## 4. Root Cause
**Confirmed:** [hypothesis with evidence]
**Ruled out:** [other hypotheses]

## 5. Solutions Evaluated
[Table with pros/cons]

## 6. Recommended Solution
**Approach:** [chosen solution]
**Why:** [reasoning]

**Implementation plan:**
[Step-by-step]

**Testing strategy:**
[How to validate]

**Risks & mitigation:**
[Assessment]

## 7. Next Steps
1. User approves plan
2. Add logs if needed
3. Implement fix following plan
4. Validate with checklist

---
❌ **NO CODE WRITTEN YET** — Awaiting approval
```

---

## Important Rules

- **Always use TodoWrite** to track investigation
- **Always ask for logs** for complex bugs
- **Use real Task subagents** (Explore, general-purpose)
- **Prioritize reproduction** — can't fix what you can't reproduce
- **Evidence over assumptions** — every hypothesis needs proof
- **Long-term solutions over hacks** — no quick fixes creating tech debt
- **Plan before code** — resist urge to fix immediately

---

## Related Resources

- [Hypothesis Template](docs/HYPOTHESIS-TEMPLATE.md) - Root cause analysis format
- [Log Patterns](docs/LOG-PATTERNS.md) - Strategic logging examples
- [Solution Evaluation](docs/SOLUTION-EVALUATION.md) - Comparison criteria
