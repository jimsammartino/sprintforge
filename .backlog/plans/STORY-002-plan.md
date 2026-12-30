# Execution Plan — STORY-002: Add Planning Strategy and Development Strategy Options to Repo UI and User Story UI

## 1. Goal & Acceptance Criteria Mapping

**Goal:** Add **Planning Strategy** and **Development Strategy** dropdowns to every Repo UI surface (defaulting new Repos to `[Recommended] Plan and Verify iteratively` and `[Recommended] Develop, Build and Verify iteratively`, and strictly excluding `<Use Repo default>`) and every User Story UI surface (including `<Use Repo default>` as the first option and default for new User Stories). Wire full `.backlog/` persistence, backwards compatibility, strict Zod validation, effective strategy resolution, backend stage transitions, dynamic orchestrator prompt generation, plugin skill/rule/agent instructions, UI stepper & badge updates, and automated E2E tests.

| Criterion / Requirement | How Satisfied | How Verified |
| :--- | :--- | :--- |
| **AC-1:** Ensure that the selected or inherited Planning Strategy is actually applied correctly when processing User Stories. | 1. Pure shared resolver `resolveStoryPipelineStrategies(story, config)` in `src/strategies.ts` resolves `story.planningStrategy === 'repo_default'` → `config.planningStrategy` (defaulting to `'plan_verify_iterative'`) and derives explicit behavioral flags (`runPlanner`, `runPlanVerifier`, `iteratePlanVerification`).<br>2. `BacklogStore.getEffectivePipelineStrategies()` and `src/server.ts` return `effectivePipelineStrategies` from `get_next_queued_story` and surface effective values in `summarizeStory`.<br>3. Backend stage transitions natively honor the strategy: `prepare_story_git` sets `pipelineStage: 'developing'` (skipping `'planning'`) when `no_planning`, and `BacklogStore.saveStoryPlan()` defaults `pipelineStage: 'developing'` (skipping `'verifying_plan'`) when `plan_only`.<br>4. `ui/src/prompts.ts` (`buildExecuteStoryPrompt`, `buildRunQueuePrompt`), `plugin/skills/sprintforge-execute/SKILL.md`, `plugin/rules/AGENTS.md`, `plugin/agents/story-developer.md`, `plugin/agents/story-verifier.md`, and `plugin/agents/story-releaser.md` codify exact execution behavior for all 4 planning strategies (`plan_verify_iterative`, `plan_verify_once`, `plan_only`, `no_planning`). | Automated E2E tests in `tests/sprintforge.test.mjs` verify all inheritance/override combinations via `get_next_queued_story`, backend `prepare_story_git` & `save_story_plan` stage transitions, prompt strings in `dist/ui/index.html`, and skill/rule doc synchronization. |
| **AC-2:** Ensure that the selected or inherited Development Strategy is actually applied correctly when processing User Stories. | 1. `resolveStoryPipelineStrategies(story, config)` resolves `story.developmentStrategy === 'repo_default'` → `config.developmentStrategy` (defaulting to `'develop_build_verify_iterative'`) and derives explicit flags (`runCodeVerifier`, `iterateCodeVerification`, `iterateBuildFixes`).<br>2. `get_next_queued_story` returns `effectivePipelineStrategies` and `summarizeStory` surfaces inherited/overridden effective development strategy.<br>3. `ui/src/prompts.ts` dynamically tailors the exact Developer / Code Verifier / Build Agent steps for all 3 development strategies (`develop_build_verify_iterative`, `develop_build_verify_once`, `develop_build_only`).<br>4. `plugin/skills/sprintforge-execute/SKILL.md`, `plugin/rules/AGENTS.md`, and `plugin/agents/story-releaser.md` enforce exact iterative, fail-fast cancel (`blocked` + `pipelineStage: "failed"`), and build-only (skip Code Verifier) execution rules. | Automated E2E tests in `tests/sprintforge.test.mjs` verify all inheritance/override combinations and derived flags via `get_next_queued_story`, schema validation, UI bundle prompt/label presence, and skill/rule doc coverage. |
| **Story UI & Default Requirements:** Exact option lists, `<Use Repo default>` in User Story UI only, and Repo defaults set to the `[Recommended]` options. | 1. `src/strategies.ts` defines exact option labels matching the story specification verbatim.<br>2. Repo UI (`ManageReposModal` Add & Edit, `WorkspaceModal`, `SettingsModal`) renders `Planning Strategy` and `Development Strategy` with `REPO_*` option arrays (excluding `'repo_default'`), defaulting new repos to `'plan_verify_iterative'` / `'develop_build_verify_iterative'`.<br>3. User Story UI (`CreateStoryModal`, `StoryDrawer`) renders `Planning Strategy` and `Development Strategy` with `STORY_*` option arrays (starting with `<Use Repo default>`), defaulting new stories to `'repo_default'`, plus `Repo default: ...` hints.<br>4. Server Zod schemas reject `'repo_default'` on Repo tools and accept `'repo_default'` on Story tools. | `npx tsc --noEmit`, `npm run build`, schema rejection tests, Repo/Story default persistence checks, and exact UI bundle label assertions in `tests/sprintforge.test.mjs`. |

---

## 2. Documentation & Architecture Compliance Checklist

- [x] **Strict TypeScript (`tsconfig.json`: `"strict": true`, `"moduleResolution": "Bundler"`, `"jsx": "react-jsx"`):** All new types, guards, React props, and Zod schemas compile with zero errors and no `any` / unsafe casts.
- [x] **Dual-bundler ESM compatibility (`scripts/build-server.mjs` esbuild + `vite.config.ts` Vite):**
  - `src/types.ts` remains pure TypeScript types/interfaces.
  - New `src/strategies.ts` follows the exact `src/models.ts` pattern: self-contained, dependency-free, using only `import type` from `./types.js` so both `src/*.ts` (esbuild, `.js` relative extensions) and `ui/src/*` (Vite, extensionless imports like `../../src/strategies` or `../../../src/strategies`) bundle cleanly with zero resolution issues.
