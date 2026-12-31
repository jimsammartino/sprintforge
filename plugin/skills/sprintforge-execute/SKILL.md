---
name: sprintforge-execute
description: >-
  Execute one queued SprintForge user story or drain the SprintForge execution
  queue using the full multi-agent delivery pipeline: Feature Branch -> Planner
  Agent <-> Verifier Agent -> Developer Agent <-> Verifier Agent -> Build Agent
  -> Release Agent (commit, merge, push, tag, deploy) -> Story Status Update.
---

# SprintForge Queued Story Delivery Pipeline

Whenever a queued User Story is processed (single story or draining a queue),
you act as the **Pipeline Orchestrator** and MUST execute the exact stages
below in order, waiting for each launched agent to finish before proceeding.

Read `config.maxReviewIterations` from `get_board_state` (default `3`). If any
feedback loop exceeds `maxReviewIterations` without resolving all issues, mark
the story `blocked` (with `pipelineStage: "failed"` and a clear `blockerReason`),
call `open_board`, and escalate to the developer.

### Gemini Model & Thinking Level Selection (Mandatory)

Read `story.model` and `story.thinkingLevel` alongside Repo defaults `config.model`
and `config.thinkingLevel` (or read `effectiveModelConfig` directly from
`get_next_queued_story`):

1. **Resolve `<Use Repo default>` (`"repo_default"`):**
   - If `story.model === "repo_default"` (or absent), use `config.model` (defaults to `"conversation_default"`).
   - If `story.thinkingLevel === "repo_default"` (or absent), use `config.thinkingLevel` (defaults to `"conversation_default"`).
   - Model and Thinking Level resolve independently.
2. **Resolve `<Use Conversation default>` (`"conversation_default"`):**
   - `"conversation_default"` means inherit the active conversation's current Gemini model family and/or Thinking tier.
3. **Available Gemini model families & Thinking suffixes:**
   - Model families: `Gemini Neon`, `Gemini Carbon` *(no `(XHigh)` tier — fall back to `(High)` whenever `xhigh` is requested)*, `Gemini Helium`, `Gemini Hydrogen`.
   - Thinking suffixes: `low` → `(Low)`, `medium` → `(Medium)`, `high` → `(High)`, `xhigh` → `(XHigh)`.
4. **Apply the 4-case rule on EVERY `invoke_subagent` call** throughout Stages 2–5 (`story-planner`, `story-verifier`, `story-developer`, `story-builder`, `story-releaser`):

