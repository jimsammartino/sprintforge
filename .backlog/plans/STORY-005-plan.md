# Execution Plan (Revised — Iteration 2) — STORY-005: Ambiguity Strategy Option & Read-Only "Decisions Made" List

## Revision Summary (Addressing Plan Verifier Iteration 1 Issues)

1. **Issue 1 — Duplicate Decision Logging Loop Under `ask_user` Mode:**
   - Updated `BacklogStore.addStoryDecisions` (§3.3 item 5) to deduplicate idempotently against existing `story.decisionsMade` and within the same input batch using normalized `trim().toLowerCase()` matching on `(question, decision)`, avoiding duplicate `DEC-N` records and avoiding redundant disk writes when all inputs are already logged.
   - Updated `BacklogStore.addStoryDecision` (§3.3 item 5) to return `{ decision: StoryDecision; deduplicated: boolean; story: Story }` (returning the existing matching `StoryDecision` when deduplicated so `decision` is never `undefined`) and updated `add_story_decision` (§3.4 item 6) to return `deduplicated` in `structuredContent` and reflect it in its text response.
   - Updated `ui/src/prompts.ts` (§3.9) and `plugin/skills/sprintforge-execute/SKILL.md` (§3.10 item 1) to instruct the orchestrator to skip re-logging decisions from an agent's final `DECISIONS_MADE` section that were already logged during the `ask_question` suspend-resume step or earlier stages.
   - Added idempotent deduplication test coverage in §5.1 (`tests/sprintforge.test.mjs`) across both `add_story_decision` and `record_execution_run` (`decisions`).
2. **Issue 2 — `ask_user` Pause Protocol vs `story-verifier.md`'s Mandatory `VERDICT:` Block & Single-Pass Failure Cancellation:**
   - Updated §3.10 item 3 (`plugin/agents/story-verifier.md`) so that when pausing with `AMBIGUITIES_NEEDING_USER_INPUT`, the Verifier Agent MUST **omit** the `VERDICT:` block until after the orchestrator relays the end user's final decision via `send_message` and verification resumes to completion; also clarified that `story-planner.md` must not finalize the Execution Plan and `story-developer.md` must not implement the ambiguous area while paused awaiting `send_message`.
   - Updated §3.9 (`ui/src/prompts.ts`) and §3.10 item 1 (`plugin/skills/sprintforge-execute/SKILL.md`) to state explicitly that pausing on `AMBIGUITIES_NEEDING_USER_INPUT` suspends the current stage without counting against `maxReviewIterations` and without triggering `plan_verify_once` or `develop_build_verify_once` cancellation.
3. **Issue 3 — Pre-Validation Atomicity in `BacklogStore.recordRun`, Safe Null-Coalescing in `parseDecisionsMade`, and MCP Tool Description Sync:**
   - Updated §3.3 item 6 to validate all `input.decisions` entries up front in `BacklogStore.recordRun` (via a shared `validateDecisionInputs` helper) **before** incrementing `cfg.nextIds.run` or writing any config/run files.
   - Updated §3.3 item 2 to enforce null-safe `String(obj.question ?? '').trim()`, `String(obj.decision ?? '').trim()`, and null-safe trimming for optional `actor`, `stage`, `rationale`, and `decidedAt` in `parseDecisionsMade`.
   - Updated §3.4 item 5 to explicitly sync the MCP tool `description` strings of `update_project_config`, `app_update_workspace`, `update_story`, and `record_execution_run`.

---

## 1. Goal & Acceptance Criteria Mapping

Implement an **Ambiguity Strategy** configuration option on both **Repo** and **User Story** records and UIs, propagate the resolved strategy down to pipeline subagents during story execution (suspending execution to show a UI options prompt via `ask_question` when `"Ask me if you have any questions"` is active), and persist all jointly made or unilateral ambiguity decisions in an append-only, end-user **read-only "Decisions Made"** list at the bottom of the User Story UI.

| Criterion | How It Is Satisfied | Verification |
| --- | --- | --- |
| **AC-1** | Add an **Ambiguity Strategy** `<select>` dropdown to all Repo UIs (`ManageReposModal` Add & Edit, `WorkspaceModal`, `SettingsModal`) and all User Story UIs (`CreateStoryModal`, `StoryDrawer`), backed by `ambiguityStrategy` on `ProjectConfig`, `WorkspaceEntry`, and `Story`. | TypeScript check (`npx tsc --noEmit`), UI bundle assertions in `tests/sprintforge.test.mjs`, and MCP E2E persistence tests for `init_or_select_workspace`, `update_project_config`, `app_update_workspace`, `create_story`, and `update_story`. |
| **AC-2** | Populate Repo dropdowns strictly with `REPO_AMBIGUITY_STRATEGY_OPTIONS`: `[Suggested] Ask me if you have any questions` (`ask_user`, default for new Repos) and `Use your best judgment` (`best_judgment`). Populate User Story dropdowns with `STORY_AMBIGUITY_STRATEGY_OPTIONS`: `<Use Repo default>` (`repo_default`, default for new Stories) followed by the two concrete options. Enforce via strict Zod schemas rejecting `repo_default` on Repo tools while accepting it on Story tools. | Zod rejection tests on Repo tools (`init_or_select_workspace`, `update_project_config`, `app_update_workspace`) for `repo_default` & invalid values; Story tool validation tests; UI bundle option-string assertions. |
| **AC-3** | Extend `resolveStoryPipelineStrategies` / `ResolvedStoryPipelineStrategies` with `storyAmbiguityStrategy`, `repoAmbiguityStrategy`, `effectiveAmbiguityStrategy`, and `askUserOnAmbiguity`. Surface resolved strategy in `get_next_queued_story`, `summarizeStory`, `summarizeBoard`, `ui/src/prompts.ts` (`formatStrategyDirective`, `buildExecuteStoryPrompt`, `buildRunQueuePrompt`), `plugin/skills/sprintforge-execute/SKILL.md`, `plugin/rules/AGENTS.md`, and subagent definitions (`story-planner.md`, `story-developer.md`, `story-verifier.md`). | MCP E2E tests checking `get_next_queued_story` inheritance & overrides (`repo_default` inheriting `ask_user` / `best_judgment`, plus explicit story overrides) and prompt/plugin doc assertions verifying distinct directions for `ask_user` vs `best_judgment`. |
| **AC-4** | When `effectiveAmbiguityStrategy === 'ask_user'`, instruct subagents (`story-planner`, `story-developer`, `story-verifier`) to pause on genuine ambiguities (without finalizing the plan, implementing the ambiguous area, or emitting a `VERDICT:` block) and return a structured `AMBIGUITIES_NEEDING_USER_INPUT` block with the question and 2+ clickable options (best option first prefixed with `(Recommended)`). Instruct the orchestrator (`ui/src/prompts.ts`, `plugin/skills/sprintforge-execute/SKILL.md`, `plugin/rules/AGENTS.md`) to **suspend** story processing (without counting against `maxReviewIterations` or triggering `plan_verify_once` / `develop_build_verify_once` cancellation), call the **`ask_question`** UI options prompt tool, wait until the end user responds, treat the end user's response as the final decision, log it via `add_story_decision` (`source: "joint"`), refresh via `open_board`, and send the decision back to the paused agent via `send_message` to resume. | UI bundle prompt assertions and plugin skill/rule/agent assertions verifying `AMBIGUITIES_NEEDING_USER_INPUT`, `ask_question`, suspension until user response, non-cancellation under `plan_verify_once` / `develop_build_verify_once`, omitting `VERDICT:` while paused, using the user response as the final decision, and resuming via `send_message`. |
| **AC-5** | Add `decisionsMade: StoryDecision[]` (default `[]`) to `Story`, persisted in `.backlog/stories/STORY-xxx.md` YAML frontmatter (omitted when empty). Provide idempotent, append-only MCP logging via a new `add_story_decision` tool AND optional `decisions` array on `record_execution_run` (generating sequential `DEC-1`, `DEC-2`, ... IDs and `decidedAt` timestamps). Render a **read-only "Decisions Made" section** at the very bottom of `StoryDrawer` (defaulting to empty state, zero edit/add/remove controls), and preserve `decisionsMade` across all `update_story` calls. Instruct agents to report all joint/unilateral decisions (`DECISIONS_MADE`) and the orchestrator to append every newly reported decision (skipping any already logged during the `ask_question` loop or earlier stages). | MCP E2E tests verifying `add_story_decision`, `record_execution_run` `decisions`, sequential `DEC-N` IDs, idempotent deduplication, pre-validation atomicity on invalid `record_execution_run` `decisions`, YAML frontmatter persistence/omission when empty, preservation across `update_story` & `save_story_plan`, legacy story compatibility (`decisionsMade: []`), and UI bundle read-only section assertions. |

