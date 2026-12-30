# SprintForge Plugin Rules

When working on any Epic, Sprint, or User Story tracked by SprintForge:

- Keep `.backlog/` synchronized through the SprintForge MCP tools (`create_*`,
  `update_*`, `add_story_artifact`, `remove_story_artifact`, `save_story_plan`,
  `queue_story`, `prepare_story_git`, `run_validation_checks`,
  `record_execution_run`, `release_story_git`, `get_daily_progress_report`)
  rather than leaving story status, artifacts, or `pipelineStage` stale.
- Always pass any artifacts attached to a User Story (`story.artifacts`) to the
  Planner, Developer, and Verifier subagents so they review them alongside the
  story description and acceptance criteria.
- When asked to generate a User Story artifact (Process Diagram or UI
  Wireframe), launch `story-artifact-generator` via `invoke_subagent`, attach
  the resulting file via `add_story_artifact` (`generated: true`), and call
  `open_board`.
- Whenever a queued User Story is processed, honor both its `model` and
  `thinkingLevel` settings by resolving `"repo_default"` (`<Use Repo default>`)
  against the Repo's `config.model` / `config.thinkingLevel` (and honoring
  `"conversation_default"` (`<Use Conversation default>`) by inheriting the
  active conversation's model family / thinking tier, with `Gemini Carbon`
  falling back from `(XHigh)` to `(High)`). Pass the resolved `Model` (or omit
  `Model` when both resolve to `"conversation_default"`) on every
  `invoke_subagent` call, and strictly follow the `sprintforge-execute`
  multi-agent pipeline in order, waiting for each agent to finish before
  proceeding:
  1. Create a new Git feature branch named for the User Story (`prepare_story_git`).
  2. **Planner Agent** (`story-planner`) writes the execution plan (`save_story_plan`).
  3. **Verifier Agent** (`story-verifier`, Plan Review) audits the plan for
     architecture/coding-standards/markdown-doc violations, oversights/code
     issues, and story misinterpretation; loop issues back to Planner Agent
     until approved.
  4. **Developer Agent** (`story-developer`) executes the approved plan in the
     new feature branch.
  5. **Verifier Agent** (`story-verifier`, Code Review) audits the feature
     branch changes for bugs, doc/standard violations, story inconsistencies,
     and out-of-scope edits; loop issues back to Developer Agent until
     approved.
  6. **Build Agent** (`story-builder`) builds and tests the feature branch and
     documents any errors/failures; loop build issues back to Developer Agent
     until clean.
  7. **Release Agent** (`story-releaser`) commits, merges, and pushes the
     feature branch, tags the commit with the new version number, and deploys
     the new version.
  8. Update the User Story's final status according to the Release Agent's
     deployment outcome (`done` on success, `blocked` on failure).
- When using `git_worktree`, execute all edits, verifications, and build/test
  commands inside the story's `worktreePath`.
- After completing any planning, pipeline stage, or release phase, call
  `open_board` so the SprintForge UI refreshes immediately.