| `effectiveModel` | `effectiveThinkingLevel` | `invoke_subagent` `Model` Parameter |
| :--- | :--- | :--- |
| Concrete (e.g. `Gemini Helium`) | Concrete (e.g. `medium`) | Pass exact `"<effectiveModel> <suffix>"` (`effectiveModelConfig.subagentModel`, e.g. `Gemini Helium (Medium)`; if `Gemini Carbon` + `xhigh`, use `Gemini Carbon (High)`). |
| Concrete (e.g. `Gemini Hydrogen`) | `conversation_default` | Pass `"<effectiveModel>"` paired with the active conversation's current Thinking tier suffix (e.g. `Gemini Hydrogen (High)`; if `Gemini Carbon` and conversation is `(XHigh)`, use `Gemini Carbon (High)`). |
| `conversation_default` | Concrete (e.g. `high`) | Pass the active conversation's Gemini model family with `<suffix>` (e.g. `Gemini Neon (High)`; if the active family lacks `(XHigh)`, fall back to `(High)`). |
| `conversation_default` | `conversation_default` | **Omit** the `Model` parameter (or inherit the active conversation's model and thinking level unchanged). |

### Planning Strategy & Development Strategy Selection (Mandatory)

Read `story.planningStrategy` and `story.developmentStrategy` alongside Repo
defaults `config.planningStrategy` and `config.developmentStrategy` (or read
`effectivePipelineStrategies` directly from `get_next_queued_story`):

1. **Resolve `<Use Repo default>` (`"repo_default"`):**
   - If `story.planningStrategy === "repo_default"` (or absent), use `config.planningStrategy` (defaults to `"plan_verify_iterative"`).
   - If `story.developmentStrategy === "repo_default"` (or absent), use `config.developmentStrategy` (defaults to `"develop_build_verify_iterative"`).
   - Planning Strategy and Development Strategy resolve independently.
2. **Planning Strategy Behavior (`effectivePlanningStrategy`):**

| Value | UI Label | Required Behavior in Stages 1–3 |
| :--- | :--- | :--- |
| `plan_verify_iterative` | `[Recommended] Plan and Verify iteratively` | Run Planner Agent → save plan (`verifying_plan`) → run Plan Verifier iteratively (sending issues back to Planner up to `maxReviewIterations`) until `VERDICT: APPROVED`. |
| `plan_verify_once` | `Plan and Verify (cancel if verification fails)` | Run Planner Agent → save plan (`verifying_plan`) → run Plan Verifier **once**. If `VERDICT: ISSUES_FOUND`, record the failed `verify_plan` run, mark story `status: "blocked"` with `pipelineStage: "failed"` and clear `blockerReason`, call `open_board`, and **cancel/stop immediately** (do NOT loop back to Planner or proceed to Development). |
| `plan_only` | `Plan only` | Run Planner Agent → save plan (`save_story_plan` defaults `pipelineStage: "developing"`). **Skip Plan Verification completely** and proceed directly to Development with the saved plan. |
| `no_planning` | `No planning` | **Skip Planning (`story-planner`) and Plan Verification completely.** `prepare_story_git` transitions directly to `pipelineStage: "developing"`; Developer Agent implements directly from the User Story, acceptance criteria, attached artifacts, and repo docs. |

3. **Development Strategy Behavior (`effectiveDevelopmentStrategy`):**

| Value | UI Label | Required Behavior in Stages 3–4 |
| :--- | :--- | :--- |
| `develop_build_verify_iterative` | `[Recommended] Develop, Build and Verify iteratively` | Run Developer Agent → run Code Verifier iteratively (loop issues back to Developer up to `maxReviewIterations`) until `VERDICT: APPROVED` → run Build Agent iteratively (loop build failures back to Developer, re-verifying code if changed materially, up to `maxReviewIterations`) until `VERDICT: PASSED`. |
| `develop_build_verify_once` | `Develop, Build and Verify (cancel if verification fails)` | Run Developer Agent → run Code Verifier **once** (if `VERDICT: ISSUES_FOUND`, record failed `verify_code` run, mark `status: "blocked"`, `pipelineStage: "failed"`, clear `blockerReason`, call `open_board`, and **cancel/stop immediately** without looping) → run Build Agent **once** (if `VERDICT: ISSUES_FOUND`, record failed `build` run, mark `status: "blocked"`, `pipelineStage: "failed"`, clear `blockerReason`, call `open_board`, and **cancel/stop immediately** without looping). |
| `develop_build_only` | `Develop and Build only` | Run Developer Agent (`nextPipelineStage: "building"`) → **skip Code Verification completely** → run Build Agent iteratively (loop build failures back to Developer up to `maxReviewIterations`, without invoking Code Verifier) until `VERDICT: PASSED`. |

### Ambiguity Strategy & Decisions Made Protocol (Mandatory)

Read `story.ambiguityStrategy` alongside Repo default `config.ambiguityStrategy`
(or read `effectivePipelineStrategies.effectiveAmbiguityStrategy` /
`askUserOnAmbiguity` directly from `get_next_queued_story`):

1. **Resolve `<Use Repo default>` (`"repo_default"`):**
   - If `story.ambiguityStrategy === "repo_default"` (or absent), use `config.ambiguityStrategy` (defaults to `"ask_user"`).
2. **Ambiguity Strategy Behavior (`effectiveAmbiguityStrategy`):**

| Value | UI Label | Required Behavior Across Stages 2–3 |
| :--- | :--- | :--- |
| `ask_user` | `[Suggested] Ask me if you have any questions` | Pass `Ambiguity Strategy: ask_user` (plus any already-logged `story.decisionsMade`) down to every handling subagent (`story-planner`, `story-developer`, `story-verifier`). Whenever an agent encounters a genuine ambiguity, it pauses (without finalizing the plan, implementing the ambiguous area, or emitting a `VERDICT:` block) and returns `AMBIGUITIES_NEEDING_USER_INPUT` with the question and 2+ clickable options (best option first prefixed with `(Recommended)`). The orchestrator **suspends** processing of the User Story and runs the **Suspend-Prompt-Log-Resume Loop** below. |
| `best_judgment` | `Use your best judgment` | Pass `Ambiguity Strategy: best_judgment` (plus any already-logged `story.decisionsMade`) down to every handling subagent (`story-planner`, `story-developer`, `story-verifier`). Agents resolve ambiguities autonomously using best judgment without pausing to ask the end user, and report every unilateral decision in their final `DECISIONS_MADE` section (`source: unilateral`). |

3. **Suspend-Prompt-Log-Resume Loop (when `effectiveAmbiguityStrategy === "ask_user"`):**
   1. When a subagent pauses and returns `AMBIGUITIES_NEEDING_USER_INPUT` (containing each question and 2+ clickable options with `(Recommended)` first), **suspend processing of the User Story** immediately.
      - **Important:** Pausing on `AMBIGUITIES_NEEDING_USER_INPUT` is **NOT** a verification failure — it MUST **NOT** increment or count against `maxReviewIterations` and MUST **NOT** trigger `plan_verify_once` or `develop_build_verify_once` cancellation.
   2. Call the **`ask_question`** UI options prompt tool to present the clarifying question and clickable option buttons to the end user, and wait until a response is received from the end user.
   3. Treat the end user's response as the **final decision** on that ambiguity.
   4. Log the decision immediately via `add_story_decision` (`storyId`, `source: "joint"`, `question`, `decision`, `actor`, `stage`, `rationale`) and call `open_board` so the read-only **Decisions Made** section on the User Story updates right away.
   5. Send the end user's final decision back to the paused subagent via `send_message` (using its `conversationId`) so it resumes and completes its stage.
4. **Decision Logging Rule (Both Modes):**
   - Whenever any subagent finishes a stage and returns a `DECISIONS_MADE` section listing jointly made (`joint`) or unilateral (`unilateral`) decisions, append every newly made decision to the User Story's **Decisions Made** list via `add_story_decision` (or via `record_execution_run`'s `decisions` array), **skipping decisions already recorded during the `ask_question` suspend-resume step or earlier stages** (note: `add_story_decision` and `record_execution_run` also deduplicate idempotently on normalized `(question, decision)`), then call `open_board`.
   - Always pass any previously logged `story.decisionsMade` down to subsequent stages so later agents adhere to finalized decisions instead of re-asking or contradicting them.