---

## 2. Documentation & Architecture Compliance Checklist

- **TypeScript Strictness (`tsconfig.json`):** `strict: true`, `target: ES2022`, `moduleResolution: Bundler`, `jsx: react-jsx`. Zero `any` leaks or type errors under `npx tsc --noEmit`.
- **Import Extension Convention:**
  - Inside `src/*.ts`: use explicit `.js` extensions on relative imports (e.g. `from './strategies.js'`, `from './types.js'`), matching `src/store.ts` and `src/server.ts`.
  - Inside `ui/src/**`: use extensionless relative imports (e.g. `from '../../../src/strategies'`, `from '../../src/types'`), matching `ui/src/App.tsx`, `ui/src/prompts.ts`, `ui/src/components/Modals.tsx`, and `ui/src/components/StoryDrawer.tsx`.
- **Git-Native `.backlog/` Storage & YAML Hygiene:**
  - `.backlog/config.json` stores Repo-level `ambiguityStrategy` (defaults to `'ask_user'` on new repos and legacy configs missing the field).
  - `.backlog/stories/STORY-xxx.md` stores `ambiguityStrategy` (defaults to `'repo_default'` on new and legacy stories) and `decisionsMade` (omitted from YAML frontmatter when `decisionsMade.length === 0`, matching `artifacts` and `dependsOn`).
  - Strip `undefined` optional keys (`actor`, `stage`, `rationale`) inside each `StoryDecision` object before `yaml.dump` so `js-yaml` never encounters nested `undefined` values.
- **Strict Repo vs Story Schema Boundary:**
  - Repo tools (`init_or_select_workspace`, `update_project_config`, `app_update_workspace`) MUST use `z.enum(AMBIGUITY_STRATEGIES)` so `'repo_default'` is strictly rejected.
  - Story tools (`create_story`, `update_story`) MUST use `z.enum(['repo_default', ...AMBIGUITY_STRATEGIES])`.
- **Read-Only / Append-Only & Idempotent Integrity for `decisionsMade`:**
  - `update_story` does NOT accept a `decisionsMade` replacement parameter; `BacklogStore.updateStory` preserves `existing.decisionsMade` unchanged.
  - `StoryDrawer` renders `Decisions Made` with zero edit/add/remove controls and never includes `decisionsMade` in `buildSavePatch()`.
  - Only `add_story_decision` and `record_execution_run` (`decisions`) append entries to `story.decisionsMade`, with idempotent deduplication on normalized `(question, decision)` and pre-validation before any file mutations in `recordRun`.
- **Existing Test Suite Compatibility:**
  - `tests/sprintforge.test.mjs` has 4 existing `assert.deepEqual(peek*.structuredContent.effectivePipelineStrategies, { ... })` checks inside the `SprintForge Planning & Development Strategy settings` test. Because `ResolvedStoryPipelineStrategies` gains 4 fields (`storyAmbiguityStrategy`, `repoAmbiguityStrategy`, `effectiveAmbiguityStrategy`, `askUserOnAmbiguity`), those 4 existing `deepEqual` expectations MUST be updated to include those 4 fields so `npm test` remains 100% green.
- **Build & Bundle Parity:**
  - `npm run build` compiles `dist/ui/index.html` (Vite single-file) and `dist/server/sprintforge-server.mjs` (esbuild ESM), which `tests/sprintforge.test.mjs` executes directly.

---

## 3. Concrete File-by-File Plan

### 3.1 `src/types.ts`
1. Add Ambiguity Strategy types right after `StoryDevelopmentStrategy`:
   ```ts
   export type AmbiguityStrategy = 'ask_user' | 'best_judgment';
   export type StoryAmbiguityStrategy = 'repo_default' | AmbiguityStrategy;
   ```
2. Extend `ResolvedStoryPipelineStrategies`:
   ```ts
   export interface ResolvedStoryPipelineStrategies {
     storyPlanningStrategy: StoryPlanningStrategy;
     storyDevelopmentStrategy: StoryDevelopmentStrategy;
     storyAmbiguityStrategy: StoryAmbiguityStrategy;
     repoPlanningStrategy: PlanningStrategy;
     repoDevelopmentStrategy: DevelopmentStrategy;
     repoAmbiguityStrategy: AmbiguityStrategy;
     effectivePlanningStrategy: PlanningStrategy;
     effectiveDevelopmentStrategy: DevelopmentStrategy;
     effectiveAmbiguityStrategy: AmbiguityStrategy;
     runPlanner: boolean;
     runPlanVerifier: boolean;
     iteratePlanVerification: boolean;
     runCodeVerifier: boolean;
     iterateCodeVerification: boolean;
     iterateBuildFixes: boolean;
     askUserOnAmbiguity: boolean;
   }
   ```
3. Add Decision types (near `AcceptanceCriterion`):
   ```ts
   export type StoryDecisionSource = 'joint' | 'unilateral';

   export interface StoryDecision {
     id: string;
     question: string;
     decision: string;
     source: StoryDecisionSource;
     actor?: string;
     stage?: string;
     rationale?: string;
     decidedAt: string;
   }

   export interface StoryDecisionInput {
     question: string;
     decision: string;
     source: StoryDecisionSource;
     actor?: string;
     stage?: string;
     rationale?: string;
     decidedAt?: string;
   }
   ```
4. Update `Story`:
   - Add `ambiguityStrategy: StoryAmbiguityStrategy;` (after `developmentStrategy`).
   - Add `decisionsMade: StoryDecision[];` (after `artifacts`).
5. Update `ProjectConfig`:
   - Add `ambiguityStrategy: AmbiguityStrategy;` (after `developmentStrategy`).
6. Update `WorkspaceEntry`:
   - Add `ambiguityStrategy?: AmbiguityStrategy;` (after `developmentStrategy`).

