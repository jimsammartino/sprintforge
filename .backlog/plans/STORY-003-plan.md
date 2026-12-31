# Execution Plan (Revised — Iteration 2) — STORY-003: Auto-generate dependency-ordered User Stories for an Epic (with Epic-level artifact attachments)

## 1. Goal & Acceptance Criteria Mapping

| Criterion | Implementation Coverage | Verification Method |
| --- | --- | --- |
| **AC-1** | Add `artifacts: StoryArtifact[]` (and `BacklogArtifact` alias) to `Epic` in `src/types.ts`; implement shared artifact parse/add/remove helpers + `getEpic`, `addEpicArtifact`, `removeEpicArtifact`, and `deleteEpic` artifact cleanup in `src/store.ts`; register `add_epic_artifact` and `remove_epic_artifact` MCP tools in `src/server.ts`; expose inline Epic artifact upload, click-to-open, and remove controls on Epic cards in `ui/src/App.tsx` and inside `EditEpicModal` in `ui/src/components/Modals.tsx`. Legacy `.backlog/epics/*.md` files without `artifacts` frontmatter default to `artifacts: []`. | Automated MCP E2E tests in `tests/sprintforge.test.mjs` covering `add_epic_artifact` (`contentBase64`, `contentText`, `sourcePath` inside/outside repo, duplicate path update), `update_epic` preserving existing `artifacts`, `remove_epic_artifact` (managed file deletion, repo file preservation, `deleteFile: false`), `delete_epic` artifact directory cleanup, legacy `EPIC-099.md` backwards compatibility, and UI bundle assertions. |
| **AC-2** | Add a dedicated **Generate Stories** button on each Epic card (alongside existing **✨ Plan Stories with AI**) in `ui/src/App.tsx` opening `GenerateEpicStoriesModal` in `ui/src/components/Modals.tsx` with: Initial Story Status (`draft` default / `ready`), Target Sprint (`(Backlog / None)` default / existing sprints), Dispatch Target (`current_chat` / `background_chat`), and checkbox for completeness & dependency-ordering self-audit (default `true`). | UI bundle assertions in `tests/sprintforge.test.mjs` verifying all labels, controls, and options in `dist/ui/index.html`, plus TypeScript type-check (`npx tsc --noEmit`) and Vite production build (`npm run build`). |
| **AC-3** | Add `buildGenerateEpicStoriesPrompt` in `ui/src/prompts.ts` (reusing `resolveStoryModelConfig` + `formatModelDirective` for Repo Model & Thinking Level), add `plugin/agents/epic-story-generator.md`, and update `plugin/skills/sprintforge-plan/SKILL.md` and `plugin/rules/AGENTS.md` to instruct reviewing the Epic's description, goals, all attached Epic artifacts, repository codebase & markdown docs, and existing `.backlog/` Epics/Sprints/Stories (preventing duplicates). | Automated assertions in `tests/sprintforge.test.mjs` inspecting `dist/ui/index.html`, `plugin/agents/epic-story-generator.md`, `plugin/skills/sprintforge-plan/SKILL.md`, and `plugin/rules/AGENTS.md`. |
| **AC-4** | `epic-story-generator` decomposes the Epic into right-sized, vertical-slice User Stories in strict topological dependency/execution order with clear In-Scope / Out-of-Scope boundaries and objective, testable Acceptance Criteria (plus optional self-audit pass) and returns an ordered structured list; `buildGenerateEpicStoriesPrompt`, `sprintforge-plan/SKILL.md`, and `plugin/rules/AGENTS.md` direct the orchestrator to call `create_story` sequentially in exact order with `epicId`, optional `sprintId`, and chosen `status`, then call `open_board` (`view: "board"`, `selectedEpicId`). | Automated assertions in `tests/sprintforge.test.mjs` verifying dependency-ordering, `create_story`, and `open_board` instructions across prompt bundle, subagent spec, skill, and rules. |
| **AC-5** | Keep the existing **✨ Plan Stories with AI** button and `buildPlanEpicPrompt` interactive workflow intact (enriched with attached Epic artifacts when present); explicitly instruct across `buildGenerateEpicStoriesPrompt`, `epic-story-generator.md`, `sprintforge-plan/SKILL.md`, and `plugin/rules/AGENTS.md` to never queue or auto-execute generated stories. | Automated assertions in `tests/sprintforge.test.mjs` verifying `Plan Stories with AI` remains in `dist/ui/index.html` and non-auto-execution guardrails exist across UI prompt and plugin docs. |
| **AC-6** | Add a dedicated test suite in `tests/sprintforge.test.mjs` covering AC-1 through AC-5, and confirm `npx tsc --noEmit`, `npm run build`, and `npm test` all exit `0`. | Execute `npx tsc --noEmit`, `npm run build`, and `npm test`. |

---

## 2. Documentation & Architecture Compliance

Reviewed repository docs (`README.md`, `plugin/README.md`, `plugin/rules/AGENTS.md`, `plugin/skills/sprintforge-plan/SKILL.md`, `plugin/agents/*.md`, `package.json`, `tsconfig.json`, `scripts/deploy-plugin.mjs`):

- **TypeScript Strictness & ESM Imports (`tsconfig.json`, `package.json`):**
  - `"strict": true`, `"type": "module"`, `"moduleResolution": "Bundler"`, `"include": ["src/**/*", "ui/**/*"]`.
  - Backend files under `src/` use explicit `.js` extensions on relative imports (e.g., `'./types.js'`, `'./models.js'`).
  - UI files under `ui/` use extensionless relative imports (e.g., `'../../src/models'`, `'./artifacts'`).
- **Git-Native `.backlog/` Storage Convention (`src/store.ts`, `plugin/README.md`):**
  - Epics remain human-readable Markdown + YAML frontmatter under `.backlog/epics/EPIC-xxx.md`.
  - Managed artifact copies live under `.backlog/artifacts/<entityId>/` (`.backlog/artifacts/<epicId>/` for Epics, matching `.backlog/artifacts/<storyId>/` for Stories).
  - Omit `artifacts` key from YAML frontmatter when `epic.artifacts.length === 0` (matching `saveStory`) so legacy/clean Epic files stay concise.