### Dependency Gate (Mandatory)

A User Story **cannot be processed** unless every story listed in
`story.dependsOn` has `status: "done"`:

- **Queue mode:** `get_next_queued_story` automatically skips queued stories
  whose `dependsOn` prerequisites are not yet `done` (and returns
  `story: null` with `blockedByDependencies` when all queued stories are
  blocked).
- **Single story & branch preparation:** `prepare_story_git` checks
  `story.dependsOn` and refuses with an error listing all unmet dependencies if
  any prerequisite story is missing or not `done`.
- If a targeted story (or all remaining queued stories) has unmet dependencies,
  **do NOT process it** — report the unmet dependencies clearly to the user and
  stop.

---

## Stage 1: Claim Story & Create Feature Branch

1. Verify all `story.dependsOn` prerequisites have `status: "done"` and claim the story:
   - Queue mode: call `get_next_queued_story` with `claim: true` (automatically skipping stories with unmet dependencies; inspect `effectiveModelConfig`, `effectivePipelineStrategies`, and any `blockedByDependencies` / `skippedBlockedStories`).
   - Single story mode: call `get_board_state`, confirm every story in `story.dependsOn` has `status: "done"` (stop and report unmet dependencies if not), resolve effective model/thinking and planning/development/ambiguity strategies (alongside any prior `story.decisionsMade`), then call `update_story` setting
     `status: "in_progress"` and `pipelineStage: "git_branch"`.
2. Call `prepare_story_git` with `requireFeatureBranch: true` so a new Git
   feature branch named for the User Story (`story/<id>-<slug>`) is created
   (either checked out directly or in an isolated worktree if `git_worktree` is
   configured). `prepare_story_git` also enforces the `dependsOn` completion
   gate and automatically transitions `pipelineStage`
   to `"developing"` when `effectivePlanningStrategy === "no_planning"` (and
   `"planning"` otherwise).
3. Record the resulting `gitBranch` and working directory (`worktreePath` if
   set, otherwise `workspacePath`). If branch creation fails, mark `blocked`
   and stop.

---

## Stage 2: Planning & Plan Verification (Controlled by `effectivePlanningStrategy`)

- **If `effectivePlanningStrategy === "no_planning"`:**
  **Skip Stage 2 completely** (do NOT launch `story-planner` or `story-verifier` in Plan Review Mode) and proceed directly to Stage 3.

Otherwise (`plan_only`, `plan_verify_once`, or `plan_verify_iterative`):