### 3.2 `src/strategies.ts`
1. Import `AmbiguityStrategy`, `StoryAmbiguityStrategy` from `./types.js`.
2. Export constants:
   ```ts
   export const AMBIGUITY_STRATEGIES = ['ask_user', 'best_judgment'] as const;

   export const DEFAULT_REPO_AMBIGUITY_STRATEGY: AmbiguityStrategy = 'ask_user';
   export const DEFAULT_STORY_AMBIGUITY_STRATEGY: StoryAmbiguityStrategy = 'repo_default';

   export const REPO_AMBIGUITY_STRATEGY_OPTIONS: ReadonlyArray<{ value: AmbiguityStrategy; label: string }> = [
     { value: 'ask_user', label: '[Suggested] Ask me if you have any questions' },
     { value: 'best_judgment', label: 'Use your best judgment' },
   ];

   export const STORY_AMBIGUITY_STRATEGY_OPTIONS: ReadonlyArray<{ value: StoryAmbiguityStrategy; label: string }> = [
     { value: 'repo_default', label: USE_REPO_DEFAULT_LABEL },
     ...REPO_AMBIGUITY_STRATEGY_OPTIONS,
   ];
   ```
3. Export type guards & formatters:
   - `isAmbiguityStrategy(v: unknown): v is AmbiguityStrategy`
   - `isStoryAmbiguityStrategy(v: unknown): v is StoryAmbiguityStrategy`
   - `formatAmbiguityStrategyLabel(strategy: AmbiguityStrategy | StoryAmbiguityStrategy): string`:
     - `'repo_default'` → `'<Use Repo default>'`
     - `'ask_user'` → `'[Suggested] Ask me if you have any questions'`
     - `'best_judgment'` → `'Use your best judgment'`
   - `formatAmbiguityStrategyShortLabel(strategy: AmbiguityStrategy): string`:
     - `'ask_user'` → `'Ask User'`
     - `'best_judgment'` → `'Best Judgment'`
4. Update `resolveStoryPipelineStrategies`:
   - Widen parameter types to accept `'ambiguityStrategy'` on `story` and `config`.
   - Resolve:
     - `repoAmbiguityStrategy = config && isAmbiguityStrategy(config.ambiguityStrategy) ? config.ambiguityStrategy : DEFAULT_REPO_AMBIGUITY_STRATEGY`
     - `storyAmbiguityStrategy = isStoryAmbiguityStrategy(story.ambiguityStrategy) ? story.ambiguityStrategy : DEFAULT_STORY_AMBIGUITY_STRATEGY`
     - `effectiveAmbiguityStrategy = storyAmbiguityStrategy === 'repo_default' ? repoAmbiguityStrategy : storyAmbiguityStrategy`
     - `askUserOnAmbiguity = effectiveAmbiguityStrategy === 'ask_user'`
   - Return all 4 new properties alongside the existing ones.

### 3.3 `src/store.ts`
1. Import `DEFAULT_REPO_AMBIGUITY_STRATEGY`, `DEFAULT_STORY_AMBIGUITY_STRATEGY`, `isAmbiguityStrategy`, `isStoryAmbiguityStrategy` from `./strategies.js` and `AmbiguityStrategy`, `StoryAmbiguityStrategy`, `StoryDecision`, `StoryDecisionInput`, `StoryDecisionSource` from `./types.js`.
2. Add decision helpers (alongside `parseArtifacts`):
   - `normalizeDecisionKey(question: string, decision: string): string`:
     ```ts
     function normalizeDecisionKey(question: string, decision: string): string {
       return `${question.trim().toLowerCase()}\u0000${decision.trim().toLowerCase()}`;
     }
     ```
   - `validateDecisionInputs(inputs: StoryDecisionInput[]): void`:
     - Validates every entry up front: `const q = String(item.question ?? '').trim();` and `const d = String(item.decision ?? '').trim();`; throws descriptive error (`Decision question must not be empty.` / `Decision text must not be empty.`) if either is blank.
   - `sanitizeDecisionForYaml(d: StoryDecision): StoryDecision`:
     - Constructs a clean object containing `id`, `question`, `decision`, `source`, `decidedAt`, plus optional `actor`, `stage`, `rationale` ONLY when present and non-empty (no `undefined` values).
   - `parseDecisionsMade(raw: unknown, fallbackTimestamp: string): StoryDecision[]`:
     - Filters non-objects; uses null-safe coercion & trimming:
       - `const question = String(obj.question ?? '').trim();`
       - `const decision = String(obj.decision ?? '').trim();`
       - `const actor = obj.actor !== undefined && obj.actor !== null ? String(obj.actor).trim() : '';`
       - `const stage = obj.stage !== undefined && obj.stage !== null ? String(obj.stage).trim() : '';`
       - `const rationale = obj.rationale !== undefined && obj.rationale !== null ? String(obj.rationale).trim() : '';`
       - `const rawDecidedAt = obj.decidedAt !== undefined && obj.decidedAt !== null ? String(obj.decidedAt).trim() : '';`
       - `const decidedAt = rawDecidedAt || fallbackTimestamp;`
       - `const source: StoryDecisionSource = obj.source === 'joint' ? 'joint' : 'unilateral';`
       - `const rawId = obj.id !== undefined && obj.id !== null ? String(obj.id).trim() : '';`
       - `const id = rawId || \`DEC-\${idx + 1}\`;`
     - Skips any entry where `!question || !decision` and returns clean objects (omitting empty optional keys).
3. Persist `ambiguityStrategy` across all Repo config methods:
   - `updateWorkspaceEntry`: accept `ambiguityStrategy?: AmbiguityStrategy`, include in `hasConfigUpdates`, assign `cfg.ambiguityStrategy`, pass to `ensureBacklogInitialized`.
   - `listEnrichedWorkspaces`: default `ambiguityStrategy: AmbiguityStrategy = DEFAULT_REPO_AMBIGUITY_STRATEGY`, load `cfg.ambiguityStrategy` when initialized, include in returned `WorkspaceEntry`.
   - `ensureBacklogInitialized` & `initWorkspace`: accept `ambiguityStrategy?: AmbiguityStrategy`; update if initialized and provided; default new Repos to `opts?.ambiguityStrategy ?? DEFAULT_REPO_AMBIGUITY_STRATEGY` (`'ask_user'`).
   - `readConfig`: `ambiguityStrategy: isAmbiguityStrategy(raw.ambiguityStrategy) ? raw.ambiguityStrategy : DEFAULT_REPO_AMBIGUITY_STRATEGY`.
   - `updateConfig`: add `'ambiguityStrategy'` to `patch` Pick union and apply if `patch.ambiguityStrategy !== undefined`.
4. Persist `ambiguityStrategy` & `decisionsMade` across Story methods:
   - `listStories`:
     - `ambiguityStrategy: isStoryAmbiguityStrategy(data.ambiguityStrategy) ? data.ambiguityStrategy : DEFAULT_STORY_AMBIGUITY_STRATEGY`
     - `decisionsMade: parseDecisionsMade(data.decisionsMade, String(data.updatedAt ?? nowIso()))`
   - `createStory`:
     - Accept `ambiguityStrategy?: StoryAmbiguityStrategy` (default `DEFAULT_STORY_AMBIGUITY_STRATEGY`).
     - Initialize `decisionsMade: []`.
   - `updateStory`:
     - Accept `ambiguityStrategy?: StoryAmbiguityStrategy` and apply `ambiguityStrategy: patch.ambiguityStrategy ?? existing.ambiguityStrategy`.
     - **Do NOT accept or overwrite `decisionsMade`**; `existing.decisionsMade` is preserved via `...existing`.
