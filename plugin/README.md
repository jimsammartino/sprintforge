# SprintForge — Antigravity Plugin & MCP App

Git-native Epics, Sprints, and User Stories inside Antigravity with an
end-to-end multi-agent delivery pipeline:

- **Git-native `.backlog/` storage**: Human-readable Markdown + YAML frontmatter files (`epics/`, `sprints/`, `stories/`), execution plans (`plans/`), and structured JSON stage logs (`runs/`).
- **Interactive MCP App UI**: Opens in the Antigravity side pane (`aux_pane`) or left sidebar (`global`) with Board, Epics & Sprints, Execution Queue, Validation & Runs, and a live Pipeline Stepper.
- **Automated Multi-Agent Delivery Pipeline** for queued stories:
  1. **Feature Branch**: Creates `story/<id>-<slug>` (directly or in an isolated worktree).
  2. **Planner Agent (`story-planner`)** writes `.backlog/plans/<id>-plan.md`.
  3. **Verifier Agent (`story-verifier`)** reviews the plan for doc/architecture violations, oversights, and story misinterpretation — looping issues back to the Planner until approved.
  4. **Developer Agent (`story-developer`)** executes the approved plan on the feature branch.
  5. **Verifier Agent (`story-verifier`)** reviews the branch diff for bugs, doc/standard violations, story inconsistencies, and out-of-scope edits — looping issues back to the Developer until approved.
  6. **Build Agent (`story-builder`)** builds & tests the branch — looping any build errors back to the Developer until clean.
  7. **Release Agent (`story-releaser`)** commits, merges, pushes, tags the new version, and deploys — updating story status (`done` or `blocked`) based on deployment outcome.
