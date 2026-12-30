# Execution Plan — STORY-001: Model Setting for User Stories & Repo-Level Model & Thinking Settings

## 1. Goal & Acceptance Criteria Mapping

**Goal:** Add a **Model** dropdown directly above **Thinking Level** in every User Story UI surface (populated with available Gemini models plus `<Use Repo default>`), add `<Use Repo default>` to the User Story **Thinking Level** dropdown, and add analogous **Model** and **Thinking Level** dropdowns to every Repo UI surface (populated with `<Use Conversation default>` and the concrete Gemini models / thinking levels, explicitly excluding `<Use Repo default>`). Wire full persistence, resolution, MCP tool summaries, UI badges, execution/validation prompts, plugin skills/rules, and automated tests.

| Criterion | How Satisfied | How Verified |
| :--- | :--- | :--- |
| **AC-1:** New Repos are configured with the `"<Use Conversation default>"` option selected for Model and Thinking Level. | 1. `BacklogStore.ensureBacklogInitialized()` defaults `config.model = 'conversation_default'` and `config.thinkingLevel = 'conversation_default'` whenever initializing a new `.backlog/config.json`.<br>2. `BacklogStore.readConfig()` falls back to `'conversation_default'` for backwards compatibility with legacy `.backlog/config.json` files.<br>3. `ManageReposModal` (Add Repo) and `WorkspaceModal` initialize both dropdowns to `'conversation_default'` (`<Use Conversation default>`). | Automated E2E test calling `init_or_select_workspace` without `model`/`thinkingLevel` asserts both `board.config` and `.backlog/config.json` on disk store `'conversation_default'`, plus legacy config test and UI bundle check. |
| **AC-2:** Selecting `"<Use Repo default>"` uses the Repo's corresponding setting for the User Stories' Model and/or Thinking Level drop downs when processing the User Story. | 1. Pure shared helper `resolveStoryModelConfig(story, config)` in `src/models.ts` resolves `story.model === 'repo_default'` → `config.model` and `story.thinkingLevel === 'repo_default'` → `config.thinkingLevel` independently (handling all 4 concrete/`conversation_default` combinations plus `Gemini Carbon` `(XHigh)` → `(High)` fallback).<br>2. `BacklogStore.getEffectiveModelConfig()` and `src/server.ts` (`summarizeStory`, `get_next_queued_story`) compute and return the resolved effective settings.<br>3. `ui/src/prompts.ts` (`buildExecuteStoryPrompt`, `buildRunQueuePrompt`, `buildValidateStoryPrompt`) emits exact resolved `invoke_subagent` `Model` instructions.<br>4. `plugin/skills/sprintforge-execute/SKILL.md`, `plugin/skills/sprintforge-validate/SKILL.md`, and `plugin/rules/AGENTS.md` codify the resolution and fallback rules for orchestrators. | Automated E2E tests in `tests/sprintforge.test.mjs` verify all resolution combinations (both inherited, model-only inherited, thinking-only inherited, both overridden, `Gemini Carbon` + `xhigh` fallback to `(High)`, and `conversation_default` in one or both dimensions) via `get_next_queued_story`. |
| **Story UI Requirements:** "Model" dropdown above "Thinking Level" in User Story UI with available Gemini models + `<Use Repo default>`; analogous dropdowns in Repo UI with `<Use Conversation default>` and excluding `<Use Repo default>`. | 1. Shared option tables in `src/models.ts` define exact labels (`<Use Repo default>`, `<Use Conversation default>`, `Gemini Neon`, `Gemini Carbon`, `Gemini Helium`, `Gemini Hydrogen`, `Low`, `Medium`, `High`, `Extra High`).<br>2. User Story UI (`CreateStoryModal`, `StoryDrawer`) renders `Model` directly above `Thinking Level` with `STORY_MODEL_OPTIONS` / `STORY_THINKING_OPTIONS` (defaulting new stories to `'repo_default'`).<br>3. Repo UI (`ManageReposModal` Add & Edit modes, `WorkspaceModal`, `SettingsModal`) renders `Model` directly above `Thinking Level` with `REPO_MODEL_OPTIONS` / `REPO_THINKING_OPTIONS` (strictly excluding `'repo_default'`).<br>4. Server Zod schemas strictly reject `'repo_default'` on Repo tools and reject `'conversation_default'` on Story tools. | TypeScript strict typecheck (`npx tsc --noEmit`), Vite + esbuild production build (`npm run build`), schema rejection assertions and UI bundle assertions in `tests/sprintforge.test.mjs`. |

---

## 2. Documentation & Architecture Compliance Checklist

- [x] **`tsconfig.json` strict TypeScript (`"strict": true`, `"moduleResolution": "Bundler"`, `"jsx": "react-jsx"`):** All new types, guards, React component props, and Zod schemas must compile cleanly under `npx tsc --noEmit` with zero `any` or unsafe casts.
- [x] **ESM & dual-bundler compatibility (`scripts/build-server.mjs` + `vite.config.ts`):**
  - Imports inside `src/*.ts` use `.js` relative extensions (e.g. `import { ... } from './models.js';`).
  - `src/types.ts` remains pure types (`export type` / `export interface`); runtime constants and pure helpers live in `src/models.ts` with only `import type` from `./types.js` so Vite (`ui/src/*` importing `../../src/models`) and esbuild (`src/*`) both bundle cleanly.