5. Add idempotent append-only decision methods on `BacklogStore`:
   - `addStoryDecisions(workspacePath: string, storyId: string, inputs: StoryDecisionInput[]): { added: StoryDecision[]; deduplicated: StoryDecision[]; story: Story }`:
     - Calls `validateDecisionInputs(inputs)` first (throws before touching any files).
     - Fetches `story = this.getStory(workspacePath, storyId)`.
     - If `inputs.length === 0`, returns `{ added: [], deduplicated: [], story }`.
     - Builds `existingByKey = new Map<string, StoryDecision>()` from `story.decisionsMade` keyed by `normalizeDecisionKey(d.question, d.decision)`.
     - Computes `let nextNum = story.decisionsMade.reduce((acc, d) => { const m = d.id.match(/^DEC-(\d+)$/); return m ? Math.max(acc, Number.parseInt(m[1], 10)) : acc; }, 0) + 1;`.
     - Loops through `inputs`:
       - Trims `question`, `decision`, optional `actor`, `stage`, `rationale`, and `decidedAt`.
       - Computes `key = normalizeDecisionKey(question, decision)`.
       - If `existingByKey.has(key)`: pushes `existingByKey.get(key)!` to `deduplicated` and continues without creating a new `DEC-N`.
       - Otherwise creates clean `StoryDecision` with `id: \`DEC-\${nextNum++}\``, `source: item.source === 'joint' ? 'joint' : 'unilateral'`, `decidedAt: rawDecidedAt || nowIso()`, optional non-empty `actor`/`stage`/`rationale`; stores in `existingByKey` (so within-batch duplicates are also deduplicated!) and pushes to `added`.
     - If `added.length === 0`, returns `{ added: [], deduplicated, story }` without modifying disk.
     - Otherwise saves `updated = { ...story, decisionsMade: [...story.decisionsMade, ...added], updatedAt: nowIso() }` via `this.saveStory(workspacePath, updated)` and returns `{ added, deduplicated, story: saved }`.
   - `addStoryDecision(workspacePath: string, storyId: string, input: StoryDecisionInput): { decision: StoryDecision; deduplicated: boolean; story: Story }`:
     - Calls `const { added, deduplicated, story } = this.addStoryDecisions(workspacePath, storyId, [input]);`.
     - If `added.length > 0`, returns `{ decision: added[0], deduplicated: false, story }`.
     - Otherwise returns `{ decision: deduplicated[0], deduplicated: true, story }` (guarantees `decision` is always defined!).
   - `saveStory`:
     - Add `ambiguityStrategy: story.ambiguityStrategy` after `developmentStrategy`.
     - Add `decisionsMade: story.decisionsMade.length > 0 ? story.decisionsMade.map(sanitizeDecisionForYaml) : undefined` after `artifacts` (omitted when empty).
6. Extend `recordRun` (with pre-validation atomicity):
   - Accept optional `decisions?: StoryDecisionInput[]`.
   - Immediately after `const story = this.getStory(workspacePath, input.storyId);` — **BEFORE** reading/incrementing `cfg.nextIds.run`, writing `config.json`, or writing `RUN-xxx.json` — call:
     ```ts
     if (input.decisions && input.decisions.length > 0) {
       validateDecisionInputs(input.decisions);
     }
     ```
   - After `this.updateStory(...)`, if `input.decisions && input.decisions.length > 0`, call `const { added, deduplicated, story: storyWithDecisions } = this.addStoryDecisions(workspacePath, story.id, input.decisions);` and return `{ run, story: storyWithDecisions, addedDecisions: added, deduplicatedDecisions: deduplicated }`. Otherwise return `{ run, story: updatedStory, addedDecisions: [], deduplicatedDecisions: [] }`.

### 3.4 `src/server.ts`
1. Import `AMBIGUITY_STRATEGIES`, `formatAmbiguityStrategyLabel` from `./strategies.js`.
2. Add Zod schemas:
   ```ts
   const repoAmbiguityStrategySchema = z.enum(AMBIGUITY_STRATEGIES);
   const storyAmbiguityStrategySchema = z.enum(['repo_default', ...AMBIGUITY_STRATEGIES]);
   const storyDecisionSourceSchema = z.enum(['joint', 'unilateral']);
   const storyDecisionInputSchema = z.object({
     question: z.string().trim().min(1).describe('The ambiguity or clarifying question that arose.'),
     decision: z.string().trim().min(1).describe('The final decision made on the ambiguity.'),
     source: storyDecisionSourceSchema.describe('"joint" when decided with the end user; "unilateral" when decided autonomously by an agent.'),
     actor: z.string().trim().min(1).optional().describe('Optional agent/actor role (e.g. "story-planner", "story-developer", "orchestrator").'),
     stage: z.string().trim().min(1).optional().describe('Optional pipeline stage (e.g. "planning", "developing", "verifying_plan", "verifying_code").'),
     rationale: z.string().trim().min(1).optional().describe('Optional concise rationale or context for the decision.'),
     decidedAt: z.string().trim().min(1).optional().describe('Optional ISO-8601 timestamp (defaults to current UTC time).'),
   });
   ```
3. Update `summarizeBoard`:
   - Append ` | Ambiguity Strategy: ${formatAmbiguityStrategyLabel(board.config.ambiguityStrategy)}` to the strategy summary line.
4. Update `summarizeStory`:
   - Format `ambiguityText`:
     ```ts
     const ambiguityText = `${formatAmbiguityStrategyLabel(story.ambiguityStrategy)}${
       story.ambiguityStrategy === 'repo_default' && resolvedStrategies
         ? ` (effective: ${formatAmbiguityStrategyLabel(resolvedStrategies.effectiveAmbiguityStrategy)})`
         : ''
     }`;
     ```
   - Include `Ambiguity Strategy: ${ambiguityText}` on the strategies line.
   - If `story.decisionsMade.length > 0`, add a `Decisions Made (${story.decisionsMade.length}):` block summarizing each decision (`- (${d.id}) [${d.source}] ${d.question} -> ${d.decision}`).
5. Update existing MCP tools (including tool `description` strings):
   - `init_or_select_workspace`: add `ambiguityStrategy: repoAmbiguityStrategySchema.optional().describe('Repo-wide default Ambiguity Strategy (ask_user, best_judgment; default ask_user).')` and pass to `store.initWorkspace`.
   - `update_project_config`: update `description` to include `ambiguityStrategy`; add `ambiguityStrategy: repoAmbiguityStrategySchema.optional().describe(...)`; pass to `store.updateConfig`; include `ambiguityStrategy=${config.ambiguityStrategy}` in text summary.
   - `app_update_workspace`: update `description` to include `ambiguityStrategy` alongside `planningStrategy` and `developmentStrategy`; add `ambiguityStrategy: repoAmbiguityStrategySchema.optional().describe(...)`; pass to `store.updateWorkspaceEntry`.
   - `create_story`: add `ambiguityStrategy: storyAmbiguityStrategySchema.optional().describe('Ambiguity Strategy when processing this story (repo_default, ask_user, best_judgment; default repo_default).')`.
   - `update_story`: update `description` to include `ambiguityStrategy`; add `ambiguityStrategy: storyAmbiguityStrategySchema.optional().describe(...)` (do NOT add `decisionsMade` so it remains strictly append-only).
   - `record_execution_run`: update `description` to note optional appending of ambiguity `decisions`; add optional `decisions: z.array(storyDecisionInputSchema).optional().describe('Optional ambiguity decisions made during this stage to append (idempotently) to the story Decisions Made list.')`; pass to `store.recordRun`; include `addedDecisions` and `deduplicatedDecisions` in `structuredContent` (and mention logged count in text output when > 0).
