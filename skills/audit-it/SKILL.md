---
name: "Audit-It"
description: "Deep code audit workflow analyzing security, scalability, maintainability, duplication, and simplification opportunities. Use when reviewing code quality, before major refactoring, after rapid development to check tech debt, or for security reviews. Outputs scored report with prioritized recommendations. Does NOT modify code."
---

# Audit-It — Comprehensive Code Analysis

## What This Skill Does

Performs a **deep audit** of a component or code area with **parallel analysis agents**, producing a **scored report** with prioritized recommendations.

**Key principle**: This is an **audit only** — no code changes are made.

### Audit Dimensions

| Dimension | Weight | What It Analyzes |
|-----------|--------|------------------|
| 🔐 Security | 25% | Vulnerabilities, auth, input validation, OWASP Top 10 |
| 📈 Scalability | 20% | N+1 queries, caching, async ops, resource management |
| 🛠 Maintainability | 25% | Code organization, types, error handling, tests |
| 📋 Duplication | 15% | Copy-paste code, repeated patterns, dead code |
| ✨ Simplicity | 15% | Over-engineering, unnecessary complexity, outdated patterns |

---

## When to Use This Skill

✅ **Use /audit-it when:**
- Quality review of a specific component/feature needed
- Before major refactoring to understand current state
- After rapid development to check for tech debt
- Security review needed for sensitive code
- Performance concerns about a specific area
- Onboarding to understand code quality of an area

❌ **Don't use when:**
- Simple bug fix → use `/master-debug` instead
- New feature needed → use `/feature-planner` instead
- Quick code review (1-2 files) → just read and comment
- User wants immediate fixes (audit is read-only)

---

## Quick Start

```
/audit-it src/lib/generation.ts
```

Or for a broader scope:

```
/audit-it the authentication system
```

### Expected Output

A comprehensive report displayed in chat with:
- Overall score (X.X/10)
- Per-dimension scores and findings
- Prioritized recommendations (P0→P3)
- Questions for discussion
- Suggested next steps

---

## Workflow Overview

```
1. Initialize    → Create tracking todos
2. Self-Question → Identify key concerns to investigate
3. Explore       → Launch 5 parallel analysis agents
4. Analyze       → Deep dive with Grep/Read
5. Score         → Rate each dimension (1-10)
6. Synthesize    → Generate comprehensive report
7. Present       → Show findings + recommendations
```

---

## The 5 Parallel Analysis Agents

When you run `/audit-it`, Claude Code launches **5 specialized agents in parallel**:

### Agent 1: Security Scanner
Searches for:
- Input validation issues
- SQL injection risks
- XSS vulnerabilities
- Authentication/authorization gaps
- Exposed secrets
- CSRF vulnerabilities
- Insecure dependencies
- Sensitive data exposure

### Agent 2: Scalability Analyzer
Searches for:
- N+1 query problems
- Missing database indexes
- Blocking operations
- Memory-intensive operations
- Missing caching opportunities
- Unbounded queries
- Resource exhaustion risks
- Inefficient algorithms

### Agent 3: Maintainability Reviewer
Evaluates:
- Code organization
- Naming conventions
- Function/component size
- Type safety
- Error handling
- Documentation
- Convention compliance
- Test coverage

### Agent 4: Duplication Detector
Finds:
- Copy-pasted code blocks
- Repeated patterns
- Duplicate utility functions
- Similar API calls
- Repeated styling patterns
- Dead code
- Redundant type definitions

### Agent 5: Simplification Scout
Looks for:
- Over-engineered solutions
- Unnecessary complexity
- Outdated patterns
- Verbose code
- Premature optimization
- Unused features
- Configuration overhead

---

## Scoring System

### Score Scale

| Score | Level | Description |
|-------|-------|-------------|
| 9-10 | Excellent | Best practices, minimal issues, production-ready |
| 7-8 | Good | Minor issues, generally well-written |
| 5-6 | Acceptable | Some concerns, needs attention |
| 3-4 | Poor | Significant issues, should be addressed |
| 1-2 | Critical | Major problems, immediate action required |

### Overall Score Calculation

```
Overall = (Security × 0.25) + (Scalability × 0.20) +
          (Maintainability × 0.25) + (Duplication × 0.15) +
          (Simplicity × 0.15)
```

---

## Priority Classification

| Priority | Criteria | Action Timeline |
|----------|----------|-----------------|
| **P0** | Security vulnerabilities, data loss risk | Immediate |
| **P1** | Performance blockers, major maintainability | Short-term |
| **P2** | Code quality improvements, moderate refactoring | Medium-term |
| **P3** | Nice-to-have improvements, minor optimizations | When convenient |

---

## Report Structure

The final report includes:

