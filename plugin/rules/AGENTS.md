# SprintForge Plugin Rules

When working on any Epic, Sprint, or User Story tracked by SprintForge:

- Keep `.backlog/` synchronized through the SprintForge MCP tools (`create_*`,
  `update_*`, `add_epic_artifact`, `remove_epic_artifact`,
  `add_story_artifact`, `remove_story_artifact`, `add_story_decision`,
  `save_story_plan`,
  `queue_story`, `prepare_story_git`, `run_validation_checks`,
  `record_execution_run`, `release_story_git`, `get_daily_progress_report`)
  rather than leaving story status, artifacts, decisions, or `pipelineStage`
  stale.
- Always pass any artifacts attached to a User Story (`story.artifacts`) to the
  Planner, Developer, and Verifier subagents so they review them alongside the
  story description and acceptance criteria, and always pass any artifacts
  attached to an Epic (`epic.artifacts`) whenever planning or auto-generating
  User Stories for that Epic.
- When asked to auto-generate User Stories for an Epic (e.g., via "Generate
  Stories"), honor the Repo's `config.model` and `config.thinkingLevel`
  settings (honoring `"conversation_default"` and applying the `Gemini Carbon`
  `(XHigh)` → `(High)` fallback), launch `epic-story-generator` via
  `invoke_subagent` with the Epic's description, goals, all attached
  `epic.artifacts`, repository docs/codebase context, and existing `.backlog/`
  stories (to prevent duplicates), create every returned story sequentially in
  strict dependency/execution order via `create_story` assigned to `epicId`
  (with optional `sprintId` and chosen `status`) while tracking each created
  `STORY-xxx` ID and passing resolved `dependsOn` story IDs to `create_story`,
  call `open_board`, and **never queue or auto-execute** generated stories.
- When asked to generate a User Story artifact (Process Diagram or UI
  Wireframe), launch `story-artifact-generator` via `invoke_subagent`, attach
  the resulting file via `add_story_artifact` (`generated: true`), and call
  `open_board`.
- Whenever a queued User Story is processed, first verify that every story in
  `story.dependsOn` has `status: "done"` (if any dependency is incomplete, do
  NOT process the story — report the unmet dependencies clearly and stop), then
  honor its resolved `model`,
  `thinkingLevel`, `planningStrategy`, `developmentStrategy`, and
  `ambiguityStrategy` settings by
  resolving `"repo_default"` (`<Use Repo default>`) against the Repo's
  `config.model`, `config.thinkingLevel`, `config.planningStrategy`,
  `config.developmentStrategy`, and `config.ambiguityStrategy` (and honoring
  `"conversation_default"`
  (`<Use Conversation default>`) by inheriting the active conversation's model
  family / thinking tier, with `Gemini Carbon` falling back from `(XHigh)` to
  `(High)`). Pass the resolved `Model` (or omit `Model` when both resolve to
  `"conversation_default"`), the resolved `effectiveAmbiguityStrategy`
  (`ask_user` vs `best_judgment`), and any already-logged `story.decisionsMade`
  down to every handling subagent on `invoke_subagent` calls, and strictly
  follow the `sprintforge-execute` multi-agent pipeline in order according to
  the resolved strategies, waiting for each agent to finish before proceeding:
  - **Ambiguity Strategy (`effectiveAmbiguityStrategy`):**
    - `ask_user` (default for new Repos): Whenever a handling agent pauses with
      `AMBIGUITIES_NEEDING_USER_INPUT`, **suspend** processing of the User Story
      (without counting against `maxReviewIterations` and without triggering
      `plan_verify_once` or `develop_build_verify_once` cancellation), invoke
      `ask_question` to present clickable UI options and wait for the end
      user's response, treat that response as the final decision, log it via
      `add_story_decision` (`source: "joint"`) + `open_board`, and send the
      decision back to the paused agent via `send_message` to resume.
    - `best_judgment`: Agents resolve ambiguities autonomously using best
      judgment without pausing to ask the end user and report every unilateral
      decision in `DECISIONS_MADE`.
    - In **both modes**, append all newly made jointly made or unilateral
      decisions reported in `DECISIONS_MADE` (skipping any already logged during
      the `ask_question` loop or earlier stages) to the story's read-only
      **Decisions Made** list via `add_story_decision` (or
      `record_execution_run` `decisions`) and call `open_board`.
  1. Create a new Git feature branch named for the User Story (`prepare_story_git`).
  2. **Planning Strategy (`effectivePlanningStrategy`):**
     - `plan_verify_iterative` (default): **Planner Agent** (`story-planner`)
       writes the execution plan (`save_story_plan`), then **Verifier Agent**
       (`story-verifier`, Plan Review) audits it and loops issues back to
       Planner until approved.
     - `plan_verify_once`: **Planner Agent** writes the execution plan, then
       **Verifier Agent** (Plan Review) audits it **once**; if verification
       fails, record the failed run, mark the story `blocked`
       (`pipelineStage: "failed"`), call `open_board`, and cancel/stop without
       looping.
     - `plan_only`: **Planner Agent** writes and saves the execution plan
       (`pipelineStage: "developing"`); skip Plan Verification completely.
     - `no_planning`: Skip Planning and Plan Verification completely and
       proceed directly from feature branch to Development.
  3. **Development Strategy (`effectiveDevelopmentStrategy`):**
     - **Developer Agent** (`story-developer`) implements the story in the new
       feature branch (following the verified plan, the unverified `plan_only`
       plan, or directly from the story/ACs/artifacts/docs under `no_planning`).
     - `develop_build_verify_iterative` (default): **Verifier Agent**
       (`story-verifier`, Code Review) audits changes and loops issues back to
       Developer until approved, then **Build Agent** (`story-builder`) builds
       and tests and loops build failures back to Developer (re-verifying code
       if changed materially) until clean.
     - `develop_build_verify_once`: **Verifier Agent** (Code Review) runs
       **once**, then **Build Agent** runs **once**; if either fails, record
       the failed run, mark the story `blocked` (`pipelineStage: "failed"`),
       call `open_board`, and cancel/stop without looping.
     - `develop_build_only`: Skip Code Verification completely; **Build Agent**
       builds and tests and loops build failures back to Developer until clean.
  4. **Release Agent** (`story-releaser`) commits, merges, and pushes the
     feature branch, tags the commit with the new version number, and deploys
     the new version.
  5. Update the User Story's final status according to the Release Agent's
     deployment outcome (`done` on success, `blocked` on failure).
- When using `git_worktree`, execute all edits, verifications, and build/test
  commands inside the story's `worktreePath`.
- After completing any planning, pipeline stage, or release phase, call
  `open_board` so the SprintForge UI refreshes immediately.