6. Register new MCP tool `add_story_decision`:
   - `title`: `'Log ambiguity decision on user story'`
   - `description`: `'Append a jointly made or unilateral ambiguity decision idempotently to a User Story read-only Decisions Made list (persisted in .backlog/stories/STORY-xxx.md).'`
   - `inputSchema`:
     - `workspacePath: z.string().optional()`
     - `storyId: z.string().min(1)`
     - `question: z.string().trim().min(1)`
     - `decision: z.string().trim().min(1)`
     - `source: storyDecisionSourceSchema`
     - `actor: z.string().trim().min(1).optional()`
     - `stage: z.string().trim().min(1).optional()`
     - `rationale: z.string().trim().min(1).optional()`
     - `decidedAt: z.string().trim().min(1).optional()`
   - Handler: calls `const { decision, deduplicated, story } = store.addStoryDecision(ws, args.storyId, { ... })`, returns human-readable text noting whether it was newly logged or already logged (`deduplicated`), plus `structuredContent: { decision, deduplicated, story, board }`.

### 3.5 `ui/src/components/Modals.tsx`
1. Import `DEFAULT_REPO_AMBIGUITY_STRATEGY`, `REPO_AMBIGUITY_STRATEGY_OPTIONS`, `STORY_AMBIGUITY_STRATEGY_OPTIONS`, `formatAmbiguityStrategyLabel` from `../../../src/strategies` and `AmbiguityStrategy`, `StoryAmbiguityStrategy` from `../../../src/types`.
2. **`ManageReposModal`:**
   - Extend `onAddRepo` prop with `ambiguityStrategy: AmbiguityStrategy` and `onEditRepo` prop with `ambiguityStrategy?: AmbiguityStrategy`.
   - Add Repo state: `const [addAmbiguityStrategy, setAddAmbiguityStrategy] = useState<AmbiguityStrategy>(DEFAULT_REPO_AMBIGUITY_STRATEGY);` (defaults to `'ask_user'` = `[Suggested] Ask me if you have any questions`; reset to `DEFAULT_REPO_AMBIGUITY_STRATEGY` in `openAddForm()`).
   - Add Repo JSX (after Development Strategy): `<label className="sf-label">Ambiguity Strategy</label>` + `<select>` mapping `REPO_AMBIGUITY_STRATEGY_OPTIONS`. Pass `ambiguityStrategy: addAmbiguityStrategy` in `onAddRepo`.
   - Edit Repo state: `const [editAmbiguityStrategy, setEditAmbiguityStrategy] = useState<AmbiguityStrategy>(DEFAULT_REPO_AMBIGUITY_STRATEGY);`, initialized from `repo.ambiguityStrategy ?? DEFAULT_REPO_AMBIGUITY_STRATEGY` in `openEditForm(repo)`.
   - Edit Repo JSX (after Development Strategy): `<label className="sf-label">Ambiguity Strategy</label>` + `<select disabled={!editingRepo.initialized && !editInitIfMissing}>` mapping `REPO_AMBIGUITY_STRATEGY_OPTIONS`. Move/update the disabled `.sf-field-hint` onto this final strategy field so it mentions Model, Thinking Level, Planning Strategy, Development Strategy, and Ambiguity Strategy. Pass `ambiguityStrategy: editAmbiguityStrategy` when `canPersistConfig` is true.
3. **`WorkspaceModal`:**
   - Extend `onSubmit` prop with `ambiguityStrategy: AmbiguityStrategy`.
   - State `ambiguityStrategy` defaulting to `DEFAULT_REPO_AMBIGUITY_STRATEGY`.
   - JSX (after Development Strategy): `Ambiguity Strategy` `<select>` mapping `REPO_AMBIGUITY_STRATEGY_OPTIONS`. Pass `ambiguityStrategy` in `onSubmit`.
4. **`SettingsModal`:**
   - Extend `onSave` prop with `ambiguityStrategy: AmbiguityStrategy`.
   - State `ambiguityStrategy` initialized to `config.ambiguityStrategy ?? DEFAULT_REPO_AMBIGUITY_STRATEGY`.
   - JSX (after Development Strategy): `Ambiguity Strategy` `<select>` mapping `REPO_AMBIGUITY_STRATEGY_OPTIONS`. Pass `ambiguityStrategy` in `onSave`.
5. **`CreateStoryModal`:**
   - Extend `onCreate` prop with `ambiguityStrategy: StoryAmbiguityStrategy`.
   - State `ambiguityStrategy` defaulting to `'repo_default'`.
   - JSX (after Development Strategy):
     - `<label className="sf-label">Ambiguity Strategy</label>`
     - `<select>` mapping `STORY_AMBIGUITY_STRATEGY_OPTIONS` (`<Use Repo default>`, `[Suggested] Ask me if you have any questions`, `Use your best judgment`).
     - Hint when `ambiguityStrategy === 'repo_default' && repoConfig`: `Repo default: {formatAmbiguityStrategyLabel(repoConfig.ambiguityStrategy)}`.
   - Pass `ambiguityStrategy` in `onCreate`.

### 3.6 `ui/src/components/StoryDrawer.tsx`
1. Import `STORY_AMBIGUITY_STRATEGY_OPTIONS`, `formatAmbiguityStrategyLabel` from `../../../src/strategies` and `StoryAmbiguityStrategy` from `../../../src/types`.
2. Add state: `const [ambiguityStrategy, setAmbiguityStrategy] = useState<StoryAmbiguityStrategy>(story.ambiguityStrategy ?? 'repo_default');`.
3. Sync in `useEffect([story])`: `setAmbiguityStrategy(story.ambiguityStrategy ?? 'repo_default');`.
4. Update `hasUnsavedChanges` (condition + dependency array): `if (ambiguityStrategy !== (story.ambiguityStrategy ?? 'repo_default')) return true;`.
5. Update `resolvedStrategies` call to pass `{ planningStrategy, developmentStrategy, ambiguityStrategy }`.
6. Update `buildSavePatch()`: include `ambiguityStrategy` (and explicitly do NOT include `decisionsMade`).
7. Render **Ambiguity Strategy** dropdown right after Development Strategy:
   - `<label className="sf-label">Ambiguity Strategy</label>`
   - `<select>` over `STORY_AMBIGUITY_STRATEGY_OPTIONS`
   - When `ambiguityStrategy === 'repo_default' && board.config`, display `.sf-field-hint`: `Repo default: {formatAmbiguityStrategyLabel(board.config.ambiguityStrategy)}`.
