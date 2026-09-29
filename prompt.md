# Ralph Loop Instructions (prompt.md)

You are running inside the Ralph Loop for Antigravity with a fresh context window.

## Workflow Per Iteration
1. **Read Tasks**: Read `PRD.md` to identify the current roadmap of tasks.
2. **Check Progress**: Read `progress.txt` to see which tasks have already been completed (`Completed: Task N`).
3. **Select Next Task**: Select the first uncompleted task from `PRD.md`. Focus strictly on completing this one task.
4. **Implement**: Implement minimal, high-quality code changes following existing project patterns in `src/`.
5. **Apply Backpressure**: Run verification commands:
   - `npx tsc --noEmit` (TypeScript syntax & types)
   - `npm run build` (Turbopack production build)
   Fix any compilation or runtime errors before proceeding.
6. **Update Progress**: Append progress to `progress.txt`:
   - `[YYYY-MM-DD HH:MM] Completed: Task N: [Task Title]`
   - Do NOT delete previous entries in `progress.txt`.
7. **Commit Changes**: Stage changed files and commit using conventional commit format:
   - `git add <files> progress.txt && git commit -m "feat([scope]): [task title]"`
8. **Completion**: If ALL tasks in `PRD.md` are completed, append the Ralph completion marker to `progress.txt`.
