---
name: "Orchestrated Feature Planner"
description: "Multi-agent orchestrated workflow for battle-tested feature planning. Use when planning complex features, implementing new functionality requiring architecture decisions, or when you want a thoroughly reviewed implementation plan with challenger feedback and best practices research."
---

# Orchestrated Feature Planner

## What This Skill Does

Creates **battle-tested feature plans** through a multi-agent orchestrated workflow:

1. **Planner Agent** creates the initial feature plan
2. **Challenger Agent** critically reviews and finds weaknesses
3. **Research Phase** gathers best practices from the web
4. **Revision Phase** integrates all feedback
5. **User Q&A** addresses remaining questions
6. **Final Plan** ready for implementation

This produces a `FEATURE-PLAN-[NAME]-FINAL.md` that has been stress-tested before any code is written.

## When to Use This Skill

- Planning **complex features** with multiple components
- Features requiring **architectural decisions**
- When you want a **peer-reviewed plan** before implementation
- Projects where **best practices research** would improve quality
- Features with **unknown edge cases** or security considerations

## Workflow Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                    ORCHESTRATOR (Claude Code)                   │
└─────────────────────────────────────────────────────────────────┘
                              │
        ┌─────────────────────┼─────────────────────┐
        ▼                     │                     │
┌───────────────┐             │             ┌──────────────────┐
│  PLANNER      │             │             │  CHALLENGER      │
│  AGENT        │─────────────┼────────────▶│  AGENT           │
│               │   FEATURE-  │             │                  │
│  Creates      │   PLAN.md   │             │  Reviews &       │
│  initial plan │             │             │  critiques plan  │
└───────────────┘             │             └──────────────────┘
        ▲                     │                     │
        │                     │                     │
        │           PLAN-REVIEW.md                  │
        │                     │                     │
        └─────────────────────┴─────────────────────┘
                              │
                              ▼
                    ┌───────────────┐
                    │  REVISION     │
                    │  PHASE        │
                    │               │
                    │  + Web Search │
                    │  + User Q&A   │
                    └───────────────┘
                              │
                              ▼
                    FEATURE-PLAN-FINAL.md