1. Ensure story `pipelineStage: "planning"`.
2. **Launch Planner Agent:** Call `invoke_subagent` with:
   - `TypeName: "story-planner"`
   - `Role: "Planner Agent"`
   - `Model`: resolved per **Gemini Model & Thinking Level Selection** above (omit when both resolve to `conversation_default`)
   - Prompt containing the story ID, title, description, acceptance criteria,
     **all attached User Story artifacts** (IDs, names, kinds, and file paths),
     the resolved **`effectiveAmbiguityStrategy`** (`ask_user` vs
     `best_judgment`), any already-logged **`story.decisionsMade`**,
     working directory, and feature branch name.
   Wait for the Planner Agent to finish (handling any
   `AMBIGUITIES_NEEDING_USER_INPUT` pause via the Suspend-Prompt-Log-Resume Loop
   under `ask_user`, and logging any newly reported `DECISIONS_MADE` entries via
   `add_story_decision` or `record_execution_run` `decisions` + `open_board`).
3. Save the plan via `save_story_plan` (writes `.backlog/plans/<id>-plan.md`
   and defaults `pipelineStage` to `"verifying_plan"` when Plan Verification is
   enabled or `"developing"` for `plan_only`) and log the run via
   `record_execution_run` (`kind: "plan"`, `actor: "story-planner"`).
4. **If `effectivePlanningStrategy === "plan_only"`:**
   **Skip Plan Verification completely** (do NOT launch `story-verifier` in Plan Review Mode) and proceed directly to Stage 3.
5. **Launch Verifier Agent (Plan Review Mode)** *(for `plan_verify_iterative` and `plan_verify_once`)*: Call `invoke_subagent` with:
   - `TypeName: "story-verifier"`
   - `Role: "Plan Verifier Agent"`
   - `Model`: resolved per **Gemini Model & Thinking Level Selection** above (omit when both resolve to `conversation_default`)
   - Prompt instructing **Mode 1: Plan Review**, passing the story, **all
     attached User Story artifacts**, the resolved
     **`effectiveAmbiguityStrategy`**, any already-logged
     **`story.decisionsMade`**, plan file path (and contents), and
     repository directory, requiring it to document any:
     1. potential violations of the architecture, coding standards, or other
        markdown documentation;
     2. potential oversights or code issues that could be introduced by the
        plan;
     3. misinterpretation of the User Story and its goals.
   Wait for the Verifier Agent to finish (if it pauses with
   `AMBIGUITIES_NEEDING_USER_INPUT` under `ask_user` without a `VERDICT:`, run
   the Suspend-Prompt-Log-Resume Loop without counting against
   `maxReviewIterations` or triggering `plan_verify_once` cancellation; once
   complete, log any newly reported `DECISIONS_MADE` entries).
6. Record the review via `record_execution_run` (`kind: "verify_plan"`,
   `actor: "story-verifier"`, `iteration`, `issues`, `status: "passed"|"failed"`).
7. **Branch on Plan Verification Verdict:**
   - If `VERDICT: APPROVED`, proceed to Stage 3.
   - If `VERDICT: ISSUES_FOUND` and `effectivePlanningStrategy === "plan_verify_once"`:
     Update the story to `status: "blocked"`, `pipelineStage: "failed"`, and a
     clear `blockerReason` summarizing the Plan Verification failure, call
     `open_board`, and **cancel/stop processing immediately** (do NOT loop back
     to the Planner Agent or proceed to Stage 3).
   - If `VERDICT: ISSUES_FOUND` and `effectivePlanningStrategy === "plan_verify_iterative"`:
     Send the exact documented issues back to the **same Planner Agent** via
     `send_message` (using its `conversationId`), wait for the revised plan,
     save it with `save_story_plan`, and launch a fresh `story-verifier` to
     re-review. Repeat until `VERDICT: APPROVED` (or `maxReviewIterations`).

---

## Stage 3: Developer Agent & Code Verification (Controlled by `effectiveDevelopmentStrategy`)