- [x] **Git-native `.backlog/` storage (`README.md`, `plugin/README.md`):** New fields persist as human-readable JSON keys in `.backlog/config.json` and YAML frontmatter keys in `.backlog/stories/STORY-xxx.md`, with safe fallback defaults for pre-existing files.
- [x] **Plugin rules, skills & agent consistency (`plugin/rules/AGENTS.md`, `plugin/skills/sprintforge-execute/SKILL.md`, `plugin/agents/story-developer.md`, `plugin/agents/story-verifier.md`, `plugin/agents/story-releaser.md`):** Orchestrator rules, pipeline stage instructions, and subagent preconditions/expectations stay 100% synchronized with runtime strategy behavior.
- [x] **Existing CSS design system (`ui/src/styles.css`):** Reuse `.sf-field`, `.sf-label`, `.sf-select`, `.sf-field-hint`, `.sf-pill`, `.sf-step`; add only `.sf-step.skipped` for skipped stages in the `StoryDrawer` pipeline stepper.
- [x] **Build-before-test contract (`package.json`):** `npm test` executes `node --test tests/*.test.mjs` against `dist/server/sprintforge-server.mjs` and `dist/ui/index.html`, so `npm run build` must run before `npm test`.

---

## 3. Concrete File-by-File Plan

### 3.1 `src/types.ts` (Modify)
Add Planning Strategy and Development Strategy types alongside the existing model/thinking types:

1. **New strategy types:**
   ```ts
   export type PlanningStrategy =
     | 'plan_verify_iterative'
     | 'plan_verify_once'
     | 'plan_only'
     | 'no_planning';

   export type StoryPlanningStrategy = 'repo_default' | PlanningStrategy;

   export type DevelopmentStrategy =
     | 'develop_build_verify_iterative'
     | 'develop_build_verify_once'
     | 'develop_build_only';

   export type StoryDevelopmentStrategy = 'repo_default' | DevelopmentStrategy;

   export interface ResolvedStoryPipelineStrategies {
     storyPlanningStrategy: StoryPlanningStrategy;
     storyDevelopmentStrategy: StoryDevelopmentStrategy;
     repoPlanningStrategy: PlanningStrategy;
     repoDevelopmentStrategy: DevelopmentStrategy;
     effectivePlanningStrategy: PlanningStrategy;
     effectiveDevelopmentStrategy: DevelopmentStrategy;
     runPlanner: boolean;
     runPlanVerifier: boolean;
     iteratePlanVerification: boolean;
     runCodeVerifier: boolean;
     iterateCodeVerification: boolean;
     iterateBuildFixes: boolean;
   }
   ```
2. **Update `Story` interface:** Add directly after `thinkingLevel`:
   ```ts
   planningStrategy: StoryPlanningStrategy;
   developmentStrategy: StoryDevelopmentStrategy;
   ```
3. **Update `ProjectConfig` interface:** Add directly after `thinkingLevel`:
   ```ts
   planningStrategy: PlanningStrategy;
   developmentStrategy: DevelopmentStrategy;
   ```
4. **Update `WorkspaceEntry` interface:** Add optional repo strategy fields so `ManageReposModal` Edit mode populates saved values cleanly:
   ```ts
   planningStrategy?: PlanningStrategy;
   developmentStrategy?: DevelopmentStrategy;
   ```

---

### 3.2 `src/strategies.ts` (Create)
Create a self-contained, dependency-free module (mirroring `src/models.ts`, using only `import type` from `./types.js`):

1. **Canonical constants & defaults:**
   - `export const PLANNING_STRATEGIES = ['plan_verify_iterative', 'plan_verify_once', 'plan_only', 'no_planning'] as const;`
   - `export const DEVELOPMENT_STRATEGIES = ['develop_build_verify_iterative', 'develop_build_verify_once', 'develop_build_only'] as const;`
   - `export const DEFAULT_REPO_PLANNING_STRATEGY: PlanningStrategy = 'plan_verify_iterative';`
   - `export const DEFAULT_REPO_DEVELOPMENT_STRATEGY: DevelopmentStrategy = 'develop_build_verify_iterative';`
   - `export const DEFAULT_STORY_PLANNING_STRATEGY: StoryPlanningStrategy = 'repo_default';`
   - `export const DEFAULT_STORY_DEVELOPMENT_STRATEGY: StoryDevelopmentStrategy = 'repo_default';`
   - `const USE_REPO_DEFAULT_LABEL = '<Use Repo default>';`

2. **Exact dropdown option tables (matching story labels verbatim):**
   - `export const REPO_PLANNING_STRATEGY_OPTIONS: ReadonlyArray<{ value: PlanningStrategy; label: string }>`:
     1. `{ value: 'plan_verify_iterative', label: '[Recommended] Plan and Verify iteratively' }`
     2. `{ value: 'plan_verify_once', label: 'Plan and Verify (cancel if verification fails)' }`
     3. `{ value: 'plan_only', label: 'Plan only' }`
     4. `{ value: 'no_planning', label: 'No planning' }`
   - `export const STORY_PLANNING_STRATEGY_OPTIONS: ReadonlyArray<{ value: StoryPlanningStrategy; label: string }>`:
     - `{ value: 'repo_default', label: '<Use Repo default>' }` followed by `...REPO_PLANNING_STRATEGY_OPTIONS`
   - `export const REPO_DEVELOPMENT_STRATEGY_OPTIONS: ReadonlyArray<{ value: DevelopmentStrategy; label: string }>`:
     1. `{ value: 'develop_build_verify_iterative', label: '[Recommended] Develop, Build and Verify iteratively' }`
     2. `{ value: 'develop_build_verify_once', label: 'Develop, Build and Verify (cancel if verification fails)' }`
     3. `{ value: 'develop_build_only', label: 'Develop and Build only' }`
   - `export const STORY_DEVELOPMENT_STRATEGY_OPTIONS: ReadonlyArray<{ value: StoryDevelopmentStrategy; label: string }>`:
     - `{ value: 'repo_default', label: '<Use Repo default>' }` followed by `...REPO_DEVELOPMENT_STRATEGY_OPTIONS`