- **Antigravity Subagent Architecture (`plugin/agents/*.md`, `plugin/rules/AGENTS.md`):**
  - All subagents use YAML frontmatter with `name`, `description`, `subagent: true`, `mainAgent: false`, and `tools: [...]`.
  - Consistent with `story-planner.md` and `story-artifact-generator.md`, read-only analysis subagents use `tools: [read_file, run_command, search_web]` and return structured output while the main orchestrator executes SprintForge MCP mutations (`create_story`, `open_board`, etc.) and respects the 4-case Repo Model & Thinking Level resolution rule (including `Gemini Carbon` `(XHigh)` → `(High)` fallback).
- **MCP App UI Conventions (`ui/src/App.tsx`, `ui/src/components/Modals.tsx`, `ui/src/styles.css`):**
  - Single-file Vite bundle (`dist/ui/index.html`) must stay well under 10 MB and use existing CSS custom properties (`--sf-*`) for host theme integration.
  - AI chat dispatch actions render inside `{canMessage && (...)}` blocks so sidebar mode degrades gracefully without broken buttons.
  - Artifact file opening uses `handleOpenFile` (`com.google.antigravity/toggle-aux-pane`, `tabType: 'fileView'`, `toFileUri(...)`) with workspace-relative path resolution.
- **Plugin Packaging (`scripts/deploy-plugin.mjs`):**
  - `scripts/deploy-plugin.mjs` recursively copies everything under `plugin/agents/`, `plugin/skills/`, and `plugin/rules/`, so adding `plugin/agents/epic-story-generator.md` requires no deploy script edits.

---

## 3. Concrete File-by-File Plan

### 3.1 `src/types.ts` — Shared Artifact Type & `Epic.artifacts`
1. Keep `export interface StoryArtifact` unchanged and add a semantic alias right below it:
   ```ts
   export type BacklogArtifact = StoryArtifact;
   ```
2. Add `artifacts: StoryArtifact[];` to `export interface Epic`:
   ```ts
   export interface Epic {
     id: string;
     title: string;
     status: EpicStatus;
     priority: Priority;
     description: string;
     goals: string[];
     artifacts: StoryArtifact[];
     createdAt: string;
     updatedAt: string;
     filePath?: string;
   }
   ```

### 3.2 `src/store.ts` — Shared Artifact Helpers & Epic Artifact Storage
1. **Extract module-level `parseArtifacts` helper:**
   - Signature: `function parseArtifacts(raw: unknown, fallbackTimestamp: string): StoryArtifact[]`.
   - Move the existing artifact parsing logic from `listStories` (lines 869–883) into `parseArtifacts`.
   - Returns `[]` cleanly when `raw` is `undefined`, `null`, or not an array (ensuring backwards compatibility with legacy Epic and Story `.md` files).
2. **Generalize `artifactsDir` parameter name:**
   - Rename `private artifactsDir(workspacePath: string, storyId?: string): string` → `private artifactsDir(workspacePath: string, entityId?: string): string` (identical path: `.backlog/artifacts/<entityId>`).
3. **Extract shared artifact add/remove helpers on `BacklogStore` to eliminate duplication:**
   - Define an internal input type `ArtifactAttachInput`:
     ```ts
     type ArtifactAttachInput = {
       name?: string;
       fileName?: string;
       sourcePath?: string;
       contentText?: string;
       contentBase64?: string;
       kind?: ArtifactKind;
       generated?: boolean;
       copyToBacklog?: boolean;
     };
     ```
   - `private attachArtifactToEntity(resolvedWs: string, entityId: string, existingArtifacts: StoryArtifact[], input: ArtifactAttachInput): { artifact: StoryArtifact; resolvedPath: string; artifacts: StoryArtifact[] }`:
     - Exact logic currently in `addStoryArtifact`: `uniqueDestPath` inside `this.artifactsDir(resolvedWs, entityId)`, handling `contentBase64`, `contentText`, and `sourcePath` (with `copyToBacklog` defaulting to `!isInsideWs`, throwing if file missing or if none of the three payloads are provided), storing workspace-relative forward-slash `filePath` when inside workspace, updating existing matching `filePath` (case-insensitive) in place without duplicating, or generating next `ART-N` ID.
   - `private detachArtifactFromEntity(resolvedWs: string, entityId: string, existingArtifacts: StoryArtifact[], artifactId: string, deleteFile: boolean): { removed: StoryArtifact; artifacts: StoryArtifact[]; cleanupManagedFile: () => void }`:
     - Finds `target` by `artifactId` or throws `new Error(\`Artifact not found on ${entityId}: ${artifactId}\`)`.
     - Returns `removed`, filtered `artifacts`, and a `cleanupManagedFile()` closure that only unlinks the file when `deleteFile === true` AND the resolved path resides strictly inside `path.resolve(this.artifactsDir(resolvedWs, entityId))` (`!rel.startsWith('..') && !path.isAbsolute(rel)`), preventing accidental deletion of referenced repository source files.
   - Refactor `addStoryArtifact` and `removeStoryArtifact` to delegate to these two helpers (preserving exact behavior and return signatures; call `updateStory` before `cleanupManagedFile()`).
