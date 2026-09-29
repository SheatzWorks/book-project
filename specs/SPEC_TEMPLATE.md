# Spec: [Topic of Concern]

> **JTBD (Job to Be Done):** [Single high-level user outcome or system capability]  
> **Topic of Concern:** [Single distinct component or aspect; must pass the "One sentence without 'and'" test]  
> **Status:** Draft | Active | Implemented  

---

## 1. Problem Statement & Motivation
[Describe the problem being solved, the context, and why this is required.]

## 2. Requirements & Scope
### In Scope
- [Specific requirement 1]
- [Specific requirement 2]
- [Specific requirement 3]

### Out of Scope
- [Explicitly excluded concern 1]
- [Explicitly excluded concern 2]

## 3. Technical Design / Specification
[Provide specific architectural decisions, data models, API signatures, interfaces, or formatting structures.]

```typescript
// Example interface, schema, or contract (if applicable)
```

## 4. Backpressure & Acceptance Criteria
*Every specification must define how Ralph can deterministically verify that the work is correct.*

1. **Automated Verification:**
   - Command: `[e.g., npm run build, npx tsc --noEmit, pytest, etc.]`
   - Expected Result: Zero errors, exit code 0.
2. **Behavioral Acceptance Checks:**
   - [ ] Check 1: [Specific verifiable behavior]
   - [ ] Check 2: [Specific verifiable behavior]
   - [ ] Check 3: [Edge cases handled properly]

## 5. Notes & Anti-Patterns
- **Do:** [Preferred patterns, reuse of existing utilities]
- **Don't:** [Things Ralph should not do, e.g. duplicate existing code, add unneeded dependencies]