1. Update story `pipelineStage: "developing"`.
2. **Launch Developer Agent:** Call `invoke_subagent` with:
   - `TypeName: "story-developer"`
   - `Role: "Developer Agent"`
   - `Model`: resolved per **Gemini Model & Thinking Level Selection** above (omit when both resolve to `conversation_default`)
   - Prompt containing the User Story, **all attached User Story artifacts**,
     the resolved **`effectiveAmbiguityStrategy`** (`ask_user` vs
     `best_judgment`), any already-logged **`story.decisionsMade`**,
     the exact working directory (`worktreePath` or `workspacePath`), the
     feature branch name, and the execution-plan context matching
     `effectivePlanningStrategy`:
     - `plan_verify_iterative` / `plan_verify_once`: pass the verified/approved
       execution plan path & text.
     - `plan_only`: pass the saved (unverified) execution plan path & text
       produced by the Planner Agent.
     - `no_planning`: explicitly state that `No planning` is active (no
       execution plan file exists) and instruct the Developer Agent to
       implement directly from the User Story description, acceptance criteria,
       attached artifacts, and repository documentation.
   Wait for the Developer Agent to finish (handling any
   `AMBIGUITIES_NEEDING_USER_INPUT` pause via the Suspend-Prompt-Log-Resume Loop
   under `ask_user`, and logging any newly reported `DECISIONS_MADE` entries via
   `add_story_decision` or `record_execution_run` `decisions` + `open_board`).
3. Record the run via `record_execution_run` (`kind: "implement"`,
   `actor: "story-developer"`, `nextStoryStatus: "validating"`, and
   `nextPipelineStage: "building"` if `effectiveDevelopmentStrategy === "develop_build_only"`
   or `nextPipelineStage: "verifying_code"` otherwise).
4. **If `effectiveDevelopmentStrategy === "develop_build_only"`:**
   **Skip Code Verification completely** (do NOT launch `story-verifier` in Code Review Mode) and proceed directly to Stage 4.
5. **Launch Verifier Agent (Code Review Mode)** *(for `develop_build_verify_iterative` and `develop_build_verify_once`)*: Call `invoke_subagent` with:
   - `TypeName: "story-verifier"`
   - `Role: "Code Verifier Agent"`
   - `Model`: resolved per **Gemini Model & Thinking Level Selection** above (omit when both resolve to `conversation_default`)
   - Prompt instructing **Mode 2: Code Review**, passing the story,
     acceptance criteria, **all attached User Story artifacts**, the resolved
     **`effectiveAmbiguityStrategy`**, any already-logged
     **`story.decisionsMade`**, execution plan
     status/file (verified plan, unverified `plan_only` plan, or explicit
     `no_planning` notice), base branch, feature branch, and working directory,
     requiring it to document any:
     1. potential bugs;
     2. violations of architecture, coding standards, or other markdown
        documentation;
     3. inconsistencies with what the User Story actually asked to be
        delivered;
     4. changes beyond the scope of what the User Story called for.
   Wait for the Verifier Agent to finish (if it pauses with
   `AMBIGUITIES_NEEDING_USER_INPUT` under `ask_user` without a `VERDICT:`, run
   the Suspend-Prompt-Log-Resume Loop without counting against
   `maxReviewIterations` or triggering `develop_build_verify_once` cancellation;
   once complete, log any newly reported `DECISIONS_MADE` entries).
6. Record the code review via `record_execution_run` (`kind: "verify_code"`,
   `actor: "story-verifier"`, `iteration`, `issues`, `criterionVerdicts`,
   `status: "passed"|"failed"`).
7. **Branch on Code Verification Verdict:**
   - If `VERDICT: APPROVED`, proceed to Stage 4.
   - If `VERDICT: ISSUES_FOUND` and `effectiveDevelopmentStrategy === "develop_build_verify_once"`:
     Update the story to `status: "blocked"`, `pipelineStage: "failed"`, and a
     clear `blockerReason` summarizing the Code Verification failure, call
     `open_board`, and **cancel/stop processing immediately** (do NOT loop back
     to the Developer Agent or proceed to Stage 4).
   - If `VERDICT: ISSUES_FOUND` and `effectiveDevelopmentStrategy === "develop_build_verify_iterative"`:
     Send the exact documented issues back to the **same Developer Agent** via
     `send_message`, wait for fixes, record the fix run, and launch a fresh
     `story-verifier` to re-review. Repeat until `VERDICT: APPROVED` (or
     `maxReviewIterations`).

---

## Stage 4: Build Agent (Controlled by `effectiveDevelopmentStrategy`)

