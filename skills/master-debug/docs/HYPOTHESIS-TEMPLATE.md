# Hypothesis Template for Root Cause Analysis

Use this template to document each potential root cause hypothesis.

## Single Hypothesis Format

```markdown
### Hypothesis [N]: [Short descriptive title]

**Category:** [Race condition | State bug | API error | Config issue | Memory leak | etc.]

**Why plausible:**
- [Technical reasoning 1 based on evidence]
- [Technical reasoning 2 based on evidence]

**Supporting evidence:**
- Log: `[relevant log line or pattern]`
- Code: `[file:line]` - [what the code shows]
- Behavior: [observed behavior that supports this]

**Contradicting evidence (if any):**
- [Evidence that doesn't fit this hypothesis]

**Validation test:**
To prove this hypothesis:
1. [Specific action to take]
2. [Expected result if hypothesis is correct]

**Disprove test:**
To rule out this hypothesis:
1. [Specific action to take]
2. [Expected result if hypothesis is wrong]

**Confidence level:** [High | Medium | Low]
**Priority to investigate:** [1 | 2 | 3]
```

---

## Common Hypothesis Categories

### Race Condition

```markdown
### Hypothesis: Race condition in [component]

**Why plausible:**
- Bug is intermittent (not 100% reproducible)
- Timing-dependent behavior observed
- Multiple async operations on shared state

**Supporting evidence:**
- Log timestamps show inconsistent ordering
- Promise.all or concurrent setState calls present
- No mutex/lock on shared resource

**Validation test:**
- Add artificial delay (setTimeout 100ms) before operation
- If bug becomes 100% reproducible or disappears, confirms timing issue

**Disprove test:**
- Add mutex/lock around suspected code
- If bug persists with lock, it's not a race condition
```

### State Management Bug

```markdown
### Hypothesis: Stale state in [component]

**Why plausible:**
- UI shows old data after update
- State doesn't reflect recent changes
- Closure capturing old value

**Supporting evidence:**
- useEffect with missing dependencies
- Callback defined outside useCallback
- Direct state mutation detected

**Validation test:**
- Add state to useEffect dependency array
- Wrap callback in useCallback with correct deps
- If fixed, confirms stale closure

**Disprove test:**
- Log state at each step
- If state is correct but UI wrong, it's a rendering issue
```

### API/Network Error

```markdown
### Hypothesis: API request failing silently

**Why plausible:**
- Feature works locally but fails in production
- Network tab shows failed requests
- Error not propagated to UI

**Supporting evidence:**
- catch block swallowing error
- No error boundary for this component
- API returns 4xx/5xx but code assumes success

**Validation test:**
- Add explicit error logging in catch
- Check network tab for response
- If error visible, confirms silent failure

**Disprove test:**
- API returns 200 with correct data
- If response is valid, issue is in client handling
```

### Memory Leak

```markdown
### Hypothesis: Memory leak in [component]

**Why plausible:**
- Performance degrades over time
- Browser memory increases continuously
- Component unmounts but effects continue

**Supporting evidence:**
- useEffect without cleanup function
- Event listeners not removed
- Intervals/timeouts not cleared
- Subscriptions not unsubscribed

**Validation test:**
- Add cleanup to useEffect
- Monitor memory in DevTools
- If memory stabilizes, confirms leak

**Disprove test:**
- Memory stable over extended use
- Heap snapshot shows no growth
```

### Configuration Issue

```markdown
### Hypothesis: Misconfiguration in [env/config]

**Why plausible:**
- Works in one environment, fails in another
- Recent deployment or config change
- Environment-specific behavior

**Supporting evidence:**
- Different values in .env files
- Missing environment variable
- Build-time vs runtime config mismatch

**Validation test:**
- Compare configs between working/broken envs
- Set suspected var to working value
- If fixed, confirms config issue

**Disprove test:**
- Configs are identical
- Issue persists with correct config
```

---

## Hypothesis Comparison Table

After documenting all hypotheses, create a comparison:

```markdown
| # | Hypothesis | Evidence Score | Confidence | Effort to Test | Priority |
|---|------------|----------------|------------|----------------|----------|
| 1 | Race condition | 4/5 | High | Low | 1 |
| 2 | Stale state | 2/5 | Medium | Low | 2 |
| 3 | API error | 1/5 | Low | Medium | 3 |

**Evidence Score:** How much evidence supports this (1-5)
**Confidence:** How certain you are (High/Medium/Low)
**Effort to Test:** How hard to validate/disprove (Low/Medium/High)
**Priority:** Order to investigate (1 = first)
```

---

## Decision: Confirmed Root Cause

After investigation:

```markdown
## Confirmed Root Cause

**Hypothesis:** [Which one was confirmed]

**Confirmation evidence:**
- [Test performed]
- [Result observed]
- [Why this proves the hypothesis]

**Other hypotheses ruled out:**
- Hypothesis 2: [Why ruled out]
- Hypothesis 3: [Why ruled out]
```