- [x] **Git-native `.backlog/` storage (`plugin/README.md`, `README.md`):** Settings persist cleanly in `.backlog/config.json` and YAML frontmatter of `.backlog/stories/STORY-xxx.md`, remaining human-readable and backwards-compatible with existing files.
- [x] **Plugin rules & skills consistency (`plugin/rules/AGENTS.md`, `plugin/skills/sprintforge-execute/SKILL.md`, `plugin/skills/sprintforge-validate/SKILL.md`):** All three markdown docs stay synchronized with the runtime model & thinking resolution behavior.
- [x] **Existing CSS design system (`ui/src/styles.css`):** Reuse existing `.sf-field`, `.sf-label`, `.sf-select`, `.sf-pill`, `.sf-muted` classes (adding at most a small `.sf-field-hint` helper rule if needed).
- [x] **Test suite runner (`package.json`):** `npm test` runs `node --test tests/*.test.mjs` against `dist/server/sprintforge-server.mjs` and `dist/ui/index.html`, so `npm run build` must precede `npm test`.

---

## 3. Concrete File-by-File Plan

### 3.1 `src/types.ts` (Modify)
Add explicit, non-overlapping types for Gemini models, repo-level settings, story-level settings, and resolved model configuration:

1. **New & updated model/thinking types:**
   ```ts
   export type GeminiModel =
     | 'Gemini Neon'
     | 'Gemini Carbon'
     | 'Gemini Helium'
     | 'Gemini Hydrogen';

   export type RepoModelSetting = 'conversation_default' | GeminiModel;

   export type StoryModelSetting = 'repo_default' | GeminiModel;

   export type ThinkingLevel = 'low' | 'medium' | 'high' | 'xhigh';

   export type RepoThinkingLevel = 'conversation_default' | ThinkingLevel;

   export type StoryThinkingLevel = 'repo_default' | ThinkingLevel;

   export type ThinkingSuffix = '(Low)' | '(Medium)' | '(High)' | '(XHigh)';

   export interface ResolvedStoryModelConfig {
     storyModel: StoryModelSetting;
     storyThinkingLevel: StoryThinkingLevel;
     repoModel: RepoModelSetting;
     repoThinkingLevel: RepoThinkingLevel;
     effectiveModel: RepoModelSetting;
     effectiveThinkingLevel: RepoThinkingLevel;
     thinkingSuffix?: ThinkingSuffix;
     subagentModel?: string;
     xhighFallbackApplied: boolean;
   }
   ```
2. **Update `Story` interface:**
   - Add `model: StoryModelSetting;` directly above `thinkingLevel`.
   - Change `thinkingLevel: ThinkingLevel;` → `thinkingLevel: StoryThinkingLevel;`.
3. **Update `ProjectConfig` interface:**
   - Add:
     ```ts
     model: RepoModelSetting;
     thinkingLevel: RepoThinkingLevel;
     ```
4. **Update `WorkspaceEntry` interface:**
   - Add optional repo settings so `ManageReposModal` Edit view can populate current selections without an extra round-trip:
     ```ts
     model?: RepoModelSetting;
     thinkingLevel?: RepoThinkingLevel;
     ```

---

### 3.2 `src/models.ts` (Create)
Create a small, dependency-free shared module imported by both `src/` and `ui/src/`:

1. **Constants & option lists:**
   - `export const GEMINI_MODELS = ['Gemini Neon', 'Gemini Carbon', 'Gemini Helium', 'Gemini Hydrogen'] as const;`
   - `export const CONCRETE_THINKING_LEVELS = ['low', 'medium', 'high', 'xhigh'] as const;`
   - `export const USE_REPO_DEFAULT_LABEL = '<Use Repo default>';`
   - `export const USE_CONVERSATION_DEFAULT_LABEL = '<Use Conversation default>';`
   - `export const GEMINI_MODEL_SUPPORTS_XHIGH: Record<GeminiModel, boolean>` — `true` for `Gemini Neon`, `Gemini Helium`, `Gemini Hydrogen`; `false` for `Gemini Carbon`.
   - `export const STORY_MODEL_OPTIONS: ReadonlyArray<{ value: StoryModelSetting; label: string }>`:
     - `{ value: 'repo_default', label: '<Use Repo default>' }`
     - `{ value: 'Gemini Neon', label: 'Gemini Neon' }`
     - `{ value: 'Gemini Carbon', label: 'Gemini Carbon' }`
     - `{ value: 'Gemini Helium', label: 'Gemini Helium' }`
     - `{ value: 'Gemini Hydrogen', label: 'Gemini Hydrogen' }`
   - `export const STORY_THINKING_OPTIONS: ReadonlyArray<{ value: StoryThinkingLevel; label: string }>`:
     - `{ value: 'repo_default', label: '<Use Repo default>' }`
     - `{ value: 'low', label: 'Low' }`
     - `{ value: 'medium', label: 'Medium' }`
     - `{ value: 'high', label: 'High' }`
     - `{ value: 'xhigh', label: 'Extra High' }`
   - `export const REPO_MODEL_OPTIONS: ReadonlyArray<{ value: RepoModelSetting; label: string }>`:
     - `{ value: 'conversation_default', label: '<Use Conversation default>' }`
     - followed by the 4 `GEMINI_MODELS` (strictly excluding `'repo_default'`).
   - `export const REPO_THINKING_OPTIONS: ReadonlyArray<{ value: RepoThinkingLevel; label: string }>`:
     - `{ value: 'conversation_default', label: '<Use Conversation default>' }`
     - followed by `Low`, `Medium`, `High`, `Extra High` (strictly excluding `'repo_default'`).