```markdown
# 🔍 Code Audit Report: [Target Name]

## 📊 Executive Summary
- Overall Score: X.X/10
- Dimension scores table with status indicators
- Key strengths
- Critical concerns

## 🔐 Security Analysis
- Score and findings
- Security checklist status

## 📈 Scalability Analysis
- Score and findings
- Scalability checklist status

## 🛠 Maintainability Analysis
- Score and findings
- Maintainability checklist status

## 📋 Duplication Analysis
- Score and findings
- Metrics (duplicate blocks, redundant lines)

## ✨ Simplification Opportunities
- Score and findings
- Complexity indicators

## 🎯 Prioritized Recommendations
- P0: Immediate action required
- P1: Short-term improvements
- P2: Medium-term refactoring
- P3: Nice-to-have

## ❓ Questions for Discussion
- Business questions
- Technical decisions needed

## 📁 Files Analyzed
- File list with line counts and finding counts

## 🔄 Suggested Next Steps
```

---

## Self-Questioning Phase

Before exploring, the audit identifies key questions to answer:

### Security Questions
- Is user input properly validated?
- Are there SQL injection, XSS, or CSRF vulnerabilities?
- Is authentication/authorization properly implemented?
- Are secrets exposed in code?

### Scalability Questions
- Can this handle 10x/100x current load?
- Are there N+1 query problems?
- Is caching used appropriately?
- Are there blocking operations that should be async?

### Maintainability Questions
- Is the code easy to understand?
- Are there clear separation of concerns?
- Is error handling consistent?
- Does it follow project conventions?

### Duplication Questions
- Is there copy-pasted code?
- Are there similar patterns that could be unified?
- Is there dead code to remove?

### Simplification Questions
- Is there over-engineering?
- Are there unnecessary abstractions?
- Can complex logic be simplified?

---

## Pattern Search

The audit also searches for common issues:

```bash
# Outstanding tasks
Grep "// TODO"

# Known issues
Grep "// FIXME"

# Workarounds
Grep "// HACK"

# Type safety issues
Grep "any" (in .ts files)

# Bypassed linting
Grep "eslint-disable"

# Debug statements left in
Grep "console.log"

# TypeScript suppressions
Grep "@ts-ignore"
```

---

## What Tools Are Used

### ✅ Used in Audit
- **Task** (with parallel agents) - Analysis
- **Read** - Examine specific files
- **Grep/Glob** - Pattern search
- **WebSearch** - Best practices research (if needed)

### ❌ NOT Used in Audit
- **Edit/Write** - This is audit only, no changes
- **Bash** for running tests - Save for after audit
- Implementing any fixes

---

## Example Session

### Input
```
/audit-it src/lib/generation.ts
```

### Output Summary

```
# 🔍 Code Audit Report: generation.ts

## 📊 Executive Summary

### Overall Score: 6.8/10 — Acceptable

| Dimension          | Score | Status |
|--------------------|-------|--------|
| 🔐 Security        | 7/10  | 🟢     |
| 📈 Scalability     | 5/10  | 🟡     |
| 🛠 Maintainability | 8/10  | 🟢     |
| 📋 Duplication     | 6/10  | 🟡     |
| ✨ Simplicity      | 7/10  | 🟢     |

**Key Strengths:**
- Good type safety with TypeScript
- Clear function naming

**Critical Concerns:**
- N+1 query in batch processing loop
- Missing rate limiting for API calls
```

---

## After the Audit

Once you have the report:

1. **Address P0 issues** — Security and critical bugs first
2. **Plan P1 improvements** — Schedule for next sprint
3. **Create tickets for P2** — Add to backlog
4. **Document P3 decisions** — Decide what to keep/defer

Ask Claude: "Help me implement the P0 recommendations" to start fixing.

---

## Philosophy

> "A good audit reveals truth, not just problems. Celebrate strengths while identifying opportunities for improvement."

### Audit Principles

- **Be objective** — Report facts, not opinions
- **Provide evidence** — Every finding needs proof
- **Prioritize clearly** — Help user know what matters most
- **Be constructive** — Findings should lead to improvements
- **Ask questions** — Some decisions need user input
- **Score fairly** — Use consistent criteria

---

## Related Skills

- `/master-debug` - For debugging specific issues
- `/feature-planner` - For planning new features
- `/challenge-plan` - For reviewing implementation plans
- `/go-to-prod` - For fixing all errors before deployment

## Troubleshooting

### Issue: Audit scope too broad
**Solution**: Specify exact files or folders: `/audit-it src/components/Auth/`

### Issue: Too many minor findings
**Solution**: Ask to "focus on P0 and P1 issues only"

### Issue: Missing context about business requirements
**Solution**: Provide context: `/audit-it src/lib/payments.ts - this handles Stripe subscriptions`