3. **Type guards (for backwards-compatible config/frontmatter loading):**
   - `isPlanningStrategy(v: unknown): v is PlanningStrategy`
   - `isStoryPlanningStrategy(v: unknown): v is StoryPlanningStrategy`
   - `isDevelopmentStrategy(v: unknown): v is DevelopmentStrategy`
   - `isStoryDevelopmentStrategy(v: unknown): v is StoryDevelopmentStrategy`

4. **Display formatters:**
   - `formatPlanningStrategyLabel(strategy: PlanningStrategy | StoryPlanningStrategy): string` — returns exact dropdown label.
   - `formatDevelopmentStrategyLabel(strategy: DevelopmentStrategy | StoryDevelopmentStrategy): string` — returns exact dropdown label.
   - `formatPlanningStrategyShortLabel(strategy: PlanningStrategy): string` — compact badge text (`Plan+Verify (Iter)`, `Plan+Verify (Once)`, `Plan only`, `No planning`).
   - `formatDevelopmentStrategyShortLabel(strategy: DevelopmentStrategy): string` — compact badge text (`Dev+Build+Verify (Iter)`, `Dev+Build+Verify (Once)`, `Dev+Build only`).

5. **Pure strategy resolver:**
   - `resolveStoryPipelineStrategies(story: Partial<Pick<Story, 'planningStrategy' | 'developmentStrategy'>>, config?: Partial<Pick<ProjectConfig, 'planningStrategy' | 'developmentStrategy'>>): ResolvedStoryPipelineStrategies`:
     - `repoPlanningStrategy`: `config && isPlanningStrategy(config.planningStrategy) ? config.planningStrategy : DEFAULT_REPO_PLANNING_STRATEGY`
     - `repoDevelopmentStrategy`: `config && isDevelopmentStrategy(config.developmentStrategy) ? config.developmentStrategy : DEFAULT_REPO_DEVELOPMENT_STRATEGY`
     - `storyPlanningStrategy`: `isStoryPlanningStrategy(story.planningStrategy) ? story.planningStrategy : DEFAULT_STORY_PLANNING_STRATEGY`
     - `storyDevelopmentStrategy`: `isStoryDevelopmentStrategy(story.developmentStrategy) ? story.developmentStrategy : DEFAULT_STORY_DEVELOPMENT_STRATEGY`
     - `effectivePlanningStrategy`: `storyPlanningStrategy === 'repo_default' ? repoPlanningStrategy : storyPlanningStrategy`
     - `effectiveDevelopmentStrategy`: `storyDevelopmentStrategy === 'repo_default' ? repoDevelopmentStrategy : storyDevelopmentStrategy`
     - Derived flags:
       - `runPlanner`: `effectivePlanningStrategy !== 'no_planning'`
       - `runPlanVerifier`: `effectivePlanningStrategy === 'plan_verify_iterative' || effectivePlanningStrategy === 'plan_verify_once'`
       - `iteratePlanVerification`: `effectivePlanningStrategy === 'plan_verify_iterative'`
       - `runCodeVerifier`: `effectiveDevelopmentStrategy === 'develop_build_verify_iterative' || effectiveDevelopmentStrategy === 'develop_build_verify_once'`
       - `iterateCodeVerification`: `effectiveDevelopmentStrategy === 'develop_build_verify_iterative'`
       - `iterateBuildFixes`: `effectiveDevelopmentStrategy === 'develop_build_verify_iterative' || effectiveDevelopmentStrategy === 'develop_build_only'`

---

### 3.3 `src/store.ts` (Modify)
Import guards, defaults, and `resolveStoryPipelineStrategies` from `./strategies.js` and types from `./types.js`:

1. **`updateWorkspaceEntry`:**
   - Accept optional `planningStrategy?: PlanningStrategy` and `developmentStrategy?: DevelopmentStrategy` in `updates`.
   - Include both in `hasConfigUpdates`, persist onto `cfg` when initialized, and forward to `ensureBacklogInitialized` when `initIfMissing` is true.
2. **`listEnrichedWorkspaces`:**
   - Default `planningStrategy = DEFAULT_REPO_PLANNING_STRATEGY` and `developmentStrategy = DEFAULT_REPO_DEVELOPMENT_STRATEGY`.
   - Populate from `cfg.planningStrategy` and `cfg.developmentStrategy` when initialized and attach to returned `WorkspaceEntry`.
3. **`ensureBacklogInitialized` & `initWorkspace`:**
   - Accept optional `planningStrategy?: PlanningStrategy` and `developmentStrategy?: DevelopmentStrategy` in `opts`.
   - Update existing config when defined; default new configs to `opts?.planningStrategy ?? DEFAULT_REPO_PLANNING_STRATEGY` (`'plan_verify_iterative'`) and `opts?.developmentStrategy ?? DEFAULT_REPO_DEVELOPMENT_STRATEGY` (`'develop_build_verify_iterative'`).
4. **`readConfig`:**
   - Backwards-compatible fallback for legacy `.backlog/config.json`:
     - `planningStrategy: isPlanningStrategy(raw.planningStrategy) ? raw.planningStrategy : DEFAULT_REPO_PLANNING_STRATEGY`
     - `developmentStrategy: isDevelopmentStrategy(raw.developmentStrategy) ? raw.developmentStrategy : DEFAULT_REPO_DEVELOPMENT_STRATEGY`
5. **`updateConfig`:**
   - Add `'planningStrategy' | 'developmentStrategy'` to `patch` Pick union and persist when defined.