2. **Type guards (used for backwards-compatible config/frontmatter parsing):**
   - `isGeminiModel(v: unknown): v is GeminiModel`
   - `isRepoModelSetting(v: unknown): v is RepoModelSetting`
   - `isStoryModelSetting(v: unknown): v is StoryModelSetting`
   - `isConcreteThinkingLevel(v: unknown): v is ThinkingLevel`
   - `isRepoThinkingLevel(v: unknown): v is RepoThinkingLevel`
   - `isStoryThinkingLevel(v: unknown): v is StoryThinkingLevel`

3. **Display formatters:**
   - `formatThinkingLabel(level: RepoThinkingLevel | StoryThinkingLevel): string` — maps `'repo_default'` → `'<Use Repo default>'`, `'conversation_default'` → `'<Use Conversation default>'`, `'low'` → `'Low'`, `'medium'` → `'Medium'`, `'high'` → `'High'`, `'xhigh'` → `'Extra High'`.
   - `formatModelLabel(model: RepoModelSetting | StoryModelSetting): string` — maps `'repo_default'` → `'<Use Repo default>'`, `'conversation_default'` → `'<Use Conversation default>'`, concrete models → their exact name.
   - `thinkingLevelToSuffix(level: ThinkingLevel): ThinkingSuffix` — `'low'` → `'(Low)'`, `'medium'` → `'(Medium)'`, `'high'` → `'(High)'`, `'xhigh'` → `'(XHigh)'`.

4. **Core resolution function (`resolveStoryModelConfig`):**
   ```ts
   export function resolveStoryModelConfig(
     story: Pick<Story, 'model' | 'thinkingLevel'>,
     config?: Pick<ProjectConfig, 'model' | 'thinkingLevel'>
   ): ResolvedStoryModelConfig
   ```
   - `repoModel = config && isRepoModelSetting(config.model) ? config.model : 'conversation_default'`
   - `repoThinkingLevel = config && isRepoThinkingLevel(config.thinkingLevel) ? config.thinkingLevel : 'conversation_default'`
   - `storyModel = isStoryModelSetting(story.model) ? story.model : 'repo_default'`
   - `storyThinkingLevel = isStoryThinkingLevel(story.thinkingLevel) ? story.thinkingLevel : 'repo_default'`
   - `effectiveModel = storyModel === 'repo_default' ? repoModel : storyModel`
   - `effectiveThinkingLevel = storyThinkingLevel === 'repo_default' ? repoThinkingLevel : storyThinkingLevel`
   - Fallback & concrete `subagentModel` calculation:
     - `xhighFallbackApplied`: `true` iff `effectiveModel !== 'conversation_default'` and `!GEMINI_MODEL_SUPPORTS_XHIGH[effectiveModel]` and `effectiveThinkingLevel === 'xhigh'`.
     - `thinkingSuffix`: if `effectiveThinkingLevel === 'conversation_default'`, `undefined`; else if `xhighFallbackApplied`, `'(High)'`; else `thinkingLevelToSuffix(effectiveThinkingLevel)`.
     - `subagentModel`: if `effectiveModel !== 'conversation_default'` and `thinkingSuffix !== undefined`, `${effectiveModel} ${thinkingSuffix}`; else `undefined`.

---

### 3.3 `src/store.ts` (Modify)
Import the new types from `./types.js` and guards/resolver from `./models.js`:

1. **`ensureBacklogInitialized(workspacePath, opts)`:**
   - Extend `opts` with `model?: RepoModelSetting; thinkingLevel?: RepoThinkingLevel;`.
   - When already initialized: apply `opts.model` / `opts.thinkingLevel` if provided.
   - When initializing a **new Repo (AC-1)**:
     - `model: opts?.model ?? 'conversation_default'`
     - `thinkingLevel: opts?.thinkingLevel ?? 'conversation_default'`
2. **`initWorkspace(workspacePath, opts)`:**
   - Extend `opts` with `model?: RepoModelSetting; thinkingLevel?: RepoThinkingLevel;` and forward to `ensureBacklogInitialized`.
3. **`readConfig(workspacePath)` (Backwards compatibility):**
   - Return:
     - `model: isRepoModelSetting(raw.model) ? raw.model : 'conversation_default'`
     - `thinkingLevel: isRepoThinkingLevel(raw.thinkingLevel) ? raw.thinkingLevel : 'conversation_default'`
