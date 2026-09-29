# Universal Ralph Loop

> **The Fresh-Context Autonomous AI Engine**  
> *"3 Phases, 2 Prompts, 1 Loop"* — Based on the methodology popularized by Geoffrey Huntley.

---

## What is the Ralph Loop?

Standard long-running AI sessions suffer from **context rot**: as conversation histories grow, models drift, repeat themselves, hallucinate, and lose track of core constraints.

The **Ralph Loop** replaces long sessions with an **isolated, deterministic, fresh-context loop**:
- **Fresh Context Every Iteration:** The agent memory is reset completely on every cycle.
- **State on Disk:** All persistent state is stored strictly in `specs/`, [IMPLEMENTATION_PLAN.md](file:///home/akash/BOOK%20PROJECT/IMPLEMENTATION_PLAN.md), and Git commits.
- **One Task per Loop:** Each iteration picks exactly one atomic task from the plan, implements it, validates it against backpressure, updates the plan, commits, and exits.

---

## File Architecture

```text
.
├── loop.sh                   # Outer orchestrator loop script
├── ralph.config.json         # Configuration settings (modes, commands, gates)
├── PROMPT_plan.md            # Phase 2: Planning Mode instructions (gap analysis & task planning)
├── PROMPT_build.md           # Phase 3: Building Mode instructions (stateless implementation & commit)
├── AGENTS.md                 # Operational contract & universal backpressure commands
├── IMPLEMENTATION_PLAN.md    # Living task ledger (disposable state on disk)
└── specs/                    # Requirements & Jobs to Be Done (JTBD)
    ├── SPEC_TEMPLATE.md      # Template for new specifications
    └── UNIVERSAL_TASK_GUIDE.md # Guide for defining any task archetype
```

---

## Quickstart

### 1. Test Loop Mechanics
Run a simulated run without invoking an AI model:
```bash
./loop.sh --dry-run 2
```

### 2. Run Planning Mode
Analyzes your requirements in `specs/*` against current project files and generates a prioritized roadmap in [IMPLEMENTATION_PLAN.md](file:///home/akash/BOOK%20PROJECT/IMPLEMENTATION_PLAN.md):
```bash
./loop.sh plan
```

### 3. Run Building Mode
Picks the next highest-priority task, implements it, tests it against backpressure, updates the plan, and creates a git commit:
```bash
# Run continuously until all tasks in IMPLEMENTATION_PLAN.md are finished
./loop.sh

# Or run with a maximum iteration budget (e.g. 10 tasks)
./loop.sh 10
```

---

## Universal Task Support

Ralph is completely decoupled from any single framework. You can use it for:

### 1. Software Engineering & Features
- Define requirements in `specs/feature-name.md`.
- Backpressure in [AGENTS.md](file:///home/akash/BOOK%20PROJECT/AGENTS.md): `npm run build && npm run lint` (or `pytest`, `cargo test`, `go test`).
- Ralph writes code, fixes errors, verifies build, and commits.

### 2. Refactoring & Technical Debt
- Define the invariant behavior and target architecture in `specs/refactor.md`.
- Backpressure: `npx tsc --noEmit && npm run build`.
- Ralph incrementally refactors files one by one with minimal diffs.

### 3. Documentation & Book Authoring
- Define chapters or topics in `specs/chapter-outline.md`.
- Backpressure: Markdown linters, link verifiers, or schema checks.
- Ralph drafts and polishes sections sequentially.

### 4. Data & Pipeline Automation
- Define data structures and expected outputs in `specs/etl.md`.
- Backpressure: Unit tests and data integrity assertions.

---

## Connecting Your AI Runner

`loop.sh` supports multiple AI CLIs automatically or via environment variables:

### Claude Code CLI
```bash
# Auto-detected if 'claude' is in PATH, or specify explicitly:
export RALPH_RUNNER="claude -p --dangerously-skip-permissions --output-format=stream-json --verbose"
./loop.sh
```

### Gemini CLI
```bash
export RALPH_RUNNER="gemini run --auto-approve"
./loop.sh
```

### Aider CLI
```bash
export RALPH_RUNNER="aider --yes-always --auto-commits"
./loop.sh
```

### Custom Runner / Subagent
```bash
./loop.sh --runner "./scripts/my-agent-runner.sh"
```

---

## Key Principles & Steering

1. **Steer Upstream (Specs):** Allocate time to write clear specifications in `specs/*.md`. The cleaner the spec, the higher Ralph's autonomy.
2. **Steer Downstream (Backpressure):** Never let Ralph commit without automated validation. Backpressure defined in [AGENTS.md](file:///home/akash/BOOK%20PROJECT/AGENTS.md) rejects broken work before the loop continues.
3. **The Plan is Disposable:** If Ralph veers off course, don't manually edit fifty tasks. Simply delete or reset [IMPLEMENTATION_PLAN.md](file:///home/akash/BOOK%20PROJECT/IMPLEMENTATION_PLAN.md) and run `./loop.sh plan` again.
4. **Don't Assume Not Implemented:** Ralph is instructed to always inspect existing files first to avoid re-inventing components.
