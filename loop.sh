#!/usr/bin/env bash
# ==============================================================================
# Universal Ralph Loop Runner (loop.sh)
#
# Inspired by Geoffrey Huntley's Ralph Wiggum Autonomous AI Loop methodology:
# "3 Phases, 2 Prompts, 1 Loop" — Fresh context per iteration, state on disk.
# ==============================================================================

set -uo pipefail

# ANSI Color codes
BOLD="\033[1m"
GREEN="\033[0;32m"
BLUE="\033[0;34m"
YELLOW="\033[1;33m"
CYAN="\033[0;36m"
RED="\033[0;31m"
MAGENTA="\033[0;35m"
RESET="\033[0m"

# Default configuration values
MODE="build"
MAX_ITERATIONS=0
RUNNER_CMD=""
DRY_RUN=false
DO_PUSH=false
SLEEP_SECONDS=2
PLAN_FILE="IMPLEMENTATION_PLAN.md"
PROMPT_BUILD="PROMPT_build.md"
PROMPT_PLAN="PROMPT_plan.md"
CONFIG_FILE="ralph.config.json"

# Print banner
print_banner() {
    echo -e "${CYAN}${BOLD}"
    echo "  ╔══════════════════════════════════════════════════════════════╗"
    echo "  ║                  UNIVERSAL RALPH LOOP                        ║"
    echo "  ║      Fresh-Context Autonomous AI Iteration Engine            ║"
    echo "  ╚══════════════════════════════════════════════════════════════╝"
    echo -e "${RESET}"
}

# Print help message
show_help() {
    print_banner
    echo -e "${BOLD}USAGE:${RESET}"
    echo "  ./loop.sh [OPTIONS] [MODE] [MAX_ITERATIONS]"
    echo ""
    echo -e "${BOLD}MODES:${RESET}"
    echo "  build (default)   Runs building mode (PROMPT_build.md) — implements tasks, validates, commits."
    echo "  plan              Runs planning mode (PROMPT_plan.md) — gap analysis against specs, updates plan."
    echo ""
    echo -e "${BOLD}OPTIONS:${RESET}"
    echo "  -m, --max N       Set maximum iterations (0 = run until all tasks completed or manual exit)"
    echo "  -r, --runner CMD  Specify the AI CLI runner command to invoke"
    echo "  -p, --push        Push to git remote after each successful iteration"
    echo "  -d, --dry-run     Simulate loop execution without invoking an AI model"
    echo "  -h, --help        Show this help message"
    echo ""
    echo -e "${BOLD}EXAMPLES:${RESET}"
    echo "  ./loop.sh                  # Run building mode until all tasks are complete"
    echo "  ./loop.sh 15               # Run building mode for maximum 15 iterations"
    echo "  ./loop.sh plan             # Run planning mode to analyze specs and create/update plan"
    echo "  ./loop.sh plan 3           # Run planning mode for maximum 3 passes"
    echo "  ./loop.sh --push           # Building mode with automatic git push"
    echo "  RALPH_RUNNER=\"claude -p --dangerously-skip-permissions\" ./loop.sh"
    echo ""
}

# Parse CLI arguments
parse_args() {
    while [[ $# -gt 0 ]]; do
        case "$1" in
            -h|--help)
                show_help
                exit 0
                ;;
            plan|--plan)
                MODE="plan"
                shift
                ;;
            build|--build)
                MODE="build"
                shift
                ;;
            -m|--max)
                MAX_ITERATIONS="${2:-0}"
                shift 2
                ;;
            -r|--runner)
                RUNNER_CMD="$2"
                shift 2
                ;;
            -p|--push)
                DO_PUSH=true
                shift
                ;;
            -d|--dry-run)
                DRY_RUN=true
                shift
                ;;
            [0-9]*)
                MAX_ITERATIONS="$1"
                shift
                ;;
            *)
                echo -e "${YELLOW}Warning: Unknown argument '$1'${RESET}"
                shift
                ;;
        esac
    done
}

# Read configuration from ralph.config.json if available
load_config() {
    if [ -f "$CONFIG_FILE" ]; then
        if command -v jq &> /dev/null; then
            CONFIG_PUSH=$(jq -r '.autoPush // empty' "$CONFIG_FILE" 2>/dev/null || true)
            if [ "$CONFIG_PUSH" = "true" ] && [ "$DO_PUSH" = false ]; then
                DO_PUSH=true
            fi
            CONFIG_SLEEP=$(jq -r '.sleepBetweenIterationsSeconds // empty' "$CONFIG_FILE" 2>/dev/null || true)
            if [ -n "$CONFIG_SLEEP" ] && [ "$CONFIG_SLEEP" != "null" ]; then
                SLEEP_SECONDS="$CONFIG_SLEEP"
            fi
        fi
    fi

    # Environment variable overrides
    if [ -n "${RALPH_RUNNER:-}" ]; then
        RUNNER_CMD="$RALPH_RUNNER"
    fi
    if [ -n "${RALPH_PUSH:-}" ] && [ "$RALPH_PUSH" = "true" ]; then
        DO_PUSH=true
    fi
}