4. **`updateConfig(workspacePath, patch)`:**
   - Include `'model' | 'thinkingLevel'` in the `Pick<ProjectConfig, ...>` type and apply them when defined before `this.writeConfig`.
5. **`updateWorkspaceEntry(originalPath, updates)`:**
   - Extend `updates` with `model?: RepoModelSetting; thinkingLevel?: RepoThinkingLevel;`.
   - If `this.isInitialized(nextResolved)`: load `cfg`, update `projectName` (if provided), `model` (if provided), and `thinkingLevel` (if provided), and call `this.writeConfig(nextResolved, cfg)` if any field changed.
   - Else if `updates.initIfMissing`: pass `model: updates.model, thinkingLevel: updates.thinkingLevel` into `this.ensureBacklogInitialized(...)`.
6. **`listEnrichedWorkspaces()`:**
   - When `initialized`, read `cfg.model` and `cfg.thinkingLevel` into the returned `WorkspaceEntry`.
   - When not initialized, default `model: 'conversation_default'`, `thinkingLevel: 'conversation_default'`.
7. **`listStories(workspacePath)` (Backwards compatibility):**
   - Parse `model` and `thinkingLevel` using type guards:
     - `model: isStoryModelSetting(data.model) ? data.model : 'repo_default'`
     - `thinkingLevel: isStoryThinkingLevel(data.thinkingLevel) ? data.thinkingLevel : 'repo_default'`
   - Existing `.md` story files with `thinkingLevel: high` (or `low`/`medium`/`xhigh`) preserve their exact value; files lacking `model` safely default to `'repo_default'`.
8. **`getEffectiveModelConfig(workspacePath: string, story: Story): ResolvedStoryModelConfig`:**
   - Read `cfg = this.readConfig(workspacePath)` and return `resolveStoryModelConfig(story, cfg)`.
9. **`createStory(workspacePath, input)`:**
   - Extend `input` with `model?: StoryModelSetting; thinkingLevel?: StoryThinkingLevel;`.
   - Default both to `'repo_default'`:
     - `model: input.model ?? 'repo_default'`
     - `thinkingLevel: input.thinkingLevel ?? 'repo_default'`
10. **`updateStory(workspacePath, id, patch)`:**
    - Extend `patch` with `model?: StoryModelSetting; thinkingLevel?: StoryThinkingLevel;`.
    - Apply `model: patch.model ?? existing.model` and `thinkingLevel: patch.thinkingLevel ?? existing.thinkingLevel`.
11. **`saveStory(workspacePath, story)`:**
    - Write `model: story.model` directly above `thinkingLevel: story.thinkingLevel` in YAML frontmatter.

---

### 3.4 `src/server.ts` (Modify)
Import `GEMINI_MODELS`, `formatModelLabel`, `formatThinkingLabel` from `./models.js` and `ResolvedStoryModelConfig` from `./types.js`:

1. **Zod schemas:**
   - `repoModelSchema = z.enum(['conversation_default', ...GEMINI_MODELS])`
   - `storyModelSchema = z.enum(['repo_default', ...GEMINI_MODELS])`
   - `repoThinkingLevelSchema = z.enum(['conversation_default', 'low', 'medium', 'high', 'xhigh'])`
   - `storyThinkingLevelSchema = z.enum(['repo_default', 'low', 'medium', 'high', 'xhigh'])`
   *(Enforces at the API boundary that Repo tools never accept `'repo_default'` and Story tools never accept `'conversation_default'`.)*
2. **`summarizeBoard(board)`:**
   - Include Repo default model & thinking level line when `board.config` exists:
     `Model: ${formatModelLabel(board.config.model)} | Thinking: ${formatThinkingLabel(board.config.thinkingLevel)}`
3. **`summarizeStory(story, strategy?, resolvedModel?)`:**
   - Replace `Thinking: ${story.thinkingLevel}` with clear Model & Thinking info showing both configured and resolved values:
     - e.g. `Model: ${formatModelLabel(story.model)}${story.model === 'repo_default' && resolvedModel ? ` (effective: ${formatModelLabel(resolvedModel.effectiveModel)})` : ''}`
     - `Thinking: ${formatThinkingLabel(story.thinkingLevel)}${story.thinkingLevel === 'repo_default' && resolvedModel ? ` (effective: ${formatThinkingLabel(resolvedModel.effectiveThinkingLevel)})` : ''}`
     - If `resolvedModel?.subagentModel`, include `Effective Subagent Model: ${resolvedModel.subagentModel}`.