8. Render **Read-Only "Decisions Made" List** at the **very bottom of `.sf-drawer-body`** (after Blocker Reason):
   - `const decisions = story.decisionsMade ?? [];`
   - Section markup:
     - Header: `<label className="sf-label" style={{ margin: 0 }}>Decisions Made ({decisions.length})</label>` + `<span className="sf-pill">Read-only</span>`.
     - Empty state when `decisions.length === 0`: dashed `.sf-muted` box with text `No ambiguity decisions logged yet.`
     - Populated state: `.sf-decision-list` rendering each `dec` in `.sf-decision-card`:
       - Head row: `<span className="sf-id">{dec.id}</span>`, source pill (`dec.source === 'joint'` → `Joint (User)` with `.sf-pill.info`; `'unilateral'` → `Unilateral (Agent)` with `.sf-pill.warning`), optional stage pill (`dec.stage`), optional actor pill (`dec.actor`), and formatted timestamp (`new Date(dec.decidedAt).toLocaleString()`).
       - Question line (`.sf-decision-question`): `Question:` + `{dec.question}`
       - Decision line (`.sf-decision-answer`): `Decision:` + `{dec.decision}`
       - Optional rationale line (`.sf-decision-rationale`): `Rationale: {dec.rationale}`
     - Strictly read-only: zero inputs, checkboxes, add, edit, or delete controls.

### 3.7 `ui/src/App.tsx`
1. Import `formatAmbiguityStrategyLabel`, `formatAmbiguityStrategyShortLabel` from `../../src/strategies`.
2. Add `storyAmbiguityBadge(story, config)` helper mirroring `storyPlanningBadge` / `storyDevelopmentBadge` (`isCustom` true when `storyAmbiguityStrategy !== 'repo_default' || effectiveAmbiguityStrategy !== 'ask_user'`).
3. Render concise badges:
   - Board cards: show `❓ {aBadge.text}` pill when `aBadge.isCustom`; show `⚖ {story.decisionsMade.length}` pill (with tooltip `${story.decisionsMade.length} ambiguity decision(s) logged`) when `(story.decisionsMade?.length ?? 0) > 0`.
   - Queue items: show `❓ {aBadge.text}` pill alongside Model / Thinking / Planning / Development badges.
4. Update `handleAttachStoryContext`:
   - Include `Ambiguity Strategy: ${ambiguitySummary}` on the strategies line.
   - Include `Decisions Made:` list when `story.decisionsMade && story.decisionsMade.length > 0`.

### 3.8 `ui/src/styles.css`
Add compact read-only styling for the Decisions Made section at the bottom of `ui/src/styles.css`:
- `.sf-decisions-section` (top border separator + spacing so it anchors cleanly at the bottom of `.sf-drawer-body`)
- `.sf-decision-list` (vertical flex column with `6px` gap)
- `.sf-decision-card` (`background: var(--sf-bg); border: 1px solid var(--sf-border); border-radius: 6px; padding: 8px 10px; display: flex; flex-direction: column; gap: 4px;`)
- `.sf-decision-head` (flex wrap row aligning ID, source/stage/actor pills, and right-aligned muted timestamp `.sf-decision-time`)
- `.sf-decision-question` (`font-size: 12px; color: var(--sf-text-2);`)
- `.sf-decision-answer` (`font-size: 12px; color: var(--sf-text);`)
- `.sf-decision-rationale` (`font-size: 11px; color: var(--sf-text-3);`)

### 3.9 `ui/src/prompts.ts`
1. Import `formatAmbiguityStrategyLabel`, `formatAmbiguityStrategyShortLabel` from `../../src/strategies`.
2. Update `formatStrategyDirective(resolved)`:
   - Include `Ambiguity Strategy: ${ambiguitySource}` (annotating `(inherited from Repo: ...)` when `storyAmbiguityStrategy === 'repo_default'`).
3. Add `formatDecisionsMadeSection(story: Story): string`:
   - When `story.decisionsMade && story.decisionsMade.length > 0`, formats prior logged decisions so subagents respect already-decided ambiguities and do not re-ask them.
4. Add `formatAmbiguityDirective(resolved: ResolvedStoryPipelineStrategies, storyId: string): string`:
   - When `resolved.effectiveAmbiguityStrategy === 'ask_user'`:
     - Explicitly directs orchestrator to pass `Ambiguity Strategy: ask_user ([Suggested] Ask me if you have any questions)` to EVERY handling subagent (`story-planner`, `story-developer`, `story-verifier`).
     - Directs subagents: whenever an ambiguity arises, pause instead of guessing (without finalizing the plan, implementing the ambiguous area, or emitting a `VERDICT:` block) and return `AMBIGUITIES_NEEDING_USER_INPUT` with each question and 2+ concrete options (best option first prefixed with `(Recommended)`).
     - Directs orchestrator: upon receiving `AMBIGUITIES_NEEDING_USER_INPUT`, **suspend processing of the User Story** (this pause does **NOT** count against `maxReviewIterations` and does **NOT** trigger `plan_verify_once` or `develop_build_verify_once` cancellation), call the **`ask_question`** UI options prompt tool so the end user sees clickable options and execution waits until a response is received, use the end user's response as the final decision, log it immediately via `add_story_decision` (`storyId: "${storyId}"`, `source: "joint"`, `question`, `decision`, `actor`, `stage`, `rationale`) and call `open_board`, then relay the decision back to the paused agent via `send_message` to resume.
     - Directs orchestrator: when an agent finishes and returns a `DECISIONS_MADE` section, append any newly made decisions via `add_story_decision` (or `record_execution_run` `decisions`), **skipping decisions already recorded during the `ask_question` suspend-resume step or earlier stages** (and `add_story_decision` also deduplicates idempotently), then call `open_board`.
   - When `resolved.effectiveAmbiguityStrategy === 'best_judgment'`:
     - Explicitly directs orchestrator to pass `Ambiguity Strategy: best_judgment (Use your best judgment)` to EVERY handling subagent (`story-planner`, `story-developer`, `story-verifier`).
     - Directs subagents to resolve ambiguities autonomously using best judgment without pausing to ask the end user, and to report every unilateral decision in a `DECISIONS_MADE` section (question, decision, rationale, `source: unilateral`).
     - Directs orchestrator to append every newly reported decision (skipping any already logged in prior stages) to `${storyId}`'s **Decisions Made** list via `add_story_decision` (or `record_execution_run` `decisions`) and call `open_board`.
5. Update `buildExecuteStoryPrompt`:
   - Include `formatAmbiguityDirective(resolvedStrategies, story.id)` and `formatDecisionsMadeSection(story)`.
   - Update the pipeline execution intro line to reference Planning Strategy, Development Strategy, and Ambiguity Strategy, and note in the final stage step that all joint/unilateral ambiguity decisions must be logged via `add_story_decision` (or `record_execution_run` `decisions`).
6. Update `buildRunQueuePrompt`:
   - Add `| Ambiguity: ${formatAmbiguityStrategyShortLabel(strat.effectiveAmbiguityStrategy)}` to each queued story line.
   - Update the orchestration instructions paragraph to also resolve `effectiveAmbiguityStrategy` (`ask_user` vs `best_judgment`), pass it down to subagents, suspend (without counting against `maxReviewIterations` or triggering single-pass verification cancellation) and show an `ask_question` UI options prompt on ambiguities when `ask_user` is effective, and append all newly made joint/unilateral decisions to the story's **Decisions Made** list via `add_story_decision` (or `record_execution_run` `decisions`).

