<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

---

# Ralph Operational Contract & Guidelines

This document provides operational context and backpressure verification commands loaded into context during every Ralph loop iteration.

## 1. Universal Backpressure Commands
Backpressure prevents hallucinations and faulty commits. Every task must pass its relevant backpressure gate before Ralph marks it done in `IMPLEMENTATION_PLAN.md`.

### Web Application / Code Tasks
- **Primary Type & Syntax Check:** `npx tsc --noEmit` (Exits 0 cleanly; recommended primary backpressure)
- **Production Build Check:** `npm run build`
- **Lint Check:** `npm run lint` (Note: repo currently has pre-existing ESLint strict rules; prefer targeted linting or `npx tsc --noEmit` during iterative tasks)
- **Combined Gate:** `npx tsc --noEmit && npm run build`

### Universal / Non-Code Tasks
- **Markdown / Documentation:** Check that links, paths, and code snippets are valid and formatted cleanly.
- **Specification Authoring:** Ensure every JTBD topic follows the single-concern rule and includes clear acceptance criteria.
- **Data / Schema Operations:** Validate JSON, YAML, or schema files with proper syntax and parser tests.

---

## 2. Ralph Execution Principles
1. **Fresh Context Isolation:** Each iteration starts with zero memory of prior chat turns. All persistent state must be read from disk (`specs/*`, `IMPLEMENTATION_PLAN.md`, git history).
2. **Single Concern Discipline:** Do not attempt multiple roadmap items in one run. Execute one task, verify it, update the ledger, and commit.
3. **Don't Assume Not Implemented:** Always search existing files and libraries (`src/lib/*`, existing components) before creating new utilities.
4. **Minimal Diffs:** Never reformat or refactor unrelated files. Keep changes tightly focused on the target task.
5. **Eventual Consistency:** If an iteration encounters a roadblock, document the finding in `IMPLEMENTATION_PLAN.md` or `AGENTS.md`, ensure the workspace compiles/builds cleanly, and allow the next loop to iterate.

---

## 3. Operational Learnings & Repository Notes
*(Ralph or the operator should record discoveries, recurring traps, and environment quirks here)*
- Next.js version is modern with App Router and Turbopack support. Always check import paths before refactoring.
- 3D / WebGL components live in `src/components/books/` and use Three.js / React Three Fiber.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