4. **Update MCP tool schemas & handlers:**
   - `init_or_select_workspace`: add optional `model: repoModelSchema.optional()` and `thinkingLevel: repoThinkingLevelSchema.optional()`, pass to `store.initWorkspace(...)`.
   - `update_project_config`: add optional `model: repoModelSchema.optional()` and `thinkingLevel: repoThinkingLevelSchema.optional()`, pass to `store.updateConfig(...)`, include `model=${config.model}, thinkingLevel=${config.thinkingLevel}` in response text.
   - `create_story`: add optional `model: storyModelSchema.optional()` (default `'repo_default'`) and `thinkingLevel: storyThinkingLevelSchema.optional()` (default `'repo_default'`), pass to `store.createStory(...)`, pass `store.getEffectiveModelConfig(ws, story)` to `summarizeStory`.
   - `update_story`: add optional `model: storyModelSchema.optional()` and `thinkingLevel: storyThinkingLevelSchema.optional()`, pass to `store.updateStory(...)`, pass `store.getEffectiveModelConfig(ws, story)` to `summarizeStory`.
   - `get_next_queued_story`: compute `const effectiveModelConfig = store.getEffectiveModelConfig(ws, next);`, pass it to `summarizeStory`, and include `effectiveModelConfig` in `structuredContent`.
   - `app_update_workspace`: add optional `model: repoModelSchema.optional()` and `thinkingLevel: repoThinkingLevelSchema.optional()`, pass to `store.updateWorkspaceEntry(...)`.

---

### 3.5 `ui/src/components/Modals.tsx` (Modify)
Import `REPO_MODEL_OPTIONS`, `REPO_THINKING_OPTIONS`, `STORY_MODEL_OPTIONS`, `STORY_THINKING_OPTIONS`, `formatModelLabel`, `formatThinkingLabel` from `../../../src/models` and the new types from `../../../src/types`.

Verify **Model** dropdown is placed **directly above** **Thinking Level** dropdown in EVERY modal, using stacked `.sf-field` blocks:

1. **`ManageReposModal` — Add Repo (`mode === 'add'`):**
   - Extend `onAddRepo` signature with `model: RepoModelSetting; thinkingLevel: RepoThinkingLevel;`.
   - Add state:
     - `const [addModel, setAddModel] = useState<RepoModelSetting>('conversation_default');`
     - `const [addThinkingLevel, setAddThinkingLevel] = useState<RepoThinkingLevel>('conversation_default');`
     - Reset both to `'conversation_default'` in `openAddForm()`.
   - Render `<div className="sf-field"><label className="sf-label">Model</label><select ...>` with `REPO_MODEL_OPTIONS` directly **above** `<div className="sf-field"><label className="sf-label">Thinking Level</label><select ...>` with `REPO_THINKING_OPTIONS`.
   - Pass `model: addModel, thinkingLevel: addThinkingLevel` in `onAddRepo(...)`.

2. **`ManageReposModal` — Edit Repo (`mode === 'edit'`):**
   - Extend `onEditRepo` signature with `model?: RepoModelSetting; thinkingLevel?: RepoThinkingLevel;`.
   - Add state:
     - `const [editModel, setEditModel] = useState<RepoModelSetting>('conversation_default');`
     - `const [editThinkingLevel, setEditThinkingLevel] = useState<RepoThinkingLevel>('conversation_default');`
     - In `openEditForm(repo)`: initialize from `repo.model ?? 'conversation_default'` and `repo.thinkingLevel ?? 'conversation_default'`.
   - Render `<div className="sf-field">` for **Model** (`REPO_MODEL_OPTIONS`) directly **above** `<div className="sf-field">` for **Thinking Level** (`REPO_THINKING_OPTIONS`).
   - Disable both selects when `!editingRepo.initialized && !editInitIfMissing` (with a subtle hint explaining initialization is needed to persist repo config).
   - Pass `model: editModel, thinkingLevel: editThinkingLevel` to `onEditRepo(...)` when `editingRepo.initialized || editInitIfMissing`.

3. **`WorkspaceModal` (Open / Initialize Repository):**
   - Extend `onSubmit` signature with `model: RepoModelSetting; thinkingLevel: RepoThinkingLevel;`.
   - Add state initialized to `'conversation_default'` for both `model` and `thinkingLevel` (**AC-1**).
   - Render **Model** (`REPO_MODEL_OPTIONS`) directly **above** **Thinking Level** (`REPO_THINKING_OPTIONS`).
   - Pass `model, thinkingLevel` in `onSubmit(...)`.

4. **`SettingsModal` (Project & Pipeline Settings):**
   - Extend `onSave` signature with `model: RepoModelSetting; thinkingLevel: RepoThinkingLevel;`.
   - Initialize state from `config.model ?? 'conversation_default'` and `config.thinkingLevel ?? 'conversation_default'`.
   - Render **Model** (`REPO_MODEL_OPTIONS`) directly **above** **Thinking Level** (`REPO_THINKING_OPTIONS`).
   - Pass `model, thinkingLevel` in `onSave(...)`.