4. **Update Epic methods in `BacklogStore`:**
   - `listEpics(workspacePath)`: parse `artifacts: parseArtifacts(data.artifacts, String(data.updatedAt ?? nowIso()))`.
   - Add `getEpic(workspacePath: string, id: string): Epic`:
     - Finds epic in `this.listEpics(workspacePath)` or throws `new Error(\`Epic not found: ${id}\`)`.
   - `createEpic(workspacePath, input)`: accept optional `artifacts?: StoryArtifact[]`, initialize `artifacts: input.artifacts ?? []`.
   - `updateEpic(workspacePath, id, patch)`:
     - Use `this.getEpic(workspacePath, id)`.
     - Allow `patch` to include optional `artifacts?: StoryArtifact[]` (`Partial<Pick<Epic, 'title' | 'description' | 'status' | 'priority' | 'goals' | 'artifacts'>>`).
     - Preserve `existing.artifacts` when `patch.artifacts === undefined`.
   - `saveEpic(workspacePath, epic)`:
     - Include `artifacts: epic.artifacts.length > 0 ? epic.artifacts : undefined` in `serializeMarkdownFrontmatter(...)` (exact mirror of `saveStory`).
   - `deleteEpic(workspacePath, id)`:
     - After unlinking `.backlog/epics/${id}.md`, also remove `.backlog/artifacts/${id}/` if present:
       ```ts
       const artDir = this.artifactsDir(workspacePath, id);
       if (fs.existsSync(artDir)) fs.rmSync(artDir, { recursive: true, force: true });
       ```
     - Keep unlinking `epicId` from child stories intact.
   - Add `addEpicArtifact(workspacePath: string, epicId: string, input: ArtifactAttachInput): { artifact: StoryArtifact; resolvedPath: string; epic: Epic }`:
     - Resolves workspace, loads `epic = this.getEpic(resolvedWs, epicId)`, delegates to `attachArtifactToEntity(resolvedWs, epic.id, epic.artifacts, input)`, persists via `this.updateEpic(resolvedWs, epic.id, { artifacts })`, returns `{ artifact, resolvedPath, epic: updatedEpic }`.
   - Add `removeEpicArtifact(workspacePath: string, epicId: string, artifactId: string, deleteFile = true): { removed: StoryArtifact; epic: Epic }`:
     - Resolves workspace, loads `epic = this.getEpic(resolvedWs, epicId)`, delegates to `detachArtifactFromEntity(resolvedWs, epic.id, epic.artifacts, artifactId, deleteFile)`, persists via `this.updateEpic(resolvedWs, epic.id, { artifacts })`, runs `cleanupManagedFile()`, returns `{ removed, epic: updatedEpic }`.

### 3.3 `src/server.ts` — Epic Artifact MCP Tools & Summaries
1. Import `Epic` from `./types.js` and add a concise helper (or inline suffix) to surface Epic artifact counts/paths in `create_epic` and `update_epic` text summaries:
   - Update `create_epic` inputSchema to accept optional `artifacts: z.array(storyArtifactInputSchema).optional()`.
   - Update `update_epic` inputSchema to accept optional `artifacts: z.array(storyArtifactInputSchema).optional()`.
   - When `epic.artifacts.length > 0`, append an `Artifacts:` block listing `(${a.id}) ${a.name}${a.kind ? \` [${a.kind}]\` : ''}: ${a.filePath}` to `create_epic` / `update_epic` text output while keeping the existing first line format unchanged.
2. Register **`add_epic_artifact`** right after `delete_epic`:
   - `title: 'Attach artifact to epic'`
   - `description: 'Attach a reference artifact (specification, wireframe, diagram, flowchart, notes, sample data, email, etc.) to an Epic so planning and story generation workflows can review it. Provide sourcePath, contentText, or contentBase64.'`
   - `inputSchema` (matching `add_story_artifact` `.describe(...)` annotations, referencing `.backlog/artifacts/<epicId>/`):
     - `workspacePath: z.string().optional()`
     - `epicId: z.string().min(1)`
     - `name: z.string().optional().describe('Human-readable display name for the attachment.')`
     - `fileName: z.string().optional().describe('Target file name when saving contentText/contentBase64 or copying.')`
     - `sourcePath: z.string().optional().describe('Path to an existing file (workspace-relative or absolute) to attach.')`
     - `contentText: z.string().optional().describe('UTF-8 text content to save into .backlog/artifacts/<epicId>/ and attach.')`
     - `contentBase64: z.string().optional().describe('Base64-encoded file bytes to save into .backlog/artifacts/<epicId>/ and attach.')`
     - `kind: artifactKindSchema.optional().describe('Artifact category (e.g. process_diagram, ui_wireframe, specification).')`
     - `generated: z.boolean().optional().describe('True when generated by an AI subagent.')`
     - `copyToBacklog: z.boolean().optional().describe('When attaching sourcePath, copy into .backlog/artifacts/<epicId>/ (default true for external files, false for files already in repo).')`
   - Handler calls `store.addEpicArtifact(ws, args.epicId, ...)`, loads `board = store.getBoardState(ws)`, returns text `Attached artifact ${artifact.id} ("${artifact.name}") to ${epic.id} at ${artifact.filePath}.` and `structuredContent: { artifact, resolvedPath, epic, board }`.
3. Register **`remove_epic_artifact`** right after `add_epic_artifact`:
   - `title: 'Remove artifact from epic'`
   - `description: 'Detach an artifact from an Epic and delete its managed copy inside .backlog/artifacts/<epicId>/ if present.'`
   - `inputSchema`:
     - `workspacePath: z.string().optional()`
     - `epicId: z.string().min(1)`
     - `artifactId: z.string().min(1)`
     - `deleteFile: z.boolean().optional().describe('Delete managed file under .backlog/artifacts/<epicId>/ (default true).')`
   - Handler calls `store.removeEpicArtifact(ws, args.epicId, args.artifactId, args.deleteFile !== false)`, loads `board = store.getBoardState(ws)`, returns text `Removed artifact ${removed.id} ("${removed.name}") from ${epic.id}.` and `structuredContent: { removed, epic, board }`.

### 3.4 `ui/src/artifacts.ts` (New Shared UI Utility)
Create a small, focused UI helper module to avoid duplicating file-reading and artifact-display logic across `App.tsx`, `StoryDrawer.tsx`, and `Modals.tsx`:
- `export function readFileAsBase64(file: File): Promise<string>` (moved from `ui/src/App.tsx`).
- `export function resolveArtifactPath(workspacePath: string | undefined, filePath: string): string` (moved from `ui/src/components/StoryDrawer.tsx`).
- `export function formatArtifactKindLabel(kind?: string): string | null` (moved from `ui/src/components/StoryDrawer.tsx`).
- Update `ui/src/components/StoryDrawer.tsx` and `ui/src/App.tsx` to import these helpers from `../artifacts` / `./artifacts`.