6. **`listStories`:**
   - Backwards-compatible fallback for legacy `.backlog/stories/STORY-xxx.md`:
     - `planningStrategy: isStoryPlanningStrategy(data.planningStrategy) ? data.planningStrategy : DEFAULT_STORY_PLANNING_STRATEGY`
     - `developmentStrategy: isStoryDevelopmentStrategy(data.developmentStrategy) ? data.developmentStrategy : DEFAULT_STORY_DEVELOPMENT_STRATEGY`
7. **New helper `getEffectivePipelineStrategies(workspacePath: string, story: Story): ResolvedStoryPipelineStrategies`:**
   - Reads `cfg = this.readConfig(workspacePath)` and returns `resolveStoryPipelineStrategies(story, cfg)`.
8. **Strategy-aware `saveStoryPlan(workspacePath: string, storyId: string, planMarkdown: string, pipelineStage?: PipelineStage)`:**
   - Replace the hardcoded `pipelineStage: PipelineStage = 'verifying_plan'` default parameter with optional `pipelineStage?: PipelineStage`.
   - Inside `saveStoryPlan`, compute the effective stage cleanly in one place after loading `story = this.getStory(workspacePath, storyId)`:
     ```ts
     const resolvedStage: PipelineStage =
       pipelineStage ??
       (this.getEffectivePipelineStrategies(workspacePath, story).runPlanVerifier
         ? 'verifying_plan'
         : 'developing');
     ```
   - Pass `pipelineStage: resolvedStage` to `this.updateStory(...)` so both direct `BacklogStore` callers and MCP server callers automatically skip `'verifying_plan'` when `plan_only` is in effect.
9. **`createStory`, `updateStory`, and `saveStory`:**
   - Accept optional `planningStrategy?: StoryPlanningStrategy` and `developmentStrategy?: StoryDevelopmentStrategy`.
   - Default new stories in `createStory` to `'repo_default'` for both.
   - Preserve existing values in `updateStory` when omitted.
   - Serialize `planningStrategy: story.planningStrategy` and `developmentStrategy: story.developmentStrategy` into YAML frontmatter in `saveStory`.

---

### 3.4 `src/server.ts` (Modify)
Import strategy constants & formatters from `./strategies.js` and `ResolvedStoryPipelineStrategies` from `./types.js`:

1. **Strict Zod schemas:**
   ```ts
   const repoPlanningStrategySchema = z.enum(PLANNING_STRATEGIES);
   const storyPlanningStrategySchema = z.enum(['repo_default', ...PLANNING_STRATEGIES]);
   const repoDevelopmentStrategySchema = z.enum(DEVELOPMENT_STRATEGIES);
   const storyDevelopmentStrategySchema = z.enum(['repo_default', ...DEVELOPMENT_STRATEGIES]);
   ```
   - Repo tools strictly reject `'repo_default'`; Story tools accept `'repo_default'` plus all concrete strategies.
2. **`summarizeBoard(board)`:**
   - Add a line displaying Repo-wide planning & development strategies right after the Model/Thinking line:
     `Planning Strategy: ${formatPlanningStrategyLabel(board.config.planningStrategy)} | Development Strategy: ${formatDevelopmentStrategyLabel(board.config.developmentStrategy)}`
3. **`summarizeStory(story, strategy?, resolvedModel?, resolvedStrategies?)`:**
   - Add `Planning Strategy` and `Development Strategy` lines, annotating `(effective: ...)` when `'repo_default'` is selected and `resolvedStrategies` is provided.
4. **Repo MCP tools (`init_or_select_workspace`, `update_project_config`, `app_update_workspace`):**
   - Add optional `planningStrategy: repoPlanningStrategySchema.optional().describe(...)` and `developmentStrategy: repoDevelopmentStrategySchema.optional().describe(...)` to each tool's `inputSchema`, forward to `store`, and include in `update_project_config` text output.
   - Update tool descriptions on `update_project_config` and `app_update_workspace` to explicitly mention `planningStrategy` and `developmentStrategy`.
5. **Story MCP tools (`create_story`, `update_story`):**
   - Add optional `planningStrategy: storyPlanningStrategySchema.optional().describe(...)` and `developmentStrategy: storyDevelopmentStrategySchema.optional().describe(...)` to `inputSchema`, forward to `store`, and pass `store.getEffectivePipelineStrategies(ws, story)` to `summarizeStory`.
   - Update `update_story` tool description to mention `planningStrategy` and `developmentStrategy`.
6. **`get_next_queued_story`:**
   - Compute `const effectivePipelineStrategies = store.getEffectivePipelineStrategies(ws, next);`.
   - Pass into `summarizeStory(next, strategy, effectiveModelConfig, effectivePipelineStrategies)`.
   - Return `effectivePipelineStrategies` inside `structuredContent`.