```

---

## Quick Start

### Basic Usage

```
/orchestrated-feature-planner Add user authentication with OAuth2
```

Claude Code will automatically:
1. Launch a Planner agent to create the initial plan
2. Launch a Challenger agent to review it
3. Research best practices online
4. Revise based on feedback
5. Ask you remaining questions
6. Deliver a final, battle-tested plan

### Expected Output

- `FEATURE-PLAN-[NAME].md` - Initial plan
- `FEATURE-PLAN-[NAME]-FINAL.md` - Battle-tested final plan

---

## The 6 Phases Explained

### Phase 1: Initial Planning

**Agent**: `feature-planner` (specialized)

**What happens**:
- Explores the codebase with parallel Explore agents
- Reads 3+ similar files to understand patterns
- Creates comprehensive plan with 9 sections:
  1. Overview
  2. Requirements
  3. Technical Design
  4. Implementation Steps
  5. File Changes
  6. Testing Strategy
  7. Security Considerations
  8. Open Questions
  9. Acceptance Criteria

**Output**: `FEATURE-PLAN-[NAME].md`

### Phase 2: Challenge Review

**Agent**: `general-purpose` (with challenge focus)

**What happens**:
- Reads the entire plan thoroughly
- Validates assumptions against codebase
- Researches industry best practices
- Identifies issues by severity:
  - 🔴 **Critical**: Must fix before implementation
  - 🟠 **Major**: Should fix, significant impact
  - 🟡 **Minor**: Nice to have, low impact
  - 🔵 **Questions**: Need clarification

**Focus areas**:
- Security vulnerabilities
- Performance concerns
- Scalability issues
- Missing edge cases
- Deviation from codebase patterns
- Better approaches in industry

**Output**: Structured review with issues and suggestions

### Phase 3: Best Practices Research

**Tools**: `WebSearch`, `WebFetch`

**What happens**:
- For each Critical/Major issue, research solutions
- Consult official documentation
- Find industry-standard patterns
- Gather code examples

**Sources prioritized**:
- Official docs (Next.js, React, Prisma, etc.)
- Security guidelines (OWASP)
- Well-known tech blogs
- GitHub issues with official responses

**Output**: Research summary with source URLs and recommendations

### Phase 4: Plan Revision

**Actor**: Orchestrator (main Claude Code)

**What happens**:
- Addresses each issue from the review
- Incorporates research findings
- Updates the plan with:
  - Fixes for all Critical/Major issues
  - Improved patterns based on research
  - Better error handling
  - Enhanced security considerations
  - Updated testing strategy

**Output**: Revised plan sections

### Phase 5: User Questions

**Tool**: `AskUserQuestion`

**What happens**:
- Compiles questions that truly need user input
- Presents options with recommendations
- Gathers decisions on:
  - Business requirements
  - UX preferences
  - Trade-off decisions
  - Scope clarifications

### Phase 6: Final Plan

**Output**: `FEATURE-PLAN-[NAME]-FINAL.md`

Contains:
- Revision history (v1 → v2 → v3)
- Challenge summary (issues found/resolved)
- Best practices integrated (with sources)
- User decisions documented
- Complete implementation roadmap

---

## Example Session

### Input
```
/orchestrated-feature-planner Add real-time notifications with WebSocket
```

### Process Summary

| Phase | Agent | Output |
|-------|-------|--------|
| 1. Initial Plan | Planner | FEATURE-PLAN-NOTIFICATIONS.md |
| 2. Challenge | Challenger | 2 Critical, 3 Major issues |
| 3. Research | Web Search | 4 best practices found |
| 4. Revision | Orchestrator | All critical/major fixed |
| 5. User Q&A | You | 2 decisions made |
| 6. Final | Orchestrator | FEATURE-PLAN-NOTIFICATIONS-FINAL.md |

### Quality Metrics

```
Issues Found:     2 Critical, 3 Major, 1 Minor
Issues Resolved:  All Critical ✅, All Major ✅
Best Practices:   4 sources integrated
User Decisions:   2 questions answered
```

---

## Advanced Usage

### Skip Research Phase

For simple, well-understood features:
```
When invoking, tell Claude: "Skip the research phase, this is a simple feature"
```

### Multiple Challengers

For critical features, request parallel challengers:
```
"Run 2 challenger agents in parallel focusing on security and performance"
```

### Focus Areas

Request specific focus:
```
/orchestrated-feature-planner Add payment processing
Focus the challenger on: security, PCI compliance, error handling
```

---

## Output File Structure

### FEATURE-PLAN-[NAME]-FINAL.md

```markdown
# Feature Plan: [Feature Name] — FINAL

**Status:** Approved for Implementation
**Created:** [Date]
**Author:** Claude Code with /orchestrated-feature-planner
**Review:** Challenger-reviewed, Research-backed

---

## Revision History

| Version | Date   | Changes                  |
|---------|--------|--------------------------|
| v1.0    | [Date] | Initial plan             |
| v2.0    | [Date] | Post-challenge revision  |
| v3.0    | [Date] | User feedback integrated |

---

## Challenge Summary

**Issues Found:** X Critical, Y Major, Z Minor
**All Critical/Major Issues:** Resolved ✅

### Key Improvements from Review:
- [Improvement 1]
- [Improvement 2]

### Best Practices Integrated:
- [Practice 1] - Source: [URL]
- [Practice 2] - Source: [URL]

---

[... Complete plan content ...]
```

---

## Next Steps After Planning

Once you have `FEATURE-PLAN-[NAME]-FINAL.md`:

1. **Review** the final plan
2. **Approve** or request refinements
3. **Implement** using: `/apply-plan FEATURE-PLAN-[NAME]-FINAL.md`

---

## Philosophy

> "A plan that survives challenge is a plan worth implementing."

This workflow ensures that:
- **No single point of failure** in planning
- **Multiple perspectives** catch blind spots
- **Research-backed decisions** follow best practices
- **User alignment** before implementation
- **Documentation** of the planning process

---

## Related Skills

- `/feature-planner` - Single-agent planning (simpler, faster)
- `/challenge-plan` - Challenge an existing plan
- `/apply-plan` - Implement a completed plan

## Troubleshooting

### Issue: Planner takes too long
**Cause**: Large codebase exploration
**Solution**: Provide more context in your request to narrow scope

### Issue: Too many minor issues
**Cause**: Challenger being overly thorough
**Solution**: Ask to "focus on Critical and Major issues only"

### Issue: Research finds no results
**Cause**: Niche technology or internal patterns
**Solution**: Rely on codebase patterns instead, skip research phase