# Ensure Git repository is initialized
ensure_git() {
    if ! git rev-parse --is-inside-work-tree &>/dev/null; then
        echo -e "${YELLOW}Notice: Git repository not detected. Initializing git...${RESET}"
        git init -b main
        git config user.name "Ralph Agent" &>/dev/null || true
        git config user.email "ralph@agent.local" &>/dev/null || true
    fi
    CURRENT_BRANCH=$(git branch --show-current 2>/dev/null || echo "main")
}

# Resolve which AI agent CLI to use
detect_runner() {
    if [ "$DRY_RUN" = true ]; then
        RUNNER_CMD="mock"
        return 0
    fi

    if [ -n "$RUNNER_CMD" ]; then
        return 0
    fi

    # Auto-detection sequence
    if command -v claude &> /dev/null; then
        RUNNER_CMD="claude -p --dangerously-skip-permissions --output-format=stream-json --verbose"
        echo -e "${GREEN}Detected Agent: Claude Code CLI${RESET}"
    elif command -v gemini &> /dev/null; then
        RUNNER_CMD="gemini run --auto-approve"
        echo -e "${GREEN}Detected Agent: Gemini CLI${RESET}"
    elif command -v aider &> /dev/null; then
        RUNNER_CMD="aider --yes-always --auto-commits"
        echo -e "${GREEN}Detected Agent: Aider CLI${RESET}"
    else
        echo -e "${YELLOW}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${RESET}"
        echo -e "${YELLOW}${BOLD}No default AI CLI (claude, gemini, aider) found in PATH.${RESET}"
        echo -e "You can provide your preferred agent command via:"
        echo -e "  1. Environment variable: ${CYAN}export RALPH_RUNNER=\"claude -p --dangerously-skip-permissions\"${RESET}"
        echo -e "  2. CLI flag:            ${CYAN}./loop.sh --runner \"<your-agent-command>\"${RESET}"
        echo -e "  3. Configuration file:  ${CYAN}Edit ralph.config.json${RESET}"
        echo -e "  4. Test loop mechanics: ${CYAN}./loop.sh --dry-run${RESET}"
        echo -e "${YELLOW}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${RESET}"
        exit 1
    fi
}

# Check if all tasks in IMPLEMENTATION_PLAN.md are finished
check_completion() {
    if [ ! -f "$PLAN_FILE" ]; then
        return 1
    fi

    # Check for explicit completion marker
    if grep -q "ALL_TASKS_COMPLETED" "$PLAN_FILE"; then
        return 0
    fi

    # In building mode, check if any pending checkboxes remain
    if [ "$MODE" = "build" ]; then
        local pending_tasks
        pending_tasks=$(grep -E '^\s*-\s*\[ \]' "$PLAN_FILE" | wc -l || echo "0")
        if [ "$pending_tasks" -eq 0 ] && grep -q -E '^\s*-\s*\[x\]' "$PLAN_FILE"; then
            return 0
        fi
    fi

    return 1
}

# Count remaining tasks in the plan
count_pending_tasks() {
    if [ -f "$PLAN_FILE" ]; then
        grep -E '^\s*-\s*\[ \]' "$PLAN_FILE" | wc -l || echo "0"
    else
        echo "0"
    fi
}

# Signal handler for graceful exit
cleanup_and_exit() {
    echo -e "\n\n${YELLOW}${BOLD}Ralph Loop interrupted by user.${RESET}"
    echo -e "Completed ${BOLD}$ITERATION${RESET} iterations."
    if [ -f "$PLAN_FILE" ]; then
        local remaining
        remaining=$(count_pending_tasks)
        echo -e "Remaining pending tasks in $PLAN_FILE: ${CYAN}$remaining${RESET}"
    fi
    exit 0
}

trap cleanup_and_exit SIGINT SIGTERM

# ==============================================================================
# Main Loop Execution
# ==============================================================================
parse_args "$@"
load_config
ensure_git
detect_runner

# Determine prompt file based on mode
if [ "$MODE" = "plan" ]; then
    PROMPT_FILE="$PROMPT_PLAN"
else
    PROMPT_FILE="$PROMPT_BUILD"
fi