1. Update story `pipelineStage: "building"`.
2. **Launch Build Agent:** Call `invoke_subagent` with:
   - `TypeName: "story-builder"`
   - `Role: "Build Agent"`
   - `Model`: resolved per **Gemini Model & Thinking Level Selection** above (omit when both resolve to `conversation_default`)
   - Prompt containing the working directory, feature branch, project
     `buildCommand` & `testCommand`, and story `validationCommands`.
   Wait for the Build Agent to finish.
   *(You may also run `run_validation_checks` with `kind: "build"` so exact
   stdout/stderr/exit codes are captured in `.backlog/runs/`.)*
3. Record the build run via `record_execution_run` (`kind: "build"`,
   `actor: "story-builder"`, `iteration`, `issues`, `status: "passed"|"failed"`).
4. **Branch on Build Verdict:**
   - If `VERDICT: PASSED`, proceed to Stage 5.
   - If `VERDICT: ISSUES_FOUND` and `effectiveDevelopmentStrategy === "develop_build_verify_once"`:
     Update the story to `status: "blocked"`, `pipelineStage: "failed"`, and a
     clear `blockerReason` summarizing the Build/Test failure, call
     `open_board`, and **cancel/stop processing immediately** (do NOT loop back
     to the Developer Agent).
   - If `VERDICT: ISSUES_FOUND` and `effectiveDevelopmentStrategy === "develop_build_only"`:
     Send the exact documented build errors back to the **same Developer Agent**
     via `send_message`, wait for fixes, and re-run **Build Agent** iteratively
     (up to `maxReviewIterations`, without invoking Code Verifier) until
     `VERDICT: PASSED`.
   - If `VERDICT: ISSUES_FOUND` and `effectiveDevelopmentStrategy === "develop_build_verify_iterative"`:
     Send the exact documented build errors back to the **same Developer Agent**
     via `send_message`, wait for fixes, and re-run **Code Verification** (if
     code changed materially) and **Build Agent** iteratively (up to
     `maxReviewIterations`) until `VERDICT: PASSED`.

---

## Stage 5: Release Agent (Commit, Merge, Push, Tag, Deploy)

1. Update story `pipelineStage: "releasing"`.
2. **Launch Release Agent:** Call `invoke_subagent` with:
   - `TypeName: "story-releaser"`
   - `Role: "Release Agent"`
   - `Model`: resolved per **Gemini Model & Thinking Level Selection** above (omit when both resolve to `conversation_default`)
   - Prompt providing the story ID, title, feature branch, `worktreePath` (if
     any), primary `workspacePath`, `defaultBaseBranch`, `versionFile`,
     `tagPrefix`, and `deployCommand`, instructing it to:
     - **First check for `DEPLOY.md`** in the repository root: if present (or
       if `deployCommand` directs following a runbook), follow `DEPLOY.md`
       verbatim (version lockstep, patch notes, stage-by-name & LFS Git rules,
       exports/verifications, distribution, server deployment, and post-deploy
       checklist offers) while merging the story's feature branch cleanly into
       the base branch.
     - Otherwise, perform standard commit, merge, push, version tag, and
       `deployCommand` deployment.
     - Report the structured `DEPLOYMENT_OUTCOME: SUCCEEDED|FAILED`, `VERSION`,
       `TAG`, `COMMIT`, `POST_DEPLOY_OFFERS`, and `DETAILS`.
   Wait for the Release Agent to finish.
   *(Only use the helper MCP tool `release_story_git` for simple repos without
   a custom `DEPLOY.md` runbook, since `release_story_git` uses `git add -A`
   and standard 3-part semver.)*

---

## Stage 6: Update Story Status & Refresh Board

1. Record the release run via `record_execution_run` (`kind: "release"`,
   `actor: "story-releaser"`) and update the story via `update_story`:
   - If **deployment succeeded**:
     - `status: "done"`
     - `pipelineStage: "released"`
     - `deploymentStatus: "succeeded"`
     - `releaseVersion`, `releaseTag`, `releaseCommit`
     - `blockerReason: null`
   - If **deployment or release failed**:
     - `status: "blocked"`
     - `pipelineStage: "failed"`
     - `deploymentStatus: "failed"`
     - `blockerReason`: exact step and error reported by the Release Agent
2. Call `open_board` so the SprintForge UI updates immediately.
3. In your final response to the user, include any `POST_DEPLOY_OFFERS`
   returned by the Release Agent (for example, offering to run a post-deploy
   test suite without auto-running it when `DEPLOY.md` specifies asking first).

## Queue Mode

When processing the full execution queue sequentially:
- Repeat Stages 1–6 for each queued story until the queue is empty.
- Stop and report clearly if any story ends up `blocked`.
