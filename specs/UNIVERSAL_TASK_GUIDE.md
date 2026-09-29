# Ralph Loop: Universal Task Framing Guide

The Ralph Loop operates on the fundamental principle:
> **3 Phases, 2 Prompts, 1 Loop**  
> State lives on disk (`specs/`, `IMPLEMENTATION_PLAN.md`, git history).  
> The agent starts fresh every iteration with zero context rot.

Any task—whether software engineering, technical writing, auditing, data processing, or systems refactoring—can be executed via Ralph by structuring it into JTBD (Jobs to be Done) topics.

---

## 1. The Topic Scope Test ("One Sentence Without 'And'")

Can you describe the topic of concern in one sentence without conjoining unrelated capabilities?
- **Pass:** "The reader bookmark system persists the user's reading position across sessions."
- **Fail:** "The user system handles authentication, bookmarks, and billing." *(Split into 3 specs)*

## 2. Universal Task Archetypes & Backpressure

Ralph relies on **downstream backpressure** to prevent false claims of completion. Tailor the backpressure command in `AGENTS.md` and your specs for your task type:

| Task Archetype | Primary Focus | Backpressure Verification Command |
| :--- | :--- | :--- |
| **Fullstack / Frontend Feature** | Components, state, APIs | `npm run build && npm run lint` |
| **Bug Fix / Hardening** | Regression fix & unit test | `npm test -- <test-file>` |
| **Refactoring / Cleanup** | Structural improvement | `npx tsc --noEmit && npm run build` |
| **Documentation / Book Authoring**| Markdown chapters, references | `markdownlint docs/**/*.md` or custom validation script |
| **Data / Schema Migration** | Schema validation, transforms | `npm run validate:schema` or `python -m pytest tests/` |
| **Generic CLI / Scripts** | Shell & node automation | Exit code 0 + output assertions |

## 3. Creating a New Spec

1. Copy `specs/SPEC_TEMPLATE.md` to `specs/[your-topic].md`.
2. Clearly define the **Requirements**, **Technical Contract**, and **Backpressure Criteria**.
3. Run `./loop.sh plan` to have Ralph inspect your spec and update `IMPLEMENTATION_PLAN.md`.
4. Run `./loop.sh` to have Ralph implement tasks one by one.
