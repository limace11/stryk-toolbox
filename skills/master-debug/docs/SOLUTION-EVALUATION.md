# Solution Evaluation Criteria

Use this template to compare potential solutions and choose the best one.

## Solution Documentation Template

```markdown
## Solution [N]: [Short Name]

### Description
[What the solution does at a high level]

### Files Impacted
- `path/to/file1.ts:45-67` - [What changes]
- `path/to/file2.tsx:12` - [What changes]

### Implementation Approach
[Technical details of how to implement]

### Pros
- ✅ [Benefit 1]
- ✅ [Benefit 2]
- ✅ [Benefit 3]

### Cons
- ⚠️ [Drawback 1]
- ⚠️ [Drawback 2]

### Testing Strategy
- Unit: [What to test]
- Integration: [What to test]
- E2E: [What to test]
- Manual: [What to verify]

### Effort Estimate
[Small (<1h) | Medium (1-4h) | Large (>4h)]

### Risk Assessment
- Regression risk: [Low | Medium | High]
- Breaking changes: [Yes | No]
- Rollback complexity: [Simple | Medium | Complex]

### Recommended?
[Yes | No] - [Reasoning]
```

---

## Comparison Table

After documenting all solutions:

```markdown
| Criteria | Solution 1 | Solution 2 | Solution 3 |
|----------|------------|------------|------------|
| **Fixes root cause** | ✅ Yes | ⚠️ Partial | ✅ Yes |
| **Clean solution** | ✅ | ❌ Hack | ✅ |
| **Effort** | Medium | Small | Large |
| **Risk** | Low | Medium | Low |
| **Breaking changes** | No | No | Yes |
| **Maintainability** | High | Low | High |
| **Performance impact** | None | Negative | Positive |
| **Test coverage** | Easy | Hard | Medium |
| **Follows patterns** | ✅ | ❌ | ✅ |
| **Future-proof** | ✅ | ❌ | ✅ |
| **TOTAL SCORE** | 9/10 | 4/10 | 8/10 |
```

---

## Evaluation Criteria (Weighted)

### Must Have (Eliminatory)

If a solution fails any of these, eliminate it:

| Criterion | Description |
|-----------|-------------|
| **Fixes root cause** | Actually solves the problem, not just symptoms |
| **No security vulnerabilities** | Doesn't introduce new security issues |
| **No data loss risk** | Doesn't risk losing user data |
| **Technically feasible** | Can be implemented with current stack |

### Should Have (Weighted)

Score each 0-2 (0=bad, 1=acceptable, 2=good):

| Criterion | Weight | Description |
|-----------|--------|-------------|
| **Clean code** | x3 | Follows best practices, no hacks |
| **Maintainability** | x3 | Easy to understand and modify later |
| **Test coverage** | x2 | Can be properly tested |
| **Performance** | x2 | No negative performance impact |
| **Follows patterns** | x2 | Consistent with codebase conventions |
| **Effort** | x1 | Implementation complexity |
| **Risk** | x1 | Chance of regression |

---

## Red Flags to Avoid

Reject solutions that:

- ❌ **Add tech debt** - Quick fixes that need to be redone later
- ❌ **Use workarounds** - setTimeout, retries to hide issues
- ❌ **Copy-paste code** - Duplicate logic instead of refactoring
- ❌ **Ignore edge cases** - Only fix happy path
- ❌ **Skip validation** - Remove validation to "fix" errors
- ❌ **Hardcode values** - Magic numbers or strings
- ❌ **Disable features** - Turning off functionality to avoid bug
- ❌ **Swallow errors** - Catching and ignoring exceptions
- ❌ **Add global state** - Introducing shared mutable state
- ❌ **Break API contracts** - Changing response formats

---

## Green Flags to Prefer

Prefer solutions that:

- ✅ **Address root cause** - Fix the actual problem
- ✅ **Follow existing patterns** - Consistent with codebase
- ✅ **Are well-tested** - Easy to add unit/e2e tests
- ✅ **Have clear rollback** - Can revert if issues arise
- ✅ **Improve code quality** - Leave code better than before
- ✅ **Are documented** - Self-explanatory or commented
- ✅ **Handle edge cases** - Cover error scenarios
- ✅ **Are performant** - No negative impact on speed/memory
- ✅ **Use official APIs** - Rely on documented, stable interfaces
- ✅ **Are minimal** - Change only what's necessary

---

## Decision Framework

### Step 1: Eliminate

Remove solutions that fail "Must Have" criteria.

### Step 2: Score

Rate remaining solutions on "Should Have" criteria.

### Step 3: Compare

Create comparison table with weighted scores.

### Step 4: Validate

For top solution, verify:
- Does it really fix the root cause?
- What's the worst that could go wrong?
- Can we test it thoroughly?
- Can we roll back easily?

### Step 5: Document

Record the decision:

```markdown
## Final Decision

**Chosen Solution:** Solution 1 - [Name]

**Score:** 9/10

**Reasoning:**
- Fixes root cause completely
- Follows existing patterns
- Low risk, easy rollback
- Can be fully tested

**Rejected alternatives:**
- Solution 2: Too hacky, creates tech debt
- Solution 3: Breaking changes not worth the benefit

**Risks accepted:**
- [Any acknowledged risks with mitigation]
```

---

## Common Solution Patterns

### For Race Conditions
- Add proper async/await sequencing
- Implement mutex/lock
- Use useReducer instead of useState
- Debounce/throttle operations

### For State Bugs
- Fix useEffect dependencies
- Use useCallback/useMemo
- Lift state up
- Use state management library

### For API Errors
- Add proper error handling
- Implement retry logic (with backoff)
- Add loading/error states
- Validate responses

### For Memory Leaks
- Add cleanup functions
- Cancel requests on unmount
- Clear intervals/timeouts
- Unsubscribe from events

### For Performance Issues
- Memoize expensive computations
- Add pagination/virtualization
- Optimize database queries
- Implement caching