### 3.5 `ui/src/prompts.ts` — `buildGenerateEpicStoriesPrompt` & Epic Artifact Enrichment
1. **Update `formatModelDirective` cleanly with optional parameters (100% backwards-compatible):**
   ```ts
   function formatModelDirective(
     resolved: ResolvedStoryModelConfig,
     opts?: { scopeLabel?: string; repoOnly?: boolean }
   ): string
   ```
   - Defaults: `scopeLabel = 'this story'`, `repoOnly = false`.
   - When `repoOnly === true`, `modelSource` uses `formatModelLabel(resolved.effectiveModel)` and `thinkingSource` uses `formatThinkingLabel(resolved.effectiveThinkingLevel)` (avoiding misleading `<Use Repo default>` wording when targeting an Epic), while keeping all 4 Cases (A: both concrete, B: concrete model + `conversation_default` thinking, C: `conversation_default` model + concrete thinking, D: both `conversation_default`, plus `Gemini Carbon` `(XHigh)` → `(High)` fallback) identical.
   - All existing callers (`buildExecuteStoryPrompt`, `buildValidateStoryPrompt`) call `formatModelDirective(resolvedModel)` unchanged.
2. **Add `formatEpicArtifactsSection(epic: Epic): string`:**
   - Returns empty string if `!epic.artifacts || epic.artifacts.length === 0`.
   - Otherwise returns:
     ```text
     Attached Epic Artifacts (MUST be read and reviewed in full):
     - [ART-1] <name> (<kind>): `<filePath>`
     ```
3. **Enhance `buildPlanEpicPrompt(board: BoardState, epic: Epic)` (preserving exact interactive behavior per AC-5):**
   - Include `formatEpicArtifactsSection(epic)` between `Goals:` and the closing interactive instruction so interactive planning also sees attached Epic artifacts without altering its interactive Q&A workflow.
4. **Add `GenerateEpicStoriesOptions` and `buildGenerateEpicStoriesPrompt`:**
   ```ts
   export interface GenerateEpicStoriesOptions {
     initialStatus?: 'draft' | 'ready';
     sprintId?: string;
     dispatchTarget?: ExecutionMode;
     runSelfAudit?: boolean;
   }

   export function buildGenerateEpicStoriesPrompt(
     board: BoardState,
     epic: Epic,
     options: GenerateEpicStoriesOptions = {}
   ): string
   ```
   - Resolves options with defaults: `initialStatus = options.initialStatus ?? 'draft'`, `sprintId = options.sprintId || undefined`, `dispatchTarget = options.dispatchTarget ?? 'current_chat'`, `runSelfAudit = options.runSelfAudit ?? true`.
   - Resolves Repo Model & Thinking Level via `resolveStoryModelConfig({ model: 'repo_default', thinkingLevel: 'repo_default' }, board.config)` and formats directive with `formatModelDirective(resolvedModel, { scopeLabel: 'this Epic story generation', repoOnly: true })`.
   - Looks up target sprint details if `sprintId` is provided (`board.sprints.find((s) => s.id === sprintId)`).
   - Lists any existing stories already assigned to `epic.id` (so the agent sees immediate context in addition to inspecting all `.backlog/` items).
   - Outputs clear, structured orchestrator instructions:
     - Reference `sprintforge-plan` autonomous Epic-to-User-Stories generation workflow for workspace `board.workspacePath`.
     - Include Epic ID, title, status, priority, description, goals, `formatEpicArtifactsSection(epic)` (or explicit `Attached Epic Artifacts: (none)`), Target Sprint, Initial Story Status, Dispatch Mode, Self-Audit setting, and Repo Model & Thinking Level directive.
     - Step 1: Call `get_board_state` (if needed for latest state) and launch subagent via `invoke_subagent` with `TypeName: "epic-story-generator"` and `Role: "Epic Story Generator"`, honoring the Repo Model & Thinking Level directive.
     - Step 2: Pass the Epic details, all attached Epic artifact file paths, workspace path, target initial status, target sprint (if selected), existing backlog context, and `runSelfAudit` setting (`true` / `false`) to `epic-story-generator`.
     - Step 3: Wait for `epic-story-generator` to deeply review all resources (Epic description/goals, all attached Epic artifacts, repository codebase & markdown docs such as `README.md`, `AGENTS.md`, `ARCHITECTURE.md`, design docs, and tests, plus existing `.backlog/` Epics/Sprints/Stories to prevent duplicates), decompose the Epic into right-sized, vertical-slice User Stories in **strict dependency/execution order**, (when `runSelfAudit` is enabled) perform its completeness & dependency-ordering self-audit to catch missed Epic goals, overlaps, or ordering gaps, and return the final ordered story set.
     - Step 4: Automatically create every returned User Story **in exact dependency order** via `create_story` with `workspacePath`, `epicId: "${epic.id}"`, `sprintId` (when selected), `status: "${initialStatus}"`, `priority`, `title`, `description` (with clear In-Scope / Out-of-Scope boundaries and dependency notes), `labels`, `acceptanceCriteria` (objective, testable), and optional `validationCommands`.
     - Step 5: Call `open_board` with `workspacePath`, `view: "board"`, and `selectedEpicId: "${epic.id}"` so the newly created stories appear immediately.
     - Step 6: **Do NOT queue or auto-execute any generated User Stories.** Stop after creating the stories and refreshing the board for developer review.