# Verify prompt file exists
if [ ! -f "$PROMPT_FILE" ]; then
    echo -e "${RED}Error: Prompt file '$PROMPT_FILE' not found!${RESET}"
    exit 1
fi

print_banner

echo -e "${BOLD}Configuration:${RESET}"
echo -e "  • Mode:              ${MAGENTA}${MODE^^}${RESET}"
echo -e "  • Prompt File:       ${CYAN}${PROMPT_FILE}${RESET}"
echo -e "  • Plan File:         ${CYAN}${PLAN_FILE}${RESET}"
echo -e "  • Git Branch:        ${BLUE}${CURRENT_BRANCH}${RESET}"
echo -e "  • Agent Command:     ${YELLOW}${RUNNER_CMD}${RESET}"
[ "$MAX_ITERATIONS" -gt 0 ] && echo -e "  • Max Iterations:    ${GREEN}${MAX_ITERATIONS}${RESET}" || echo -e "  • Max Iterations:    ${GREEN}Unlimited (until tasks completed)${RESET}"
[ "$DO_PUSH" = true ] && echo -e "  • Auto Push:         ${GREEN}Enabled${RESET}" || echo -e "  • Auto Push:         ${YELLOW}Disabled${RESET}"
echo -e "──────────────────────────────────────────────────────────────\n"

ITERATION=0
START_TIME=$(date +%s)

while true; do
    # Check max iterations limit
    if [ "$MAX_ITERATIONS" -gt 0 ] && [ "$ITERATION" -ge "$MAX_ITERATIONS" ]; then
        echo -e "\n${GREEN}✓ Reached specified maximum iteration count: $MAX_ITERATIONS${RESET}"
        break
    fi

    # Check task completion status before starting iteration
    if check_completion; then
        echo -e "\n${GREEN}${BOLD}🎉 SUCCESS: All tasks in $PLAN_FILE are complete!${RESET}"
        break
    fi

    ITERATION=$((ITERATION + 1))
    PENDING=$(count_pending_tasks)
    TIMESTAMP=$(date '+%Y-%m-%d %H:%M:%S')

    echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${RESET}"
    echo -e "${BOLD}${CYAN}[Ralph Loop #$ITERATION]${RESET} ${TIMESTAMP} | Mode: ${MAGENTA}$MODE${RESET} | Pending Tasks: ${YELLOW}$PENDING${RESET}"
    echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${RESET}"

    # Execute the iteration with fresh context
    if [ "$DRY_RUN" = true ]; then
        echo -e "${YELLOW}[DRY-RUN] Simulating Ralph iteration with $PROMPT_FILE...${RESET}"
        sleep 1
    else
        echo -e "${CYAN}Executing fresh-context run via: ${RUNNER_CMD}${RESET}"
        # Pipe prompt to runner command or execute with prompt as argument
        cat "$PROMPT_FILE" | eval "$RUNNER_CMD"
    fi

    # Post-iteration Git hygiene: check for uncommitted changes
    if [ -d ".git" ]; then
        if ! git diff --quiet || ! git diff --cached --quiet; then
            echo -e "${YELLOW}Notice: Uncommitted changes detected after iteration. Auto-committing...${RESET}"
            git add -A
            git commit -m "chore(ralph): completed iteration $ITERATION [$MODE mode]" || true
        fi

        # Push if configured
        if [ "$DO_PUSH" = true ]; then
            echo -e "${CYAN}Pushing changes to remote branch '$CURRENT_BRANCH'...${RESET}"
            git push origin "$CURRENT_BRANCH" 2>/dev/null || {
                echo -e "${YELLOW}Initial push failed. Setting upstream...${RESET}"
                git push -u origin "$CURRENT_BRANCH" || echo -e "${RED}Warning: Push failed.${RESET}"
            }
        fi
    fi

    # Post-iteration completion check
    if check_completion; then
        echo -e "\n${GREEN}${BOLD}🎉 ALL TASKS COMPLETED after iteration $ITERATION!${RESET}"
        break
    fi

    # Rest pause between iterations
    if [ "$SLEEP_SECONDS" -gt 0 ]; then
        sleep "$SLEEP_SECONDS"
    fi
done

TOTAL_TIME=$(( $(date +%s) - START_TIME ))
echo -e "\n${BOLD}${GREEN}==============================================================${RESET}"
echo -e "${BOLD}Ralph execution finished.${RESET}"
echo -e "• Total Iterations:  $ITERATION"
echo -e "• Elapsed Time:      ${TOTAL_TIME}s"
echo -e "• Current Branch:    $CURRENT_BRANCH"
echo -e "${BOLD}${GREEN}==============================================================${RESET}\n"