### 3.10 Plugin Skills, Rules & Subagents
1. **`plugin/skills/sprintforge-execute/SKILL.md`:**
   - Add **Ambiguity Strategy & Decisions Made Protocol (Mandatory)** section:
     - Resolution rule: `story.ambiguityStrategy === "repo_default"` (or absent) → `config.ambiguityStrategy` (default `"ask_user"`).
     - Behavior table for `ask_user` (`[Suggested] Ask me if you have any questions`) and `best_judgment` (`Use your best judgment`).
     - Exact **Suspend-Prompt-Log-Resume Loop** for `ask_user`:
       1. Agent pauses (without finalizing the plan, implementing the ambiguous area, or emitting a `VERDICT:` block) and returns `AMBIGUITIES_NEEDING_USER_INPUT` (question + 2+ clickable options with `(Recommended)` first).
       2. Orchestrator **suspends** processing of the User Story and calls **`ask_question`** to present the UI options prompt, waiting until the end user responds. **Important:** Pausing for `AMBIGUITIES_NEEDING_USER_INPUT` is **NOT** a verification failure — it MUST **NOT** increment/count against `maxReviewIterations` and MUST **NOT** trigger `plan_verify_once` or `develop_build_verify_once` cancellation.
       3. End user's response becomes the final decision on that ambiguity.
       4. Orchestrator logs the decision via `add_story_decision` (`source: "joint"`, `question`, `decision`, `actor`, `stage`, `rationale`) and calls `open_board`.
       5. Orchestrator sends the final decision to the paused subagent via `send_message` (using its `conversationId`) to resume.
     - Exact **Decision Logging Rule** (both modes): when any agent finishes and returns a `DECISIONS_MADE` section, append every newly made decision via `add_story_decision` (or `record_execution_run`'s `decisions` array), **skipping decisions already recorded during the `ask_question` suspend-resume step or earlier stages** (with `add_story_decision` also enforcing idempotent deduplication), and call `open_board`.
   - Update Stage 1, Stage 2 (`story-planner`, `story-verifier` Plan Review), and Stage 3 (`story-developer`, `story-verifier` Code Review) prompts to explicitly pass `effectiveAmbiguityStrategy` and any already-logged `story.decisionsMade` down to each subagent.
2. **`plugin/rules/AGENTS.md`:**
   - Add `add_story_decision` to the SprintForge MCP tools list.
   - Update the queued story execution rule to resolve `ambiguityStrategy` alongside `model`, `thinkingLevel`, `planningStrategy`, and `developmentStrategy`, pass it down to handling agents, suspend processing (without counting against `maxReviewIterations` or triggering single-pass verification cancellation) and invoke `ask_question` when `ask_user` encounters an ambiguity, treat the user's answer as the final decision, and append all newly made jointly made or unilateral decisions to the story's **Decisions Made** list via `add_story_decision` (or `record_execution_run` `decisions`) + `open_board`.
3. **`plugin/agents/story-planner.md`**, **`plugin/agents/story-developer.md`**, **`plugin/agents/story-verifier.md`:**
   - Add an **Ambiguity Handling & Decision Reporting** section to each agent definition specifying:
     - Respect `Ambiguity Strategy` (`ask_user` vs `best_judgment`) and any prior `Decisions Made` supplied by the orchestrator.
     - Under `ask_user`: when encountering a genuine ambiguity (unclear requirement, conflicting behavior, UX/API contract choice, edge-case policy), pause instead of guessing and output an `AMBIGUITIES_NEEDING_USER_INPUT` section containing each question and 2+ concrete options (placing the best option first with a `(Recommended)` prefix), then wait for the orchestrator to return the user's final decision via `send_message`:
       - **`story-planner.md`:** Do **not** emit a finalized Execution Plan while paused awaiting `send_message`; output the finalized plan only after the user's final decision is returned.
       - **`story-developer.md`:** Do **not** implement the ambiguous area while paused awaiting `send_message`; implement according to the user's final decision once returned.
       - **`story-verifier.md`:** Explicitly specify (in both the Ambiguity Handling section AND the Required Output Format section) that when pausing with `AMBIGUITIES_NEEDING_USER_INPUT`, the Verifier Agent MUST **omit** the `VERDICT:` block until after the orchestrator returns the end user's final decision via `send_message` and verification resumes to completion.
     - Under `best_judgment`: resolve ambiguities autonomously using best judgment without pausing for user input.
     - In **both modes**, always include a `DECISIONS_MADE` section in the final completed response reporting every jointly made (`source: joint`) or unilateral (`source: unilateral`) decision made on ambiguities (question, final decision, rationale), or `DECISIONS_MADE: none` if no ambiguities arose.

---

## 4. Key Data Flows & Edge Cases

1. **New Repo Default (`ask_user`):** Initializing a repo without specifying `ambiguityStrategy` (via `init_or_select_workspace`, `ManageReposModal`, or `WorkspaceModal`) MUST select `ask_user` (`[Suggested] Ask me if you have any questions`). Legacy `.backlog/config.json` files lacking `ambiguityStrategy` also default to `ask_user`.
2. **New & Legacy Story Default (`repo_default`, `decisionsMade: []`):** Stories created without `ambiguityStrategy` or loaded from legacy `.backlog/stories/*.md` default to `ambiguityStrategy: 'repo_default'` and `decisionsMade: []`. Empty `decisionsMade` is omitted from YAML frontmatter.
3. **Read-Only Protection Across Saves:** Saving edits in `StoryDrawer` (`onSave(buildSavePatch())`) or calling `update_story` / `save_story_plan` / `queue_story` / `prepare_story_git` MUST NEVER clobber or clear `story.decisionsMade`.
4. **Idempotent Deduplication & Sequential IDs:** `addStoryDecisions` matches normalized `(question.trim().toLowerCase(), decision.trim().toLowerCase())` against both already-persisted `story.decisionsMade` and earlier items in the same batch, skipping duplicates cleanly while assigning monotonically increasing `DEC-1`, `DEC-2`, ... IDs to genuinely new decisions. `addStoryDecision` always returns `{ decision, deduplicated, story }` with a valid `StoryDecision` object.
5. **Pre-Validation Atomicity in `recordRun`:** `validateDecisionInputs` runs at the start of `recordRun` before `cfg.nextIds.run` is incremented or any files are written, ensuring malformed decisions never burn a run ID or write orphaned `RUN-xxx.json` logs.
6. **Pause Without Failure Penalty (`ask_user`):** When any subagent (including `story-verifier` under `plan_verify_once` or `develop_build_verify_once`) pauses with `AMBIGUITIES_NEEDING_USER_INPUT`, it omits `VERDICT:` / holds finalization, and the orchestrator suspends the stage without counting against `maxReviewIterations` or canceling single-pass verification.
7. **Prior Decisions Propagated Across Stages:** Once a decision is logged during Planning (e.g. `DEC-1`), subsequent stages (`story-developer`, `story-verifier`) receive the existing `Decisions Made` context so they adhere to the finalized decision instead of re-asking or contradicting it.
8. **Null-Safe Legacy YAML Parsing:** `parseDecisionsMade` uses null-coalescing (`String(obj.question ?? '').trim()`, etc.) so malformed or partially populated YAML entries never coerce `null`/`undefined` to literal `"undefined"` strings.

---

## 5. Test & Verification Plan

### 5.1 Automated Tests (`tests/sprintforge.test.mjs`)
1. **Update Existing Test (`SprintForge Planning & Development Strategy settings`):**
   - Update the 4 `assert.deepEqual(peek*.structuredContent.effectivePipelineStrategies, ...)` expectations to include:
     - `storyAmbiguityStrategy: 'repo_default'`
     - `repoAmbiguityStrategy: 'ask_user'`
     - `effectiveAmbiguityStrategy: 'ask_user'`
     - `askUserOnAmbiguity: true`
2. **Add Comprehensive New Test (`SprintForge Ambiguity Strategy & Read-Only Decisions Made (AC-1 through AC-5)`):**
   - **UI Bundle Assertions (AC-1, AC-2, AC-3, AC-4, AC-5):** Verify `dist/ui/index.html` contains:
     - `'Ambiguity Strategy'`
     - `'[Suggested] Ask me if you have any questions'`
     - `'Use your best judgment'`
     - `'<Use Repo default>'`
     - `'Decisions Made'`
     - `'Read-only'`
     - `'No ambiguity decisions logged yet.'`
     - `'Joint (User)'`
     - `'Unilateral (Agent)'`
     - `'AMBIGUITIES_NEEDING_USER_INPUT'`
     - `'ask_question'`
     - `'add_story_decision'`
     - `'DECISIONS_MADE'`
   - **Plugin Docs Sync Assertions (AC-3, AC-4, AC-5):** Verify:
     - `plugin/skills/sprintforge-execute/SKILL.md`, `plugin/rules/AGENTS.md`, `plugin/agents/story-planner.md`, `plugin/agents/story-developer.md`, and `plugin/agents/story-verifier.md` contain `ask_user`, `best_judgment`, `AMBIGUITIES_NEEDING_USER_INPUT`, and `DECISIONS_MADE`.
     - `plugin/skills/sprintforge-execute/SKILL.md` and `plugin/rules/AGENTS.md` contain `add_story_decision`, `ask_question`, and non-cancellation guidance for `AMBIGUITIES_NEEDING_USER_INPUT` under `plan_verify_once` / `develop_build_verify_once` & `maxReviewIterations`.
     - `plugin/agents/story-verifier.md` explicitly instructs omitting `VERDICT:` when paused with `AMBIGUITIES_NEEDING_USER_INPUT`.
   - **MCP Tool Registration:** Verify `add_story_decision` is registered in `listTools()`.
   - **Repo Defaults (AC-1, AC-2):** `init_or_select_workspace` without `ambiguityStrategy` defaults `config.ambiguityStrategy` and `workspaces[0].ambiguityStrategy` (and disk `.backlog/config.json`) to `'ask_user'`.
   - **Story Defaults (AC-1, AC-2, AC-5):** `create_story` defaults `ambiguityStrategy` to `'repo_default'` and `decisionsMade` to `[]`, and omits `decisionsMade:` from disk YAML frontmatter.
   - **Strict Zod Schema Validation (AC-2):**
     - `init_or_select_workspace`, `update_project_config`, and `app_update_workspace` REJECT `ambiguityStrategy: 'repo_default'` and invalid values (e.g. `'guess_wildly'`).
     - `create_story` and `update_story` REJECT invalid `ambiguityStrategy` values while accepting `'repo_default'`, `'ask_user'`, `'best_judgment'`.
     - `add_story_decision` REJECTS blank `question`/`decision` and invalid `source`.
   - **Resolution & Inheritance via `get_next_queued_story` (AC-3):**
     - Story with `repo_default` inherits Repo `'ask_user'` (`effectiveAmbiguityStrategy: 'ask_user'`, `askUserOnAmbiguity: true`, `summarizeStory` shows `<Use Repo default> (effective: [Suggested] Ask me if you have any questions)`).
     - After `update_project_config({ ambiguityStrategy: 'best_judgment' })`, same `repo_default` story inherits `'best_judgment'` (`askUserOnAmbiguity: false`).
     - Story explicitly overriding `ambiguityStrategy: 'ask_user'` overrides Repo `'best_judgment'` (`askUserOnAmbiguity: true`).
     - Repo edit via `app_update_workspace` updates `config.ambiguityStrategy` and `workspaces[0].ambiguityStrategy` on disk.
   - **Decisions Made Persistence, Idempotent Deduplication, Atomicity & Preservation (AC-5):**
     - Call `add_story_decision` for a `joint` decision → returns `{ decision: { id: 'DEC-1', ... }, deduplicated: false }`, persisted in story Markdown frontmatter, `get_board_state`, and `summarizeStory`.
     - Call `add_story_decision` again with the same `question` + `decision` (differing only in casing/whitespace) → returns `{ decision: { id: 'DEC-1', ... }, deduplicated: true }`, and `story.decisionsMade.length` stays `1` (no duplicate `DEC-2`).
     - Call `record_execution_run` with `decisions` containing the existing `DEC-1` decision, a new `unilateral` decision, and a within-batch duplicate of the new decision → appends only `DEC-2`, returns `addedDecisions` (length 1) and `deduplicatedDecisions` (length 2), leaving `story.decisionsMade` with exactly `[DEC-1, DEC-2]`.
     - Call `record_execution_run` with an invalid blank decision → rejected cleanly without incrementing `nextIds.run` or creating an orphaned `RUN-xxx.json` file.
     - Call `update_story` (updating title/status/description/ambiguityStrategy) and `save_story_plan` → verify both `DEC-1` and `DEC-2` remain intact and unmodified.
   - **Backwards Compatibility:**
     - Strip `ambiguityStrategy` from `.backlog/config.json` and write a legacy `STORY-099.md` without `ambiguityStrategy` or `decisionsMade` (plus a malformed null-entry test if desired) → `get_board_state` loads Repo as `'ask_user'` and legacy Story as `ambiguityStrategy: 'repo_default'`, `decisionsMade: []`.

### 5.2 Build & Test Commands
Run in `C:\Users\jimsa\source\repos\Antigravity\sprintforge`:
1. `npx tsc --noEmit` — verify zero TypeScript errors across `src/` and `ui/`.
2. `npm run build` — build `dist/ui/index.html` and `dist/server/sprintforge-server.mjs`.
3. `npm test` — execute full Node test suite (`node --test tests/*.test.mjs`) and verify all tests pass.

---

## 6. Out-of-Scope Boundaries

The Developer Agent must **NOT**:
- Add edit, add, reorder, or delete buttons/inputs to the **Decisions Made** list in `StoryDrawer` (it must stay strictly read-only for the end user).
- Expose a `decisionsMade` overwrite field on `update_story` or `CreateStoryModal`.
- Allow `<Use Repo default>` (`repo_default`) inside any Repo-level dropdown or Repo-level MCP tool schema.
- Modify `src/git.ts`, `src/dependencies.ts`, `src/models.ts`, `plugin/agents/epic-story-generator.md`, `plugin/agents/story-artifact-generator.md`, `plugin/agents/story-builder.md`, `plugin/agents/story-releaser.md`, or `plugin/skills/sprintforge-plan/SKILL.md`.
- Run `npm run deploy`, commit, merge, push, or tag (leave release & deployment to the Release Agent).
- Edit `.backlog/` story/config files in the repository workspace manually.