### 3.6 `ui/src/components/Modals.tsx` — `EditEpicModal` & `GenerateEpicStoriesModal`
1. **Add `EditEpicModal`:**
   - Props:
     - `epic: Epic` (live from `board.epics` so artifact attachments/removals reflect immediately)
     - `workspacePath?: string`
     - `busy?: boolean`
     - `onClose: () => void`
     - `onSave: (patch: { id: string; title: string; status: EpicStatus; priority: Priority; description: string; goals: string[] }) => Promise<void>`
     - `onOpenFile: (filePath: string) => Promise<void>`
     - `onAddArtifactFiles: (epicId: string, files: File[]) => Promise<void>`
     - `onRemoveArtifact: (epicId: string, artifactId: string) => Promise<void>`
   - **Header:** `Edit Epic — ${epic.id}` + close button `✕`.
   - **State Sync Rule:** Initialize local form state (`title`, `status`, `priority`, `description`, `goalsText`) on mount ONLY (relying on the composite `key={`${board.workspacePath ?? ''}:${editingEpic.id}`}` from `App.tsx`, and explicitly **NOT** resetting them in a `useEffect(..., [epic])`) so attaching or removing artifacts while editing an Epic updates `epic.artifacts` live without wiping unsaved form edits.
   - **Defensive Artifacts Reading:** Use `const artifacts = epic.artifacts ?? [];`.
   - **Fields:** Title, Status (`planning`, `active`, `completed`, `archived`), Priority (`low`, `medium`, `high`, `critical`), Description, Goals (one per line), and an **Artifacts (`artifacts.length`)** section with:
     - Hidden `<input ref={fileInputRef} type="file" multiple style={{ display: 'none' }} />` whose `onChange` snapshots the live `FileList` first, then resets `e.target.value = ''`:
       ```ts
       const files = e.target.files ? Array.from(e.target.files) : [];
       e.target.value = '';
       if (files.length === 0) return;
       await onAddArtifactFiles(epic.id, files);
       ```
     - `+ Attach File` button (`disabled={busy}`).
     - Click-to-open artifact links (`📎 ${art.name}` → `onOpenFile(resolveArtifactPath(workspacePath, art.filePath))`), optional kind pill (`formatArtifactKindLabel`), path hint, and `Remove` button (`disabled={busy}`).
   - **Footer:** `Cancel` and `Save Changes` (`disabled={busy || !title.trim()}`).
2. **Add `GenerateEpicStoriesModal`:**
   - Props:
     - `epic: Epic`
     - `sprints: Sprint[]`
     - `repoConfig?: ProjectConfig`
     - `busy?: boolean`
     - `onClose: () => void`
     - `onGenerate: (options: { initialStatus: 'draft' | 'ready'; sprintId?: string; dispatchTarget: ExecutionMode; runSelfAudit: boolean }) => Promise<void>`
   - **Defensive Artifacts Reading:** Use `const artifacts = epic.artifacts ?? [];`.
   - **Header:** `Generate Stories — ${epic.id}` + close button `✕`.
   - **Context summary panel (`.sf-epic-summary-box`) inside modal body:**
     - Shows Epic title, goals count, and attached artifacts count (`artifacts.length`), listing attached artifact filenames if any.
   - **Form controls (matching AC-2 exactly):**
     - **Initial Story Status** (`<select>`, default `'draft'`):
       - `draft` — `draft (recommended for review)`
       - `ready` — `ready`
     - **Target Sprint** (`<select>`, default `''`):
       - `""` — `(Backlog / None)`
       - Every sprint in `sprints`: `${sp.id}: ${sp.name}`
     - **Dispatch Target** (`<select>`, default `'current_chat'`):
       - `current_chat` — `Current Chat`
       - `background_chat` — `Background Chat`
     - **Pre-Creation Audit Toggle** (`<label className="sf-checkbox-row">`, default `true`):
       - Checkbox + `Run completeness & dependency-ordering self-audit before creating stories`
     - Subtle `.sf-field-hint` safely guarding optional `repoConfig` via `formatModelLabel(repoConfig?.model ?? 'conversation_default')` and `formatThinkingLabel(repoConfig?.thinkingLevel ?? 'conversation_default')`, and stating that generated stories are created for review and will not be auto-executed.
   - **Footer:** `Cancel` and primary button `⚡ Generate Stories` (disabled while `busy`).

### 3.7 `ui/src/App.tsx` — Epics UI Artifacts, Edit Epic & Generate Stories Actions
1. **Import updates:**
   - Import `readFileAsBase64`, `resolveArtifactPath`, `formatArtifactKindLabel` from `./artifacts`.
   - Import `EditEpicModal`, `GenerateEpicStoriesModal` from `./components/Modals`.
   - Import `buildGenerateEpicStoriesPrompt` from `./prompts`.