7. **Strategy-aware backend stage transitions (`prepare_story_git`, `save_story_plan`):**
   - In `prepare_story_git`: resolve `effectiveStrategies = store.getEffectivePipelineStrategies(ws, story)` and set `pipelineStage: effectiveStrategies.runPlanner ? 'planning' : 'developing'` so `no_planning` skips `'planning'` in stored story state.
   - In `save_story_plan`: pass `args.pipelineStage as PipelineStage | undefined` directly to `store.saveStoryPlan(ws, args.storyId, args.planMarkdown, args.pipelineStage as PipelineStage | undefined)` (relying on `BacklogStore.saveStoryPlan`'s strategy-aware default without a redundant `store.getStory` call), and update the `pipelineStage` parameter description to state: `'Optional pipelineStage to set (defaults to verifying_plan when Plan Verification is enabled, or developing for plan_only).'`.

---

### 3.5 `ui/src/prompts.ts` (Modify)
Import `formatPlanningStrategyLabel`, `formatDevelopmentStrategyLabel`, `formatPlanningStrategyShortLabel`, `formatDevelopmentStrategyShortLabel`, and `resolveStoryPipelineStrategies` from `../../src/strategies`, and `ResolvedStoryPipelineStrategies` from `../../src/types`:

1. **Helper `formatStrategyDirective(resolved: ResolvedStoryPipelineStrategies): string`:**
   - Formats exact Planning Strategy and Development Strategy selections with inheritance annotation when `'repo_default'` is used (e.g., `Planning Strategy: <Use Repo default> (inherited from Repo: Plan only) | Development Strategy: Develop and Build only`).
2. **`buildExecuteStoryPrompt`:**
   - Resolve `const resolvedStrategies = resolveStoryPipelineStrategies(story, board.config);`.
   - Emit `formatStrategyDirective(resolvedStrategies)` directly beneath `formatModelDirective(resolvedModel)`.
   - **Dynamically build sequentially numbered stage instructions** tailored strictly to `resolvedStrategies.effectivePlanningStrategy` and `resolvedStrategies.effectiveDevelopmentStrategy`:
     - **Branch step (always #1):** Create a new Git feature branch named for `${story.id}` via `prepare_story_git` (`requireFeatureBranch: true`).
     - **Planning steps (by `effectivePlanningStrategy`):**
       - `plan_verify_iterative`:
         - Launch **Planner Agent** (`story-planner`) to write an execution plan; save it via `save_story_plan`.
         - Launch **Verifier Agent** (`story-verifier`, Plan Review Mode) to audit the plan for (1) architecture/coding-standards/markdown-doc violations, (2) potential oversights/code issues, and (3) story misinterpretation. If any issues are found, send them back to the Planner Agent and re-verify iteratively (up to `maxReviewIterations`) until `VERDICT: APPROVED`.
       - `plan_verify_once`:
         - Launch **Planner Agent** (`story-planner`) to write an execution plan; save it via `save_story_plan`.
         - Launch **Verifier Agent** (`story-verifier`, Plan Review Mode) **once** (single pass — do NOT loop). If `VERDICT: ISSUES_FOUND`, record the failed `verify_plan` run via `record_execution_run`, mark `${story.id}` `status: "blocked"` with `pipelineStage: "failed"` and a clear `blockerReason`, call `open_board`, and **cancel/stop processing immediately** (do NOT send issues back to the Planner Agent or proceed to Development).
       - `plan_only`:
         - Launch **Planner Agent** (`story-planner`) to write an execution plan; save it via `save_story_plan` (`pipelineStage: "developing"`). **Skip Plan Verification (`story-verifier` Plan Review Mode) completely** and proceed directly to Development.
       - `no_planning`:
         - Emit an explicit step/directive noting: **Skip Planning (`story-planner`) and Plan Verification (`story-verifier` Plan Review Mode) completely** — proceed directly from Feature Branch to Development.
     - **Development, Verification & Build steps (by `effectiveDevelopmentStrategy`):**
       - **Developer Agent step:**
         - If `resolvedStrategies.runPlanner` is `true`: Launch **Developer Agent** (`story-developer`) to execute the execution plan in the new feature branch.
         - If `resolvedStrategies.runPlanner` is `false`: Launch **Developer Agent** (`story-developer`) to implement `${story.id}` directly in the new feature branch from the User Story description, acceptance criteria, attached artifacts, and repository documentation (no execution plan file exists under `No planning`).
       - **`develop_build_verify_iterative`:**
         - Launch **Verifier Agent** (`story-verifier`, Code Review Mode) to audit bugs, architecture/coding-standards/markdown-doc violations, story inconsistencies, and out-of-scope edits; if any issues are found, send them back to the Developer Agent and re-verify iteratively (up to `maxReviewIterations`) until `VERDICT: APPROVED`.
         - Launch **Build Agent** (`story-builder`) to build and test the feature branch and document any build errors/failures; if any issues are found, send them back to the Developer Agent (re-verifying code if changed materially) and re-run Build Agent iteratively (up to `maxReviewIterations`) until `VERDICT: PASSED`.
       - **`develop_build_verify_once`:**
         - Launch **Verifier Agent** (`story-verifier`, Code Review Mode) **once** (single pass — do NOT loop). If `VERDICT: ISSUES_FOUND`, record the failed `verify_code` run via `record_execution_run`, mark `${story.id}` `status: "blocked"` with `pipelineStage: "failed"` and a clear `blockerReason`, call `open_board`, and **cancel/stop processing immediately** (do NOT loop back to the Developer Agent).
         - Launch **Build Agent** (`story-builder`) **once** (single pass — do NOT loop) to build and test the feature branch. If `VERDICT: ISSUES_FOUND`, record the failed `build` run via `record_execution_run`, mark `${story.id}` `status: "blocked"` with `pipelineStage: "failed"` and a clear `blockerReason`, call `open_board`, and **cancel/stop processing immediately** (do NOT loop back to the Developer Agent).
       - **`develop_build_only`:**
         - **Skip Code Verification (`story-verifier` Code Review Mode) completely.** Launch **Build Agent** (`story-builder`) to build and test the feature branch and document any build errors/failures. If any build or test failures are found, send them back to the Developer Agent and re-run the Build Agent iteratively (up to `maxReviewIterations`, without invoking Code Verifier) until `VERDICT: PASSED`.
     - **Release step (always):** Launch **Release Agent** (`story-releaser`) to follow `DEPLOY.md` if present (or standard commit, merge, push, version tag, and `deployCommand`) and report the exact deployment outcome.
     - **Finalization step (always):** Record every executed stage run via `record_execution_run`, update `${story.id}`'s final status according to the Release Agent's deployment outcome (`done` on success, `blocked` on failure), and call `open_board`.
3. **`buildRunQueuePrompt`:**
   - Include each queued story's resolved Planning Strategy and Development Strategy in the queue listing.
   - Instruct the orchestrator to inspect both `effectiveModelConfig` and `effectivePipelineStrategies` from `get_next_queued_story` (`claim: true`) and execute each story strictly according to its resolved `effectivePlanningStrategy` and `effectiveDevelopmentStrategy` per `sprintforge-execute`.

---

### 3.6 `ui/src/components/Modals.tsx` (Modify)
Import from `../../../src/strategies`:
`DEFAULT_REPO_PLANNING_STRATEGY`, `DEFAULT_REPO_DEVELOPMENT_STRATEGY`, `REPO_PLANNING_STRATEGY_OPTIONS`, `REPO_DEVELOPMENT_STRATEGY_OPTIONS`, `STORY_PLANNING_STRATEGY_OPTIONS`, `STORY_DEVELOPMENT_STRATEGY_OPTIONS`, `formatPlanningStrategyLabel`, `formatDevelopmentStrategyLabel`, and types `PlanningStrategy`, `DevelopmentStrategy`, `StoryPlanningStrategy`, `StoryDevelopmentStrategy` from `../../../src/types`.

Update EVERY Repo UI modal and Story creation modal (placing `Planning Strategy` and `Development Strategy` as full-width `.sf-field` dropdowns directly beneath `Thinking Level` so full labels never truncate):

1. **`ManageReposModal` (Add Repo mode):**
   - Extend `onAddRepo` prop signature with `planningStrategy: PlanningStrategy; developmentStrategy: DevelopmentStrategy;`.
   - State: `addPlanningStrategy` (init `DEFAULT_REPO_PLANNING_STRATEGY`), `addDevelopmentStrategy` (init `DEFAULT_REPO_DEVELOPMENT_STRATEGY`), both reset in `openAddForm()`.
   - Render `Planning Strategy` (`REPO_PLANNING_STRATEGY_OPTIONS`) and `Development Strategy` (`REPO_DEVELOPMENT_STRATEGY_OPTIONS`).
   - Pass both to `onAddRepo(...)`.
2. **`ManageReposModal` (Edit Repo mode):**
   - Extend `onEditRepo` prop signature with `planningStrategy?: PlanningStrategy; developmentStrategy?: DevelopmentStrategy;`.
   - State: `editPlanningStrategy` / `editDevelopmentStrategy`, initialized in `openEditForm(repo)` from `repo.planningStrategy ?? DEFAULT_REPO_PLANNING_STRATEGY` and `repo.developmentStrategy ?? DEFAULT_REPO_DEVELOPMENT_STRATEGY`.
   - Render `Planning Strategy` and `Development Strategy` dropdowns (`disabled={!editingRepo.initialized && !editInitIfMissing}`) directly beneath `Thinking Level`.
   - Move the disabled-config `.sf-field-hint` (`!editingRepo.initialized && !editInitIfMissing`) from underneath `Thinking Level` to underneath the final `Development Strategy` dropdown, updating its copy to: `Enable .backlog/ initialization above to persist Repo-wide Model, Thinking Level, Planning Strategy, and Development Strategy settings.`
   - Pass both when `canPersistConfig` into `onEditRepo(...)`.
3. **`WorkspaceModal`:**
   - Extend `onSubmit` prop signature with `planningStrategy: PlanningStrategy; developmentStrategy: DevelopmentStrategy;`.
   - State initialized to `DEFAULT_REPO_PLANNING_STRATEGY` / `DEFAULT_REPO_DEVELOPMENT_STRATEGY`.
   - Render `Planning Strategy` (`REPO_PLANNING_STRATEGY_OPTIONS`) and `Development Strategy` (`REPO_DEVELOPMENT_STRATEGY_OPTIONS`).
   - Pass both in `onSubmit(...)`.
4. **`SettingsModal`:**
   - Extend `onSave` prop signature with `planningStrategy: PlanningStrategy; developmentStrategy: DevelopmentStrategy;`.
   - State initialized from `config.planningStrategy ?? DEFAULT_REPO_PLANNING_STRATEGY` and `config.developmentStrategy ?? DEFAULT_REPO_DEVELOPMENT_STRATEGY`.
   - Render `Planning Strategy` (`REPO_PLANNING_STRATEGY_OPTIONS`) and `Development Strategy` (`REPO_DEVELOPMENT_STRATEGY_OPTIONS`).
   - Pass both in `onSave(...)`.
5. **`CreateStoryModal`:**
   - Extend `onCreate` prop signature with `planningStrategy: StoryPlanningStrategy; developmentStrategy: StoryDevelopmentStrategy;`.
   - State initialized to `'repo_default'` for both.
   - Render `Planning Strategy` (`STORY_PLANNING_STRATEGY_OPTIONS`) and `Development Strategy` (`STORY_DEVELOPMENT_STRATEGY_OPTIONS`) directly below `Thinking Level`.
   - When `'repo_default'` is selected and `repoConfig` exists, render `.sf-field-hint`:
     - `Repo default: {formatPlanningStrategyLabel(repoConfig.planningStrategy)}`
     - `Repo default: {formatDevelopmentStrategyLabel(repoConfig.developmentStrategy)}`
   - Pass both in `onCreate(...)`.

---

### 3.7 `ui/src/components/StoryDrawer.tsx` & `ui/src/styles.css` (Modify)
1. **State & form controls (`StoryDrawer.tsx`):**
   - Import `STORY_PLANNING_STRATEGY_OPTIONS`, `STORY_DEVELOPMENT_STRATEGY_OPTIONS`, `formatPlanningStrategyLabel`, `formatDevelopmentStrategyLabel`, and `resolveStoryPipelineStrategies` from `../../../src/strategies`, plus `StoryPlanningStrategy` & `StoryDevelopmentStrategy` from `../../../src/types`.
   - Add state `planningStrategy` (init `story.planningStrategy ?? 'repo_default'`) and `developmentStrategy` (init `story.developmentStrategy ?? 'repo_default'`), synced inside `useEffect([story])`.
   - Render full-width `.sf-field` dropdowns for `Planning Strategy` and `Development Strategy` directly below `Thinking Level`, each with a `.sf-field-hint` showing the Repo default when `'repo_default'` is selected and `board.config` exists.
   - Include `planningStrategy` and `developmentStrategy` in `buildSavePatch()`.
2. **Pipeline Stepper graceful handling of skipped stages (`StoryDrawer.tsx` + `ui/src/styles.css`):**
   - Compute `resolvedStrategies = resolveStoryPipelineStrategies({ planningStrategy, developmentStrategy }, board.config)`.
   - Determine skipped steps:
     - `'planning'` skipped when `!resolvedStrategies.runPlanner`
     - `'verifying_plan'` skipped when `!resolvedStrategies.runPlanVerifier`
     - `'verifying_code'` skipped when `!resolvedStrategies.runCodeVerifier`
   - Update `getStepState(current, stepKey, isSkipped)` to return `'skipped'` when `isSkipped && current !== stepKey` (preventing skipped stages from falsely showing `✓` done or red `failed`).
   - Render skipped step pills with class `sf-step skipped` and tooltip `title="Skipped by selected strategy"`.
   - In `ui/src/styles.css`: add `.sf-step.skipped { opacity: 0.45; text-decoration: line-through; }`.

---

### 3.8 `ui/src/App.tsx` (Modify)
1. Import `resolveStoryPipelineStrategies`, `formatPlanningStrategyLabel`, `formatDevelopmentStrategyLabel`, `formatPlanningStrategyShortLabel`, `formatDevelopmentStrategyShortLabel` from `../../src/strategies`.
2. Add concise badge helpers `storyPlanningBadge(story, config)` and `storyDevelopmentBadge(story, config)` with descriptive tooltips (`title`) showing inherited vs overridden strategy.
3. **Queue view:** Display concise `📋` (Planning Strategy) and `🛠` (Development Strategy) pills alongside Model, Thinking, and Git pills on every queued story item.
4. **Board cards:** Display concise `📋` / `🛠` pills whenever a story overrides `'repo_default'` OR resolves to a non-recommended strategy (surfacing custom strategies clearly while keeping default cards clean).
5. **`handleAttachStoryContext`:** Include Planning Strategy and Development Strategy (with `(effective: ...)` when inherited) in the attached story summary.
6. Verify all modal callback props (`ManageReposModal`, `WorkspaceModal`, `SettingsModal`, `CreateStoryModal`) cleanly pass the new fields through `callTool(...)`.

---

### 3.9 Plugin Skills, Rules & Agent Docs (Modify)
1. **`plugin/skills/sprintforge-execute/SKILL.md`:**
   - Add a **Planning Strategy & Development Strategy Selection (Mandatory)** section right after the Gemini Model & Thinking Level section, documenting `repo_default` resolution against `config.planningStrategy` / `config.developmentStrategy` (or `effectivePipelineStrategies` from `get_next_queued_story`) and exact behavior tables for all 4 Planning Strategies and all 3 Development Strategies.
   - Update **Stage 1** to note `prepare_story_git` transitions `pipelineStage` to `"developing"` when `effectivePlanningStrategy === "no_planning"`.
   - Update **Stage 2** with exact branching for `no_planning` (skip Stage 2 completely), `plan_only` (Planner + `save_story_plan` defaulting `pipelineStage: "developing"`, skip Plan Verifier), `plan_verify_once` (Planner + Plan Verifier once; on `ISSUES_FOUND`, record failed run, set `status: "blocked"`, `pipelineStage: "failed"`, clear `blockerReason`, call `open_board`, and cancel/stop without looping), and `plan_verify_iterative` (iterative loop up to `maxReviewIterations`).
   - Update **Stage 3** & **Stage 4** with exact branching for:
     - `no_planning` input to Developer Agent (implement directly from Story description, ACs, artifacts, and repo docs — no plan file).
     - `plan_only` input to Developer Agent (implement from the saved execution plan produced by the Planner Agent without Plan Verification).
     - `develop_build_only`: skip Code Verifier completely (`nextPipelineStage: "building"` on `implement` run), run Build Agent and loop build failures back to Developer up to `maxReviewIterations` without calling Code Verifier.
     - `develop_build_verify_once`: run Code Verifier once (on `ISSUES_FOUND`, record failed run, set `status: "blocked"`, `pipelineStage: "failed"`, clear `blockerReason`, call `open_board`, and cancel/stop without looping) → run Build Agent once (on `ISSUES_FOUND`, record failed run, set `status: "blocked"`, `pipelineStage: "failed"`, clear `blockerReason`, call `open_board`, and cancel/stop without looping).
     - `develop_build_verify_iterative`: iterative Code Review loop + Build Gate loop (re-verifying code if changed materially) up to `maxReviewIterations`.
2. **`plugin/rules/AGENTS.md`:**
   - Update the queued story execution rule to mandate honoring resolved `planningStrategy` and `developmentStrategy` alongside `model` and `thinkingLevel`, summarizing all 4 Planning Strategies and all 3 Development Strategies cleanly.
3. **`plugin/agents/story-developer.md`:**
   - Update Workflow items 2 and 3 (and frontmatter description if needed) to explicitly cover all 3 execution-plan states:
     - Verified/approved execution plan (`plan_verify_iterative` / `plan_verify_once`): follow the verified Execution Plan.
     - Unverified execution plan (`plan_only`): follow the Planner Agent's saved Execution Plan while independently respecting all repository docs and story acceptance criteria.
     - No execution plan (`no_planning`): implement directly from the User Story title, description, acceptance criteria, attached artifacts, and repository documentation without expecting a `.backlog/plans/<id>-plan.md` file.
4. **`plugin/agents/story-verifier.md`:**
   - Update Mode 2 (Code Review) to explicitly cover all 3 execution-plan states when reviewing the feature-branch diff: verified/approved execution plan (`plan_verify_iterative` / `plan_verify_once`), unverified execution plan (`plan_only`), or no execution plan (`no_planning`, where verification audits directly against the User Story, acceptance criteria, attached artifacts, and repository documentation).
5. **`plugin/agents/story-releaser.md`:**
   - Update lines 13–15 to replace the hardcoded precondition (*"You run ONLY after the Execution Plan has been verified, the Developer Agent's changes have passed Code Verification, and the Build Agent has confirmed a clean build and test pass."*) with a strategy-aware precondition: run ONLY after all required stages for the story's effective Planning Strategy and Development Strategy have passed (explicitly noting that Execution Plan, Plan Verification, and/or Code Verification may be skipped depending on strategy, while the Build Agent must always confirm a clean build and test pass prior to release).

---

## 4. Test & Verification Plan

### 4.1 Automated Tests in `tests/sprintforge.test.mjs` (Modify)
Add a comprehensive E2E test block `'SprintForge Planning & Development Strategy settings (AC-1, AC-2, defaults, schema validation, stage transitions, backwards compatibility)'` covering:
1. **UI bundle label & prompt assertions:** Verify `dist/ui/index.html` contains every exact label (`Planning Strategy`, `Development Strategy`, `<Use Repo default>`, `[Recommended] Plan and Verify iteratively`, `Plan and Verify (cancel if verification fails)`, `Plan only`, `No planning`, `[Recommended] Develop, Build and Verify iteratively`, `Develop, Build and Verify (cancel if verification fails)`, `Develop and Build only`) and dynamic strategy prompt directives (`cancel/stop processing`, `Skip Planning`, `Skip Plan Verification`, `Skip Code Verification`).
2. **Plugin docs assertions:** Verify `plugin/skills/sprintforge-execute/SKILL.md` and `plugin/rules/AGENTS.md` document all 4 planning strategy values and all 3 development strategy values, and `plugin/agents/story-releaser.md`, `plugin/agents/story-developer.md`, and `plugin/agents/story-verifier.md` reflect strategy-aware planning/verification rules.
3. **Repo defaults on initialization:** `init_or_select_workspace` without strategy args persists `planningStrategy: 'plan_verify_iterative'` and `developmentStrategy: 'develop_build_verify_iterative'` in `board.config`, `board.workspaces[0]`, and `.backlog/config.json` on disk.
4. **Story defaults on creation:** `create_story` without strategy args persists `planningStrategy: 'repo_default'` and `developmentStrategy: 'repo_default'`.
5. **Strict Zod schema validation:**
   - `init_or_select_workspace`, `update_project_config`, and `app_update_workspace` reject `'repo_default'` and invalid values for both strategy fields.
   - `create_story` and `update_story` reject invalid values while accepting `'repo_default'` and all valid concrete strategies.
6. **AC-1 & AC-2 effective resolution via `get_next_queued_story`:**
   - Verify `effectivePipelineStrategies` (including all 6 derived boolean flags) and `summarizeStory` text output across:
     - Both inherited from Repo defaults (`plan_verify_iterative` / `develop_build_verify_iterative`)
     - Both inherited after Repo config updated to `plan_verify_once` / `develop_build_verify_once`
     - Story overriding `planningStrategy: 'plan_only'` while inheriting `developmentStrategy: 'repo_default'`
     - Story overriding `planningStrategy: 'no_planning'` and `developmentStrategy: 'develop_build_only'`
7. **Backend stage transitions honoring Planning Strategy:**
   - `prepare_story_git` on a `no_planning` story sets `story.pipelineStage === 'developing'`.
   - `prepare_story_git` on a `plan_only` story sets `story.pipelineStage === 'planning'`, and `save_story_plan` (without explicit `pipelineStage`) sets `story.pipelineStage === 'developing'`.
   - `save_story_plan` on a `plan_verify_once` / `plan_verify_iterative` story defaults `pipelineStage` to `'verifying_plan'`.
8. **Repo Edit persistence via `app_update_workspace`:** Updating `planningStrategy` and `developmentStrategy` updates `board.config`, `board.workspaces[0]`, and `.backlog/config.json` on disk.
9. **Backwards compatibility:** Legacy `.backlog/config.json` missing strategy keys loads as `'plan_verify_iterative'` / `'develop_build_verify_iterative'`; legacy `.backlog/stories/STORY-099.md` missing strategy keys loads as `'repo_default'` / `'repo_default'`.

### 4.2 Build & Verification Commands
Run in sequence inside `C:\Users\jimsa\source\repos\Antigravity\sprintforge`:
1. `npx tsc --noEmit` — verify zero TypeScript errors across both `src/` and `ui/`.
2. `npm run build` — rebuild `dist/ui/index.html` and `dist/server/sprintforge-server.mjs`.
3. `npm test` — run full Node test suite (`node --test tests/*.test.mjs`) and verify all tests pass.

---

## 5. Out-of-Scope Boundaries

The Developer Agent must **NOT**:
- Modify `src/models.ts` (keep model/thinking logic untouched; new strategy logic lives cleanly in `src/strategies.ts`).
- Modify `src/git.ts`, `src/index.ts`, `scripts/build-server.mjs`, `scripts/deploy-plugin.mjs`, `package.json`, `tsconfig.json`, or `vite.config.ts`.
- Add `<Use Conversation default>` to Planning Strategy or Development Strategy dropdowns (only Model & Thinking Level have conversation defaults).
- Add `<Use Repo default>` to any Repo UI dropdown (`ManageReposModal`, `WorkspaceModal`, `SettingsModal`) or allow `'repo_default'` in Repo MCP tools.
- Add Sprint-level Planning/Development strategy overrides (not requested by STORY-002).
- Change `plugin/plugin.json` version or run deployment/git release commands (handled by the Release Agent).
- Edit unrelated `.backlog/` story/epic/sprint/run files.