5. **`CreateStoryModal` (New User Story):**
   - Add optional prop `repoConfig?: ProjectConfig`.
   - Extend `onCreate` signature with `model: StoryModelSetting; thinkingLevel: StoryThinkingLevel;`.
   - Initialize state:
     - `const [model, setModel] = useState<StoryModelSetting>('repo_default');`
     - `const [thinkingLevel, setThinkingLevel] = useState<StoryThinkingLevel>('repo_default');`
   - Render `<div className="sf-field"><label className="sf-label">Model</label>` with `STORY_MODEL_OPTIONS` directly **above** `<div className="sf-field"><label className="sf-label">Thinking Level</label>` with `STORY_THINKING_OPTIONS` (removing the old hardcoded `"High (Default)"` suffix).
   - When `model === 'repo_default'` (or `thinkingLevel === 'repo_default'`) and `repoConfig` is present, show a subtle `.sf-field-hint` line below the dropdown (e.g. `Repo default: <Use Conversation default>` or `Repo default: Gemini Neon`) without modifying the `<option>` label text.
   - Pass `model, thinkingLevel` in `onCreate(...)`.

---

### 3.6 `ui/src/components/StoryDrawer.tsx` (Modify)
Import `STORY_MODEL_OPTIONS`, `STORY_THINKING_OPTIONS`, `formatModelLabel`, `formatThinkingLabel` from `../../../src/models` and `StoryModelSetting`, `StoryThinkingLevel` from `../../../src/types`:

1. Remove the local `THINKING_LEVELS` array; use shared `STORY_MODEL_OPTIONS` and `STORY_THINKING_OPTIONS`.
2. Add `model` state initialized from `story.model ?? 'repo_default'` and update `thinkingLevel` state to `StoryThinkingLevel` initialized from `story.thinkingLevel ?? 'repo_default'`.
3. Sync both `model` and `thinkingLevel` inside `useEffect([story])`.
4. Include `model` and `thinkingLevel` in `buildSavePatch()`.
5. **Layout:** Replace the previous `Thinking Level (Gemini)` / `Story Points` 2-column row so that:
   - `<div className="sf-field">` for **Model** (`STORY_MODEL_OPTIONS`) is rendered **directly above** `<div className="sf-field">` for **Thinking Level** (`STORY_THINKING_OPTIONS`) at matching full width.
   - When either is `'repo_default'` and `board.config` is available, display a small `.sf-field-hint` showing the current Repo default (`Repo default: ...`).
   - Place **Story Points** cleanly below (e.g. in its own `.sf-field` or alongside Feature Branch Setup in a `.sf-grid-2`).

---

### 3.7 `ui/src/styles.css` (Modify)
Add one lightweight utility class for the subtle Repo default hint beneath dropdowns:
```css
.sf-field-hint {
  font-size: 11px;
  color: var(--sf-text-3);
  margin-top: 2px;
}
```

---

### 3.8 `ui/src/App.tsx` (Modify)
Import `resolveStoryModelConfig`, `formatModelLabel`, `formatThinkingLabel` from `../../src/models`:

1. Remove the local `thinkingLabel` helper and add two concise badge helpers driven by `resolveStoryModelConfig(story, board.config)`:
   - Model badge text:
     - If `story.model !== 'repo_default'`: `formatModelLabel(story.model)` (e.g. `Gemini Neon`).
     - If `story.model === 'repo_default'`: `Repo (${resolved.effectiveModel === 'conversation_default' ? 'Conv.' : resolved.effectiveModel})`.
   - Thinking badge text:
     - If `story.thinkingLevel !== 'repo_default'`: `formatThinkingLabel(story.thinkingLevel)` (e.g. `High`).
     - If `story.thinkingLevel === 'repo_default'`: `Repo (${resolved.effectiveThinkingLevel === 'conversation_default' ? 'Conv.' : formatThinkingLabel(resolved.effectiveThinkingLevel)})`.
   - Attach descriptive `title` attributes explaining the exact selection and resolved effective setting.
2. Render both the `🤖` Model pill and `🧠` Thinking pill on Kanban story cards (`view === 'board'`) and Queue items (`view === 'queue'`).
3. Update `handleAttachStoryContext` to include the story's Model & Thinking Level (plus effective resolved values).
4. Pass `repoConfig={board.config}` to `<CreateStoryModal />`.
5. Ensure `ManageReposModal`'s `onAddRepo` / `onEditRepo`, `WorkspaceModal`'s `onSubmit`, `SettingsModal`'s `onSave`, and `CreateStoryModal`'s `onCreate` forward `model` and `thinkingLevel` through `callTool` (already passed via `args` / `patch`, verified cleanly by TypeScript).

---

### 3.9 `ui/src/prompts.ts` (Modify)
Import `resolveStoryModelConfig`, `formatModelLabel`, `formatThinkingLabel` from `../../src/models` and `ResolvedStoryModelConfig` from `../../src/types`:

1. Remove local `formatThinkingSpec`.
2. Add `formatModelDirective(resolved: ResolvedStoryModelConfig): string` covering all 4 resolution cases cleanly:
   - Include a concise summary of configured & effective values (explicitly noting when `<Use Repo default>` inherited from Repo settings).
   - **Case A (both concrete — `resolved.subagentModel` defined):**
     - Instruct: explicitly set `Model` on EVERY `invoke_subagent` call to `` `${resolved.subagentModel}` ``.
     - If `resolved.xhighFallbackApplied`, explicitly note `Gemini Carbon` does not support `(XHigh)`, so `(High)` is used.
   - **Case B (concrete `effectiveModel`, `effectiveThinkingLevel === 'conversation_default'`):**
     - Instruct: explicitly set `Model` on EVERY `invoke_subagent` call to `${resolved.effectiveModel}` paired with the active conversation's current Thinking tier suffix (e.g. `${resolved.effectiveModel} (High)`; if `${resolved.effectiveModel}` is `Gemini Carbon` and the active conversation is `(XHigh)`, fall back to `Gemini Carbon (High)`).
   - **Case C (`effectiveModel === 'conversation_default'`, concrete `effectiveThinkingLevel`):**
     - Instruct: explicitly set `Model` on EVERY `invoke_subagent` call to the active conversation's Gemini model family with suffix `` `${resolved.thinkingSuffix}` `` (e.g. `Gemini Neon ${resolved.thinkingSuffix}`; if the active family lacks `(XHigh)`, fall back to `(High)`).
   - **Case D (both `'conversation_default'`):**
     - Instruct: omit the `Model` parameter on `invoke_subagent` calls (or inherit the active conversation's current model and thinking level unchanged).
3. Update **`buildExecuteStoryPrompt`**: call `resolveStoryModelConfig(story, board.config)` and emit `formatModelDirective(resolved)`.
4. Update **`buildRunQueuePrompt`**: for each queued story, resolve via `resolveStoryModelConfig(s, board.config)` and show `[Model: ..., Thinking: ... -> ...]` in the queue list; update the sequential queue instruction to resolve `story.model` and `story.thinkingLevel` via `config.model` / `config.thinkingLevel` (or `effectiveModelConfig` from `get_next_queued_story`) and apply the 4-case rule on every `invoke_subagent` call.
5. Update **`buildValidateStoryPrompt`**: call `resolveStoryModelConfig(story, board.config)` and emit `formatModelDirective(resolved)`.

---

### 3.10 Plugin Documentation (`plugin/skills/sprintforge-execute/SKILL.md`, `plugin/skills/sprintforge-validate/SKILL.md`, `plugin/rules/AGENTS.md`) (Modify)

1. **`plugin/skills/sprintforge-execute/SKILL.md`:**
   - Replace **"### Gemini Thinking Level Selection (Mandatory)"** with **"### Gemini Model & Thinking Level Selection (Mandatory)"**.
   - Document:
     - Reading `story.model` & `story.thinkingLevel` alongside Repo defaults `config.model` & `config.thinkingLevel` (or reading `effectiveModelConfig` returned directly by `get_next_queued_story`).
     - Resolution of `"repo_default"` (`<Use Repo default>`) → Repo's corresponding `config.model` / `config.thinkingLevel` (**AC-2**).
     - Resolution of `"conversation_default"` (`<Use Conversation default>`) → active conversation's model family / thinking tier (**AC-1**).
     - Available Gemini model families (`Gemini Neon`, `Gemini Carbon` [no `(XHigh)` → fallback `(High)`], `Gemini Helium`, `Gemini Hydrogen`) and thinking suffixes (`low` → `(Low)`, `medium` → `(Medium)`, `high` → `(High)`, `xhigh` → `(XHigh)`).
     - Exact 4-case table for setting (or omitting) `Model` on `invoke_subagent`.
   - Update the `- Model:` bullet in Stages 2, 3, 4, and 5 to reference the resolved Gemini Model & Thinking Level rules above (including omitting `Model` when both resolve to `conversation_default`).
2. **`plugin/skills/sprintforge-validate/SKILL.md`:**
   - Update Step 2 so `story-verifier` and `story-builder` resolve `story.model` and `story.thinkingLevel` against `config.model` / `config.thinkingLevel` (`repo_default` → Repo setting; `conversation_default` → active conversation default; `Gemini Carbon` + `xhigh` → `(High)`).
3. **`plugin/rules/AGENTS.md`:**
   - Update bullet 4 to document honoring both `story.model` and `story.thinkingLevel` (resolving `repo_default` from Repo `config.model` / `config.thinkingLevel`, honoring `conversation_default` by inheriting the active conversation's model / thinking tier, and falling back `(XHigh)` → `(High)` for `Gemini Carbon`).

---

## 4. Test & Verification Plan

### 4.1 Updates & Additions to `tests/sprintforge.test.mjs`
1. **Update existing E2E test assertion:**
   - Where `story1` is created without explicit `model` or `thinkingLevel`, assert `story.model === 'repo_default'` and `story.thinkingLevel === 'repo_default'` (replacing the old default `'high'` assertion), while keeping explicit `thinkingLevel: 'xhigh'`, `'low'`, `'medium'` update assertions and adding `model` update assertions (e.g. `'Gemini Neon'`, `'repo_default'`).
2. **Add new comprehensive test: `'SprintForge Model & Thinking Level settings (AC-1, AC-2, fallback, schema validation, backwards compatibility)'`:**
   - **AC-1 (New Repo Defaults):**
     - Initialize a brand-new temp git repo via `init_or_select_workspace` without specifying `model` or `thinkingLevel`.
     - Assert `board.config.model === 'conversation_default'` and `board.config.thinkingLevel === 'conversation_default'`.
     - Read `.backlog/config.json` directly from disk and assert both fields equal `'conversation_default'`.
     - Assert `board.workspaces[0].model === 'conversation_default'` and `board.workspaces[0].thinkingLevel === 'conversation_default'`.
   - **Dropdown/Schema Exclusion Rules:**
     - Assert `update_project_config` rejects `model: 'repo_default'` and rejects `thinkingLevel: 'repo_default'`.
     - Assert `create_story` rejects `model: 'conversation_default'` and rejects `thinkingLevel: 'conversation_default'`.
   - **AC-2 (Resolution across all combinations via `get_next_queued_story`):**
     - Set Repo `model: 'Gemini Helium'`, `thinkingLevel: 'medium'` via `update_project_config`.
     - Test Story 1 (`model: 'repo_default'`, `thinkingLevel: 'repo_default'`) → `effectiveModel === 'Gemini Helium'`, `effectiveThinkingLevel === 'medium'`, `subagentModel === 'Gemini Helium (Medium)'`.
     - Test Story 2 (`model: 'repo_default'`, `thinkingLevel: 'xhigh'`) → `effectiveModel === 'Gemini Helium'`, `effectiveThinkingLevel === 'xhigh'`, `subagentModel === 'Gemini Helium (XHigh)'`.
     - Test Story 3 (`model: 'Gemini Carbon'`, `thinkingLevel: 'repo_default'`) → `effectiveModel === 'Gemini Carbon'`, `effectiveThinkingLevel === 'medium'`, `subagentModel === 'Gemini Carbon (Medium)'`.
     - Test Story 4 (`model: 'Gemini Carbon'`, `thinkingLevel: 'xhigh'`) → `effectiveModel === 'Gemini Carbon'`, `effectiveThinkingLevel === 'xhigh'`, `xhighFallbackApplied === true`, `subagentModel === 'Gemini Carbon (High)'`.
     - Update Repo to `model: 'conversation_default'`, `thinkingLevel: 'high'` → Story 1 resolves to `effectiveModel === 'conversation_default'`, `effectiveThinkingLevel === 'high'`, `thinkingSuffix === '(High)'`, `subagentModel === undefined`.
     - Update Repo to `model: 'Gemini Hydrogen'`, `thinkingLevel: 'conversation_default'` → Story 1 resolves to `effectiveModel === 'Gemini Hydrogen'`, `effectiveThinkingLevel === 'conversation_default'`, `thinkingSuffix === undefined`, `subagentModel === undefined`.
     - Update Repo to `model: 'conversation_default'`, `thinkingLevel: 'conversation_default'` → Story 1 resolves to `effectiveModel === 'conversation_default'`, `effectiveThinkingLevel === 'conversation_default'`, `thinkingSuffix === undefined`, `subagentModel === undefined`.
   - **Repo Edit persistence (`app_update_workspace`):**
     - Call `app_update_workspace` with `model: 'Gemini Neon'`, `thinkingLevel: 'low'`; verify `.backlog/config.json` and `board.config` reflect the update.
   - **Backwards Compatibility:**
     - Write a legacy `.backlog/config.json` without `model` or `thinkingLevel` and a legacy `.backlog/stories/STORY-099.md` without `model` (with `thinkingLevel: high`).
     - Call `get_board_state` and assert `config.model === 'conversation_default'`, `config.thinkingLevel === 'conversation_default'`, `STORY-099.model === 'repo_default'`, and `STORY-099.thinkingLevel === 'high'`.
   - **UI Bundle Assertions:**
     - Verify `dist/ui/index.html` includes `'<Use Repo default>'`, `'<Use Conversation default>'`, `'Gemini Neon'`, `'Gemini Carbon'`, `'Gemini Helium'`, and `'Gemini Hydrogen'`.

### 4.2 Exact Verification Commands
Run inside `C:\Users\jimsa\source\repos\Antigravity\sprintforge` (on branch `story/story-001-model-setting-for-user-stories-and-repo-le`):
```powershell
npx tsc --noEmit
npm run build
npm test
```
All three must exit with code `0` and zero TypeScript errors, build warnings/errors, or failing tests.

---

## 5. Out-of-Scope Boundaries

The Developer Agent MUST NOT:
- Modify `src/git.ts`, `src/index.ts`, `scripts/build-server.mjs`, `scripts/deploy-plugin.mjs`, `vite.config.ts`, `tsconfig.json`, or `package.json` (version bump & `npm run build:deploy` belong to the Release Agent in Stage 5).
- Manually edit files under `.backlog/` (`.backlog/config.json`, `.backlog/stories/STORY-001.md`, etc.) — SprintForge MCP tools manage `.backlog/`.
- Add non-Gemini models or unrelated provider configuration.
- Change unrelated features (Epics, Sprints, Daily Progress Reports, Artifacts, Git branching/worktrees, or Release workflows).
- Run `npm run deploy` / `npm run build:deploy` before Verification and Release stages.