2. **State, Refs & Workspace-Switch Cleanup:**
   - Add `const [editingEpicId, setEditingEpicId] = useState<string | null>(null);`
   - Add `const [generateStoriesEpicId, setGenerateStoriesEpicId] = useState<string | null>(null);`
   - Add `const epicFileInputRef = useRef<HTMLInputElement | null>(null);`
   - Add `const pendingArtifactEpicIdRef = useRef<string | null>(null);`
   - Clear `setEditingEpicId(null)` and `setGenerateStoriesEpicId(null)` inside **both**:
     1. `resetRepoScopedUi()`
     2. The `prevPath && nextPath !== prevPath` branch inside `createdApp.ontoolresult` (so external workspace switches via `open_board` never leave an Epic modal bound to a different repo's epic ID).
   - Derive `editingEpic` and `generateStoriesEpic` via `useMemo` from `board.epics` by ID so artifact mutations always update open modals live.
3. **Epic Artifact Handlers:**
   - `handleAddEpicArtifactFiles(epicId: string, files: File[])`: loops over selected files, encodes via `readFileAsBase64(file)`, calls `add_epic_artifact` MCP tool with `{ workspacePath: board.workspacePath, epicId, name: file.name, fileName: file.name, contentBase64 }`, and shows a toast summary (`Attached N artifact(s) to ${epicId}.`).
   - `handleRemoveEpicArtifact(epicId: string, artifactId: string)`: calls `remove_epic_artifact` MCP tool with `{ workspacePath: board.workspacePath, epicId, artifactId }` and shows toast (`Removed artifact ${artifactId} from ${epicId}.`).
4. **Epics View (`view === 'epics'`) Enhancements:**
   - Render a single hidden `<input ref={epicFileInputRef} type="file" multiple style={{ display: 'none' }} />` whose `onChange` snapshots the live `FileList` **before** clearing `e.target.value` and clears the pending ref before awaiting:
     ```ts
     const files = e.target.files ? Array.from(e.target.files) : [];
     const targetEpicId = pendingArtifactEpicIdRef.current;
     pendingArtifactEpicIdRef.current = null;
     e.target.value = '';
     if (!targetEpicId || files.length === 0) return;
     await handleAddEpicArtifactFiles(targetEpicId, files);
     ```
   - On each Epic card (`.sf-panel`):
     - Action buttons row:
       - `{canMessage && (`:
         - **`⚡ Generate Stories`** button (`className="sf-btn primary sm"`, opens `GenerateEpicStoriesModal` by calling `setGenerateStoriesEpicId(epic.id)`).
         - **`✨ Plan Stories with AI`** button (`className="sf-btn sm"`, keeps existing `void dispatchMessage(buildPlanEpicPrompt(board, epic), 'current')` behavior intact!).
       - `)}`
       - **`Edit`** button (`className="sf-btn sm"`, calls `setEditingEpicId(epic.id)`).
       - **`View Stories (${childStories.length})`** (unchanged).
       - **`.md`** button (unchanged).
       - **`✕`** delete button (also clears `editingEpicId`/`generateStoriesEpicId` if matching deleted `epic.id`).
     - Render Epic **Goals** concisely if `epic.goals.length > 0`.
     - Render an inline **Epic Artifacts** section (`.sf-epic-artifacts`) on every Epic card:
       - Use `const epicArtifacts = epic.artifacts ?? [];`.
       - Header row: `Artifacts (${epicArtifacts.length})` + `+ Attach File` button (`disabled={busy}`, `onClick={() => { pendingArtifactEpicIdRef.current = epic.id; epicFileInputRef.current?.click(); }}`).
       - If `epicArtifacts.length > 0`, render each artifact using `.sf-artifact-row` with click-to-open `.sf-link` (`📎 ${art.name}` → `handleOpenFile(resolveArtifactPath(board.workspacePath, art.filePath))`), optional kind pill (`formatArtifactKindLabel`), path preview, and `Remove` button (`disabled={busy}`, calling `handleRemoveEpicArtifact(epic.id, art.id)`).
       - If empty, render a compact muted hint (`No reference artifacts attached yet. Attach specs, wireframes, diagrams, or notes.`).
5. **Render New Modals with Composite Keys:**
   - `{editingEpic && (<EditEpicModal key={`${board.workspacePath ?? ''}:${editingEpic.id}`} ... />)}`:
     - `onSave` calls `const res = await callTool('update_epic', { workspacePath: board.workspacePath, ...patch });` and closes ONLY when truthy: `if (res) { setEditingEpicId(null); showToast(\`Saved ${patch.id}.\`); }`.
     - Wired to `handleOpenFile`, `handleAddEpicArtifactFiles`, and `handleRemoveEpicArtifact`.
   - `{generateStoriesEpic && (<GenerateEpicStoriesModal key={`${board.workspacePath ?? ''}:${generateStoriesEpic.id}`} ... />)}`:
     - `onGenerate` builds prompt via `buildGenerateEpicStoriesPrompt(board, generateStoriesEpic, options)`, dispatches via `dispatchMessage(prompt, options.dispatchTarget === 'background_chat' ? 'new' : 'current')`, and closes `setGenerateStoriesEpicId(null)` (NO `queue_story` or execution calls!).

### 3.8 `ui/src/styles.css` — Minimal Styling for Epic Artifacts & Goals
Add lightweight, theme-variable-based styles at the end of `ui/src/styles.css`:
- `.sf-epic-artifacts`: top margin/border separator inside `.sf-panel` with subtle spacing for the header row and compact artifact rows.
- `.sf-epic-artifacts-head`: flex row (`justify-content: space-between; align-items: center; margin-bottom: 6px;`).
- `.sf-epic-goals`: compact bullet list (`margin: 4px 0 6px; padding-left: 18px; color: var(--sf-text-2); font-size: 11.5px;`).
- `.sf-epic-summary-box`: compact context panel inside `GenerateEpicStoriesModal` showing the target Epic title, goals count, and attached artifacts.

### 3.9 `plugin/agents/epic-story-generator.md` (New Subagent)
Create `plugin/agents/epic-story-generator.md` matching the exact Antigravity subagent frontmatter convention of `plugin/agents/story-planner.md`:
```yaml
---
name: epic-story-generator
description: >-
  Autonomous Epic-to-User-Stories Generator Agent for SprintForge. Performs a
  deep review of an Epic's description, goals, attached Epic artifacts,
  repository codebase & markdown documentation, and existing .backlog/ items to
  decompose the Epic into right-sized, dependency-ordered User Stories with
  clear scope boundaries and objective, testable Acceptance Criteria.
subagent: true
mainAgent: false
tools: [read_file, run_command, search_web]
---
```
Define its complete, deterministic workflow:
1. **Read-Only Analysis Role:** Never edit production source files or `.backlog/` files directly; produce the verified, ordered User Story breakdown for the orchestrator to persist via `create_story`. Never queue or auto-execute stories.
2. **Step 1 — Deep Resource Review:**
   - Read the target Epic file (`.backlog/epics/<EPIC-ID>.md`) in full (title, description, goals, status, priority, and `artifacts` list).
   - Read **every attached Epic artifact** listed on the Epic (specs, wireframes, diagrams, flowcharts, notes, sample data, emails, images/PDFs under `.backlog/artifacts/<EPIC-ID>/` or workspace paths) using `read_file`. Treat attached Epic artifacts as authoritative requirements.
   - Read repository markdown documentation (`README.md`, `AGENTS.md`, `ARCHITECTURE.md`, `CONTRIBUTING.md`, `design/*.md`, etc.) and inspect existing source code, architecture boundaries, and automated test suites so stories reference real file paths, modules, and conventions.
   - Inspect all existing `.backlog/epics/`, `.backlog/sprints/`, and `.backlog/stories/` files to understand already-delivered, in-progress, or planned work and **strictly prevent duplicate or overlapping stories**.
3. **Step 2 — Deep Decomposition & Strict Dependency Ordering:**
   - Identify every distinct capability/task required to fulfill all Epic goals and artifact specifications.
   - Group tasks into right-sized, vertical-slice User Stories (each implementable and verifiable in a single focused pipeline run — neither bloated monoliths nor trivial micro-tasks).
   - Sequence stories in **strict topological dependency/execution order** (foundational types/schemas/storage/core APIs first → dependent backend/services/UI/workflows next → integration/polish last; zero circular or forward dependencies).
   - For each story, write:
     - Crisp `title`
     - Structured `description` containing **Context**, **In Scope**, **Out of Scope**, and **Dependencies** (explicitly naming prior proposed or existing story titles/IDs it builds on)
     - `priority` (`low` | `medium` | `high` | `critical`)
     - Optional `points` and `labels`
     - **Objective, testable `acceptanceCriteria`** (verifiable via code inspection, automated tests, or observable behavior)
     - Optional `validationCommands` if specific checks are appropriate
4. **Step 3 — Optional Completeness & Dependency-Ordering Self-Audit (`runSelfAudit`):**
   - **When `runSelfAudit` is `true` (default):** Before finalizing output, audit the proposed story set across 4 explicit checks and refine until clean:
     1. **Goal & Artifact Coverage:** Every Epic goal and material requirement from attached Epic artifacts is covered by at least one story (or explicitly noted as already satisfied by an existing `.backlog/` story).
     2. **De-duplication & Non-Overlap:** Zero duplication against existing `.backlog/` stories and zero conflicting scope overlap between proposed stories.
     3. **Strict Dependency Order:** Every story depends only on existing code or strictly earlier stories in the ordered list (no forward references or ordering gaps).
     4. **Story Quality & Sizing:** Every story is right-sized, has explicit scope boundaries, and has objective, testable Acceptance Criteria.
   - **When `runSelfAudit` is `false`:** Skip Step 3 completely and report `Self-Audit: skipped (disabled)` in the output.
5. **Step 4 — Structured Output Format:**
   - Output:
     1. **Resource Review Summary** (Epic artifacts, docs, codebase areas, and existing `.backlog/` stories reviewed)
     2. **Self-Audit Results** (when `runSelfAudit: true`: findings caught & fixed or confirmation of 0 gaps; when `runSelfAudit: false`: `Self-Audit: skipped (disabled)`)
     3. **Dependency Order Overview** (numbered table mapping Order → Title → Depends On → Epic Goals Covered)
     4. **Ordered Stories JSON Block** (fenced ` ```json ` array of story objects in exact execution order, ready for sequential `create_story` calls: `{ order, title, priority, points?, labels, dependsOn, description, acceptanceCriteria, validationCommands? }`).

### 3.10 `plugin/skills/sprintforge-plan/SKILL.md` — Epic Artifacts & Autonomous Story Generation Workflow
1. Keep existing interactive planning steps (Steps 1–4) intact so existing "Plan Stories with AI" behavior is completely preserved.
2. In Step 1 & Step 3, document Epic-level artifacts (`add_epic_artifact` / `remove_epic_artifact`, persisted under `.backlog/artifacts/<epicId>/` and `.backlog/epics/<epicId>.md`) and note that interactive Epic planning should inspect all attached `epic.artifacts`.
3. Add a dedicated section **`## Autonomous Epic-to-User-Stories Generation ("Generate Stories")`**:
   - **Honor Repo Model & Thinking Level:** Resolve `board.config.model` and `board.config.thinkingLevel` using the 4-case `Model` rule on `invoke_subagent` (honoring `conversation_default` and `Gemini Carbon` `(XHigh)` → `(High)` fallback).
   - **Step 1 — Inspect Backlog & Epic:** Call `get_board_state` to confirm the target Epic, its `artifacts`, target Sprint (if any), and existing Epics/Sprints/Stories.
   - **Step 2 — Launch `epic-story-generator` Subagent:** Call `invoke_subagent` with `TypeName: "epic-story-generator"`, passing the Epic details, all attached `epic.artifacts` paths, workspace path, existing backlog context, `initialStatus` (`draft` default or `ready`), optional `sprintId`, and `runSelfAudit` (default `true`). Instruct the subagent to review the Epic's description, goals, all attached Epic artifacts, repository codebase & markdown docs, and existing `.backlog/` stories (to prevent duplicates), decompose the work into right-sized vertical-slice User Stories in **strict dependency/execution order** with clear scope boundaries and objective, testable Acceptance Criteria, and run the optional completeness & ordering self-audit when enabled. Wait for completion.
   - **Step 3 — Create Stories Sequentially in Dependency Order:** Iterate through the returned ordered stories **in exact sequence** and call `create_story` for each with `epicId`, optional `sprintId`, chosen `status`, `priority`, `title`, `description` (with scope boundaries & dependency notes), `labels`, `acceptanceCriteria`, and optional `validationCommands`.
   - **Step 4 — Refresh Board & Stop (Do Not Auto-Execute):** Call `open_board` (`view: "board"`, `selectedEpicId: "<epicId>"`) and present a concise summary of created stories in dependency order. **Never queue or auto-execute generated stories** — leave them for developer review.

### 3.11 `plugin/rules/AGENTS.md` — Sync Epic Artifact Tools & Generation Rules
1. Add `add_epic_artifact` and `remove_epic_artifact` to the `.backlog/` MCP tool synchronization list.
2. Expand the artifacts rule to cover **both** Story artifacts (`story.artifacts`) and Epic artifacts (`epic.artifacts`) so attached Epic artifacts are always passed when planning or auto-generating stories for an Epic.
3. Add a dedicated rule bullet for autonomous Epic story generation:
   - When asked to auto-generate User Stories for an Epic (e.g., via "Generate Stories"), honor the Repo's `config.model` and `config.thinkingLevel` settings (including `conversation_default` and `Gemini Carbon` `(XHigh)` → `(High)` fallback), launch `epic-story-generator` via `invoke_subagent` with the Epic's description, goals, all attached `epic.artifacts`, repository docs/codebase context, and existing `.backlog/` stories (to prevent duplicates), create every returned story sequentially in strict dependency/execution order via `create_story` assigned to `epicId` (with optional `sprintId` and chosen `status`), call `open_board`, and **never auto-execute** generated stories.

---

## 4. Test & Verification Plan

### 4.1 Automated Tests in `tests/sprintforge.test.mjs`
Add a new dedicated test block:
`test('SprintForge Epic artifacts & auto-generate dependency-ordered User Stories (AC-1 through AC-6)', async () => { ... })`

1. **UI Bundle Assertions (`dist/ui/index.html`):**
   - Assert presence of Epic artifacts UI & modals: `'Edit Epic'`, `'+ Attach File'`, `'add_epic_artifact'`, `'remove_epic_artifact'`.
   - Assert presence of Generate Stories UI & options (AC-2): `'Generate Stories'`, `'Initial Story Status'`, `'Target Sprint'`, `'(Backlog / None)'`, `'Dispatch Target'`, `'Current Chat'`, `'Background Chat'`, `'Run completeness & dependency-ordering self-audit before creating stories'`.
   - Assert presence of generation prompt directives (AC-3, AC-4, AC-5): `'epic-story-generator'`, `'strict dependency/execution order'`, `'Do NOT queue or auto-execute'`.
   - Assert existing interactive planning button remains intact (AC-5): `'Plan Stories with AI'`.
2. **Plugin Agent, Skill, and Rule Sync Assertions:**
   - Read `plugin/agents/epic-story-generator.md`: assert `name: epic-story-generator`, `subagent: true`, `mainAgent: false`, Epic artifacts review, repository docs/codebase review, existing `.backlog/` duplicate prevention, strict dependency order, self-audit (including `Self-Audit: skipped (disabled)`), and no auto-execution.
   - Read `plugin/skills/sprintforge-plan/SKILL.md`: assert `add_epic_artifact`, `remove_epic_artifact`, `epic-story-generator`, `create_story`, `open_board`, Repo Model/Thinking Level guidance, Epic artifacts/codebase/docs/duplicate-prevention review, and never auto-executing generated stories.
   - Read `plugin/rules/AGENTS.md`: assert `add_epic_artifact`, `remove_epic_artifact`, `epic.artifacts`, `epic-story-generator`, and never auto-executing generated stories.
3. **MCP Server E2E Tests for Epic Artifacts & Legacy Compatibility (AC-1):**
   - Verify `listTools()` includes `add_epic_artifact` and `remove_epic_artifact`.
   - Initialize temp git repo workspace, create `EPIC-001` (`create_epic`), verify `epic.artifacts` is `[]` and `.backlog/epics/EPIC-001.md` does not contain an empty `artifacts:` clutter key.
   - Attach base64 file via `add_epic_artifact` (`kind: 'specification'`): verify `ART-1`, managed file exists under `.backlog/artifacts/EPIC-001/`, YAML frontmatter in `.backlog/epics/EPIC-001.md` persists `artifacts`, and `get_board_state` returns it.
   - Attach UTF-8 text via `add_epic_artifact` (`contentText`, `kind: 'diagram'`): verify `ART-2` created under `.backlog/artifacts/EPIC-001/`.
   - **Preserve artifacts on `update_epic`:** Call `update_epic` on `EPIC-001` (updating `title` and `description` WITHOUT passing `artifacts`), and assert existing `epic.artifacts` (`ART-1`, `ART-2`) are preserved in both the structured response AND `.backlog/epics/EPIC-001.md` YAML frontmatter on disk.
   - Attach existing repo file (`sourcePath: 'README.md'`, default `copyToBacklog: false` for in-repo file): verify `ART-3` links to `README.md` without duplicating it into `.backlog/artifacts/EPIC-001/`.
   - Attach external temp file via `sourcePath`: verify it IS copied into `.backlog/artifacts/EPIC-001/` as `ART-4`.
   - Re-attach same `filePath` (`README.md`) with updated `name`: verify metadata updates in place without creating `ART-5`.
   - Remove managed `ART-1` via `remove_epic_artifact`: verify detached from `epic.artifacts` AND managed file deleted from `.backlog/artifacts/EPIC-001/`.
   - Remove repo-linked `ART-3` (`README.md`) via `remove_epic_artifact`: verify detached from `epic.artifacts` AND `README.md` still exists in repo root!
   - Remove managed `ART-2` with `deleteFile: false`: verify detached from `epic.artifacts` while file stays on disk.
   - Error checks: `add_epic_artifact` with unknown `epicId` or missing content payload fails cleanly; `remove_epic_artifact` with unknown `artifactId` fails cleanly.
   - **Legacy Backwards Compatibility:** Write a legacy `.backlog/epics/EPIC-099.md` file lacking any `artifacts` key; call `get_board_state`, verify `EPIC-099` loads with `artifacts: []`, then call `add_epic_artifact` on `EPIC-099` and verify it attaches cleanly as `ART-1`.
   - **Delete Epic Cleanup:** Create a child story linked to `EPIC-001`, call `delete_epic` on `EPIC-001`, verify `.backlog/epics/EPIC-001.md` is removed, `.backlog/artifacts/EPIC-001/` directory is deleted, and child story's `epicId` is cleared.

### 4.2 Exact Verification Commands
Run all three commands in repository root (`C:\Users\jimsa\source\repos\Antigravity\sprintforge`):
1. `npx tsc --noEmit`
2. `npm run build`
3. `npm test`

---

## 5. Out-of-Scope Boundaries

The Developer Agent **must NOT**:
- Remove, rename, or alter the interactive Q&A behavior of the existing **✨ Plan Stories with AI** button or `buildPlanEpicPrompt` (other than appending attached Epic artifacts when present).
- Auto-queue or auto-execute generated User Stories (generation must stop after `create_story` calls and `open_board` refresh).
- Modify `sprintforge-execute` pipeline semantics, `story-planner`, `story-developer`, `story-verifier`, `story-builder`, `story-releaser`, or `story-artifact-generator` agents.
- Modify `src/git.ts`, `src/strategies.ts`, `src/models.ts`, `scripts/build-server.mjs`, `scripts/deploy-plugin.mjs`, `plugin/plugin.json`, or `package.json`.
- Deploy or run `npm run deploy` / `npm run build:deploy` during implementation (leave deployment to the Release Agent).
- Perform unrelated refactors or modify existing test cases outside adding STORY-003 coverage.
