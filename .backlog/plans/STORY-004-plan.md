# Execution Plan — STORY-004: Allow users to build a list of Depends On User Stories in the User Story UI (Revised)

## 1. Goal & Acceptance Criteria Mapping

Implement full end-to-end **Depends On User Stories** and **Depended On By User Stories** support across SprintForge's shared data model, `.backlog/` Markdown persistence, MCP server tools, interactive React MCP App UI, and AI story-generation/execution workflows.

| Criterion | How It Is Satisfied | Verification |
| :--- | :--- | :--- |
| **AC-1:** The UI for editing a User Story has a Depends On User Stories list. | `StoryDrawer.tsx` renders a dedicated **Depends On User Stories** section (via reusable `DependsOnSection.tsx`) displaying all `dependsOn` stories with ID, clickable title, completion status badge, and empty state. `CreateStoryModal` also includes the same picker for defining dependencies at story creation time. | Built UI bundle (`dist/ui/index.html`) assertions + `npx tsc --noEmit` + `npm run build`. |
| **AC-2:** The Depends On User Stories list allows users to add and remove User Stories to and from the list. | `DependsOnSection.tsx` provides a **`+ Add`** button directly above the list to add dependencies and a **`Remove`** button on each dependency row to remove them. Changes are persisted in `.backlog/stories/STORY-xxx.md` YAML frontmatter via `update_story` (`dependsOn`) on Save. | MCP E2E CRUD tests (`create_story` / `update_story` with `dependsOn`, YAML persistence, removal, legacy compatibility) + UI bundle assertions. |
| **AC-3:** The Depends On User Story Add UI allows users to type part of a User Story name and the UI shows suggested User Stories from which to choose that match that partial name or description. | Clicking **`+ Add`** opens an inline typeahead search box backed by `filterDependencyCandidates` (`src/dependencies.ts`), performing case-insensitive partial matching against story **title (name)**, **description**, and **ID**, ranking ID/title matches ahead of description-only matches, excluding self / already-added / cycle-creating stories, and displaying each suggestion's ID, title, status pill, and description preview for 1-click selection. | Shared helper logic verified via TypeScript compilation, UI bundle assertions for search input/placeholder/suggestions/filtering, and cycle-rejection backend tests. |
| **AC-4:** Attempting to process a User Story that has one or more Depends On User Stories defined either fails to process if the depended on user stories are not successfully completed and a Toast-like alert appears in the UI and remains until cleared. | **UI layer (`App.tsx`, `StoryDrawer.tsx`, `styles.css`):** Every processing trigger (Board `▶ Run`, Queue `▶ Chat` / `⚡ Bg` / `▶ Run Next in Chat` / `⚡ Dispatch Next to Background` / `▶▶ Run Full Queue Sequentially`, Drawer `▶ Run Pipeline in Chat` / `⚡ Run in Background` / `Create Branch`) checks `getUnmetDependencies` (using the deduplicated union of persisted and unsaved `dependsOn` in `StoryDrawer`). If any dependency is missing or `status !== 'done'`, processing is blocked (no AI dispatch, no `in_progress` transition, no branch creation) and a dedicated **persistent, dismissible toast-like alert** (`role="alert"`, `.sf-alert-toast`, **no `setTimeout`**) appears listing the blocked story and each unmet dependency (ID, title, status) and stays visible until the user explicitly clicks its **Dismiss / Clear** button. Additionally, `callTool` in `App.tsx` intercepts any backend `isError` carrying `structuredContent.unmetDependencies` and shows the same persistent alert.<br>**Backend layer (`src/store.ts`, `src/server.ts`):** `prepare_story_git` refuses to create/switch branches and returns `isError: true` with `unmetDependencies` when any dependency is not `done`; `get_next_queued_story` skips queued stories with unmet dependencies (or returns `story: null` with `blockedByDependencies` when all queued stories are blocked). | MCP E2E tests for `prepare_story_git` rejection & recovery once dependency becomes `done`, `get_next_queued_story` skipping/blocking behavior, and UI bundle assertions for persistent alert & dismiss button. |
| **AC-5:** Retrofit the Depends On User Stories functionality into the generative features such as those added in STORY-003. | Retrofits `buildGenerateEpicStoriesPrompt`, `buildPlanEpicPrompt`, `buildPlanSprintPrompt`, `buildRefineStoryPrompt`, `buildGenerateArtifactPrompt`, `buildValidateStoryPrompt`, `buildExecuteStoryPrompt`, `buildRunQueuePrompt` (`ui/src/prompts.ts`), `plugin/agents/epic-story-generator.md`, `plugin/skills/sprintforge-plan/SKILL.md`, `plugin/skills/sprintforge-execute/SKILL.md`, and `plugin/rules/AGENTS.md` so generated stories map prior generated story `order`/titles and existing `STORY-xxx` IDs into real `STORY-xxx` IDs passed to `create_story({ ..., dependsOn: [...] })`, artifact/validation prompts include dependency context, and execution workflows enforce dependency completion. | UI bundle prompt assertions + plugin agent/skill/rule file assertions in `tests/sprintforge.test.mjs`. |
| **Additional Story Description Requirements:** Depended On By read-only list + clickable navigation + Save Changes dialog. | `StoryDrawer.tsx` includes a read-only **Depended On By User Stories** section computed via `getDependedOnByStories`. Clicking any story title in **Depended On By** (or **Depends On**) checks `hasUnsavedChanges` across all editable drawer fields; if clean it opens that story directly, and if dirty it shows a **Save Changes** modal dialog offering **Cancel**, **Discard & Open**, and **Save & Open** (persisting first and navigating only if save succeeds). | UI bundle assertions for `Depended On By User Stories`, `Save Changes`, `Discard & Open`, `Save & Open` + TypeScript strict checks. |

---

## 2. Documentation & Architecture Compliance

Checklist derived from `README.md`, `tsconfig.json`, `package.json`, `vite.config.ts`, `scripts/build-server.mjs`, `plugin/README.md`, and `plugin/rules/AGENTS.md`:

- **TypeScript Strictness (`tsconfig.json`):** `strict: true`, `target: ES2022`, `module: ESNext`, `moduleResolution: Bundler`, `jsx: react-jsx`. Zero TypeScript errors under `npx tsc --noEmit`.
- **Shared Module Portability (`src/dependencies.ts`):** Must contain **only pure TypeScript** with **zero Node-only imports** (`node:fs`, `node:path`, etc.) so both the Node server bundle (`esbuild` via `src/index.ts`) and browser UI single-file bundle (`vite` via `ui/index.html`) can import it cleanly — matching `src/models.ts` and `src/strategies.ts`.
- **Import Path Conventions:**
  - Files under `src/` use explicit `.js` extension on relative imports (e.g., `import { ... } from './dependencies.js';`).
  - Files under `ui/src/` omit `.js` on relative imports into `src/` (e.g., `import { ... } from '../../src/dependencies';` or `'../../../src/dependencies'`).
- **Git-Native `.backlog/` Storage & Backwards Compatibility:**
  - Persist `dependsOn` in `.backlog/stories/STORY-xxx.md` YAML frontmatter **only when non-empty** (`dependsOn: story.dependsOn.length > 0 ? story.dependsOn : undefined`), mirroring `artifacts` so legacy/clean stories remain uncluttered.
  - Legacy story `.md` files without a `dependsOn` frontmatter key must load seamlessly with `dependsOn: []`.
- **MCP Tool Consistency & Schema Validation:**
  - Keep `.backlog/` synchronized exclusively via MCP tools (`create_story`, `update_story`, `delete_story`, `prepare_story_git`, `get_next_queued_story`, `open_board`).
  - Return updated `board` in `structuredContent` on mutations so the React UI stays synchronized.
- **Single-File UI Bundle Size:** `dist/ui/index.html` must stay well under the 10 MB limit verified in `tests/sprintforge.test.mjs`, using existing CSS custom properties (`--sf-*`) in `ui/src/styles.css`.
- **Plugin Documentation Synchronization:** Keep `plugin/agents/epic-story-generator.md`, `plugin/skills/sprintforge-plan/SKILL.md`, `plugin/skills/sprintforge-execute/SKILL.md`, and `plugin/rules/AGENTS.md` strictly aligned with the new `dependsOn` MCP parameter and dependency-gating behavior.
- **Non-Auto-Execution Guardrail (STORY-003):** Autonomous Epic story generation must continue to **never queue or auto-execute** generated User Stories.

---

## 3. Concrete File-by-File Plan

### 3.1 `src/types.ts` (Modify)
1. Add `dependsOn: string[];` to the `Story` interface (next to `labels`, `acceptanceCriteria`, `validationCommands`, `artifacts`).
2. Export `UnmetDependency`:
   ```ts
   export interface UnmetDependency {
     id: string;
     title?: string;
     status: StoryStatus | 'missing';
   }
   ```

### 3.2 `src/dependencies.ts` (Create — Pure Shared Helper Module)
Create a pure, browser- and Node-compatible module importing only types from `./types.js` and exporting:
1. `normalizeDependsOn(input: unknown): string[]`
   - Accepts unknown/array input, keeps non-empty trimmed strings, and deduplicates while preserving order.
2. `detectDependencyCycle(storyId: string, proposedDependsOn: ReadonlyArray<string>, allStories: ReadonlyArray<Pick<Story, 'id' | 'dependsOn'>>): string[] | null`
   - Checks if setting `storyId`'s `dependsOn` to `proposedDependsOn` introduces a cycle involving `storyId` (handles self-dependency `[storyId, storyId]`, direct 2-cycles `A -> B -> A`, and arbitrary transitive cycles `A -> B -> C -> A`).
   - Uses DFS/BFS with a `visited` set over `allStories` (ignoring `storyId`'s old outgoing edges and starting from each `depId` in `proposedDependsOn`) so even corrupted pre-existing cycles never cause infinite loops. Returns the cycle path array (e.g. `['STORY-001', 'STORY-002', 'STORY-001']`) or `null`.
3. `wouldCreateDependencyCycle(storyId: string, candidateDepId: string, allStories: ReadonlyArray<Pick<Story, 'id' | 'dependsOn'>>): boolean`
   - Convenience wrapper: returns `detectDependencyCycle(storyId, [candidateDepId], allStories) !== null`.
4. `getUnmetDependencies(story: Pick<Story, 'id' | 'dependsOn'>, allStories: ReadonlyArray<Pick<Story, 'id' | 'title' | 'status'>>): UnmetDependency[]`
   - Maps `allStories` by `id`. For each `depId` in `normalizeDependsOn(story.dependsOn)`:
     - If not found in `allStories`: pushes `{ id: depId, status: 'missing' }`.
     - Else if `dep.status !== 'done'`: pushes `{ id: dep.id, title: dep.title, status: dep.status }`.
5. `canProcessStory(story: Pick<Story, 'id' | 'dependsOn'>, allStories: ReadonlyArray<Pick<Story, 'id' | 'title' | 'status'>>): { ok: boolean; unmet: UnmetDependency[] }`
   - Computes `unmet = getUnmetDependencies(story, allStories)` and returns `{ ok: unmet.length === 0, unmet }`.
6. `formatUnmetDependencyItem(dep: UnmetDependency): string`
   - Formats a single unmet dependency cleanly: `dep.title ? `${dep.id}: ${dep.title} (${dep.status.replace('_', ' ')})` : `${dep.id} (${dep.status})``.
7. `formatUnmetDependenciesMessage(story: Pick<Story, 'id' | 'title'>, unmet: ReadonlyArray<UnmetDependency>): string`
   - Produces a consistent, actionable message used by both MCP server errors and the UI persistent alert:
     `Cannot process ${story.id} ("${story.title}"): depends on incomplete user stor${unmet.length === 1 ? 'y' : 'ies'}: ${unmet.map(formatUnmetDependencyItem).join('; ')}. Complete all Depends On user stories first.`
8. `getDependedOnByStories<T extends Pick<Story, 'id' | 'dependsOn'>>(storyId: string, allStories: ReadonlyArray<T>): T[]`
   - Returns all stories `s` in `allStories` where `s.id !== storyId` and `Array.isArray(s.dependsOn) && s.dependsOn.includes(storyId)`.
9. `filterDependencyCandidates<T extends Pick<Story, 'id' | 'title' | 'description' | 'status' | 'dependsOn'>>(opts: { currentStoryId?: string; currentDependsOn: ReadonlyArray<string>; allStories: ReadonlyArray<T>; query: string }): T[]`
   - Excludes:
     - `opts.currentStoryId` (cannot depend on self)
     - Any story ID already in `opts.currentDependsOn`
     - Any story `s` where `opts.currentStoryId` is defined and `wouldCreateDependencyCycle(opts.currentStoryId, s.id, opts.allStories)` is `true`
   - Filters remaining stories by case-insensitive partial match of `opts.query.trim()`:
     - When empty: returns all eligible stories sorted by `id`.
     - When non-empty: matches if `s.title.toLowerCase().includes(q)` OR `s.description.toLowerCase().includes(q)` OR `s.id.toLowerCase().includes(q)`.
     - Ranks ID/title matches ahead of description-only matches, then sorts by `s.id.localeCompare`.

### 3.3 `src/store.ts` (Modify)
Import `canProcessStory`, `detectDependencyCycle`, `formatUnmetDependenciesMessage`, `normalizeDependsOn` from `./dependencies.js` and `UnmetDependency` from `./types.js`.

1. **Private helper `validateDependsOn(workspacePath: string, storyId: string, rawDependsOn?: string[]): string[]`:**
   - Normalizes via `normalizeDependsOn(rawDependsOn)`.
   - If empty, returns `[]`.
   - Loads `allStories = this.listStories(workspacePath)` and `existingIds = new Set(allStories.map((s) => s.id))`.
   - Rejects self-dependency (`dependsOn.includes(storyId)` → throws `Story ${storyId} cannot depend on itself.`).
   - Rejects unknown story IDs (`!existingIds.has(depId)` → throws `Unknown Depends On story ID: ${depId}`).
   - Rejects circular dependencies (`const cycle = detectDependencyCycle(storyId, dependsOn, allStories); if (cycle) throw new Error(\`Circular dependency detected: ${cycle.join(' -> ')}\`);`).
   - Returns normalized `dependsOn`.
2. **`listStories(workspacePath)`:**
   - Add `dependsOn: normalizeDependsOn(data.dependsOn)` when constructing each `Story` object (defaults to `[]` for legacy `.md` files).
3. **`saveStory(workspacePath, story)`:**
   - Add `dependsOn: story.dependsOn.length > 0 ? story.dependsOn : undefined` to the serialized frontmatter object (omitted when empty).
4. **`createStory(workspacePath, input)`:**
   - Accept optional `dependsOn?: string[]` in `input`.
   - **Order of operations (prevent ID burn on error):** Compute candidate `id = padId('STORY', cfg.nextIds.story)` and validate `const dependsOn = this.validateDependsOn(workspacePath, id, input.dependsOn);` **BEFORE** incrementing `cfg.nextIds.story++` and writing `config.json`.
   - Include `dependsOn` on the created `Story` object.
5. **`updateStory(workspacePath, id, patch)`:**
   - Accept optional `dependsOn?: string[]` in `patch`.
   - If `patch.dependsOn !== undefined`, validate via `this.validateDependsOn(workspacePath, existing.id, patch.dependsOn)`; otherwise preserve `existing.dependsOn`.
   - Persist `dependsOn` on `updated`.
6. **`deleteStory(workspacePath, id)`:**
   - After deleting the story file, plan file, and artifacts directory, iterate over remaining `this.listStories(workspacePath)`: for any story whose `dependsOn.includes(id)`, update and save it with `dependsOn: story.dependsOn.filter((depId) => depId !== id)` and `updatedAt: nowIso()`.
   - Keep `this.normalizeQueueOrder(workspacePath)`.
7. **Public helper `checkStoryDependencies(workspacePath: string, storyId: string)`:**
   - Loads `allStories = this.listStories(workspacePath)` and `story = this.getStory(workspacePath, storyId)`.
   - Evaluates `const { ok, unmet } = canProcessStory(story, allStories)`.
   - Returns `{ story, ok, unmet, message: ok ? '' : formatUnmetDependenciesMessage(story, unmet) }`.
8. **Public helper `getNextRunnableQueuedStory(workspacePath: string, sprintId?: string)`:**
   - Loads `allStories = this.listStories(workspacePath)` and `queue = this.getQueue(workspacePath).filter((s) => (!sprintId ? true : s.sprintId === sprintId))`.
   - Walks `queue` in order, collecting `{ story, unmet }` in `skipped` for any story where `!canProcessStory(s, allStories).ok`, and stops at the first story where `ok === true`.
   - Returns `{ story: runnableStory, skipped, totalQueued: queue.length }`.

### 3.4 `src/server.ts` (Modify)
Import `formatUnmetDependencyItem`, `getUnmetDependencies` from `./dependencies.js`.

1. **`summarizeStory`:**
   - Add optional 5th parameter `allStories?: ReadonlyArray<Story>`.
   - When `story.dependsOn.length > 0`:
     - If `allStories` is provided, render each dependency with status (e.g., `Depends On: STORY-001 (done), STORY-002 (in_progress)`) and append `Unmet Dependencies: ...` when `getUnmetDependencies(story, allStories).length > 0`.
     - Otherwise render `Depends On: ${story.dependsOn.join(', ')}`.
   - Pass `board.stories` (or `store.listStories(ws)`) from `create_story`, `update_story`, and `get_next_queued_story`.
2. **`create_story` tool:**
   - Add `dependsOn: z.array(z.string().min(1)).optional().describe('IDs of User Stories that must be completed (status="done") before this story can be processed.')` to `inputSchema`.
   - Update description to mention dependencies.
3. **`update_story` tool:**
   - Add `dependsOn: z.array(z.string().min(1)).optional().describe('IDs of User Stories that must be completed (status="done") before this story can be processed.')` to `inputSchema`.
   - Update description to mention `dependsOn`.
4. **`get_next_queued_story` tool:**
   - Use `store.getNextRunnableQueuedStory(ws, args.sprintId)`.
   - **Empty queue (`totalQueued === 0`):** keep existing behavior (`story: null, remainingCount: 0, blockedByDependencies: [], board`, text `'Execution queue is empty.'`).
   - **All queued stories blocked (`!story && skipped.length > 0`):** do NOT claim anything; return `story: null`, `remainingCount: totalQueued`, `blockedByDependencies: skipped.map(({ story: s, unmet }) => ({ storyId: s.id, title: s.title, unmet }))`, `board`, and clear text explaining that all queued stories are blocked by unmet dependencies and listing each story's unmet dependencies.
   - **Runnable story found:** if `args.claim`, transition that runnable story to `in_progress` / `git_branch`. Return `story`, `effectiveGitStrategy`, `effectiveModelConfig`, `effectivePipelineStrategies`, `skippedBlockedStories` (from `skipped`), `remainingCount`, and `board`. Mention any skipped dependency-blocked stories in the text output.
5. **`prepare_story_git` tool (AC-4 backend gate):**
   - Immediately after resolving `ws` and loading `story`, run `const depCheck = store.checkStoryDependencies(ws, story.id)`.
   - If `!depCheck.ok`:
     - Do NOT call `prepareStoryGit` and do NOT modify `story`.
     - Return:
       ```ts
       {
         isError: true,
         content: [{ type: 'text', text: `ERROR: ${depCheck.message}` }],
         structuredContent: {
           gitResult: { ok: false, message: depCheck.message },
           unmetDependencies: depCheck.unmet,
           story,
           board: store.getBoardState(ws),
         },
       }
       ```

### 3.5 `ui/src/components/DependsOnSection.tsx` (Create — Reusable Dependency List & Typeahead Add Component)
Create a clean, focused React component used by both `StoryDrawer.tsx` and `CreateStoryModal` (`Modals.tsx`):
- **Props:**
  ```ts
  export interface DependsOnSectionProps {
    currentStoryId?: string;
    dependsOn: string[];
    allStories: Story[];
    disabled?: boolean;
    onAdd: (storyId: string) => void;
    onRemove: (storyId: string) => void;
    onOpenStory?: (storyId: string) => void;
  }
  ```
- **Behavior:**
  - Attach `containerRef = useRef<HTMLDivElement | null>(null)` to the **root wrapper `<div className="sf-field" ref={containerRef}>` enclosing BOTH the header (`+ Add` toggle button) and `.sf-dep-picker`**, so clicking `+ Add` while open toggles cleanly shut rather than colliding with the `mousedown` outside-click handler.
  - Header row above the list (`sf-card-top`):
    - Label: `Depends On User Stories (${dependsOn.length})`
    - **`+ Add`** button (`type="button"`, `.sf-btn sm`) that toggles the inline search picker (`addOpen`). When toggled open, focuses the search `<input>` automatically.
  - Inline Add UI (rendered directly above the list when `addOpen` is `true`, styled with `.sf-dep-picker`):
    - Search `<input>` (`className="sf-input"`, `placeholder="Type part of a User Story name, description, or ID..."`) bound to `query`.
    - Keyboard handling: `Escape` closes the picker & clears `query`; `Enter` selects the first matching suggestion (if any).
    - Outside-click handler (`document.addEventListener('mousedown', ...)`) checks `!containerRef.current?.contains(e.target as Node)` before closing `addOpen`.
    - Suggestions list (`.sf-dep-suggestions`) computed via `useMemo(() => filterDependencyCandidates({ currentStoryId, currentDependsOn: dependsOn, allStories, query }), ...)`:
      - Renders matching stories (each a clickable `.sf-dep-suggestion` button) showing:
        - `s.id` (`.sf-id`), `s.title` (`<strong>`), status pill (`s.status === 'done' ? 'success' : ''`), and a single-line truncated `s.description` preview (when non-empty) so matches against description are immediately visible.
      - Clicking a suggestion calls `onAdd(s.id)`, clears `query`, and closes the picker (`setAddOpen(false)`).
      - Empty state: shows `"No matching User Stories found."` when `query.trim()` is non-empty, or `"No eligible User Stories available to add."` when no candidates remain.
  - Depends On list items:
    - If `dependsOn.length === 0`: dashed empty-state hint `"No Depends On User Stories defined. Click \"+ Add\" above to require prerequisite User Stories."`
    - For each `depId` in `dependsOn`:
      - Looks up `depStory = allStories.find((s) => s.id === depId)`.
      - Renders `.sf-dep-row`:
        - Left side: `depId` (`.sf-id`), story title (clickable `.sf-link` calling `onOpenStory(depId)` when `onOpenStory && depStory` are provided, otherwise plain text / `(Missing story)`), and status pill (`✓ done` with `success` class if `depStory?.status === 'done'`, `missing` with `danger` class if `!depStory`, or `depStory.status.replace('_', ' ')` with `warning` class if incomplete).
        - Right side: **`Remove`** button (`type="button"`, `.sf-btn danger sm`) calling `onRemove(depId)`.

### 3.6 `ui/src/components/StoryDrawer.tsx` (Modify)
Import `getDependedOnByStories`, `normalizeDependsOn` from `../../../src/dependencies`.

1. **Props additions:**
   - Change `onSave: (patch: Record<string, unknown>) => Promise<boolean>;` so the drawer knows whether save succeeded before navigating/closing.
   - Add `onSelectStory: (storyId: string) => void;` so clicking a story in **Depended On By** or **Depends On** opens that User Story.
   - Change `onPrepareGit: (story: Story, strategy?: GitStrategy) => Promise<void>;` (passing the gated story so unmet dependencies are enforced consistently).
2. **State additions:**
   - `const [dependsOn, setDependsOn] = useState<string[]>(story.dependsOn ?? []);`
   - `const [pendingNav, setPendingNav] = useState<null | { type: 'open_story'; storyId: string } | { type: 'close' }>(null);`
   - Sync `setDependsOn(story.dependsOn ?? [])` inside `useEffect(() => { ... }, [story])`. **Do NOT call `setPendingNav(null)` inside `useEffect(..., [story])`** (saving updates `board` and therefore updates `story` before the `Save & Open` handler finishes; `pendingNav` is cleared explicitly inside the Cancel / Discard / Save handlers, and `<StoryDrawer>` is keyed by `${workspacePath}:${story.id}` in `App.tsx` so switching stories remounts cleanly).
3. **Dirty-state detection (`hasUnsavedChanges` via `useMemo`):**
   - Accurately compares all editable drawer fields against `story` without false positives:
     - `title !== story.title`
     - `description !== story.description`
     - `status !== story.status`
     - `priority !== story.priority`
     - `model !== (story.model ?? 'repo_default')`
     - `thinkingLevel !== (story.thinkingLevel ?? 'repo_default')`
     - `planningStrategy !== (story.planningStrategy ?? 'repo_default')`
     - `developmentStrategy !== (story.developmentStrategy ?? 'repo_default')`
     - `epicId !== (story.epicId ?? '')`
     - `sprintId !== (story.sprintId ?? '')`
     - `points.trim() !== (story.points !== undefined ? String(story.points) : '')`
     - `blockerReason !== (story.blockerReason ?? '')`
     - Normalized `validationCommands`: compare `commandsText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)` against `story.validationCommands.map((l) => l.trim()).filter(Boolean)`
     - Acceptance criteria: compare `criteria.length !== story.acceptanceCriteria.length` or any index where `a.id !== b.id || a.text !== b.text || a.met !== b.met || (a.evidence ?? '') !== (b.evidence ?? '')`
     - `dependsOn`: compare length and element-by-element equality against `story.dependsOn ?? []`
4. **`buildSavePatch()`:**
   - Include `dependsOn` in the returned patch object.
5. **Gated story for processing triggers:**
   - Construct `const gatedStory: Story = { ...story, dependsOn: normalizeDependsOn([...(story.dependsOn ?? []), ...dependsOn]) };` (the deduplicated union of persisted `story.dependsOn` and current in-drawer `dependsOn`).
   - Pass `gatedStory` to `onExecuteStory(gatedStory, ...)` and `onPrepareGit(gatedStory, ...)` so:
     - Unsaved `dependsOn` additions are immediately blocked by AC-4 before saving, AND
     - Unsaved `dependsOn` removals cannot bypass the persisted backend dependency gate before clicking **Save Changes**.
6. **Sections added inside `.sf-drawer-body` (placed right after Acceptance Criteria, before Artifacts):**
   - **Depends On User Stories:** `<DependsOnSection currentStoryId={story.id} dependsOn={dependsOn} allStories={board.stories} disabled={busy} onAdd={(depId) => setDependsOn((prev) => (prev.includes(depId) ? prev : [...prev, depId]))} onRemove={(depId) => setDependsOn((prev) => prev.filter((id) => id !== depId))} onOpenStory={requestOpenStory} />`
   - **Depended On By User Stories (read-only):**
     - Computed via `const dependedOnBy = useMemo(() => getDependedOnByStories(story.id, board.stories), [story.id, board.stories]);`
     - Header: `Depended On By User Stories (${dependedOnBy.length})` + subtle `Read-only` badge (`.sf-pill`).
     - If empty: dashed empty-state box `"No other User Stories depend on this User Story."`
     - Otherwise maps each `depBy` to a `.sf-dep-row` with `depBy.id`, clickable `<button type="button" className="sf-link" onClick={() => requestOpenStory(depBy.id)}>{depBy.title}</button>`, and status pill (`depBy.status.replace('_', ' ')`).
7. **Navigation & Unsaved Changes ("Save Changes") Confirmation Dialog:**
   - `requestOpenStory(targetStoryId: string)`: if `targetStoryId === story.id` return; if `hasUnsavedChanges` set `pendingNav({ type: 'open_story', storyId: targetStoryId })`; else call `onSelectStory(targetStoryId)`.
   - `requestClose()`: if `hasUnsavedChanges` set `pendingNav({ type: 'close' })`; else call `onClose()`. Use `requestClose` on backdrop click, header `✕` button, and footer `Cancel` button so unsaved edits cannot be accidentally lost.
   - Return a React Fragment (`<> ... </>`) with the drawer `.sf-backdrop` and the confirmation dialog `.sf-backdrop.center.sf-confirm-backdrop` rendered as **siblings** (NOT nested inside the drawer `.sf-backdrop`) so clicking the confirm dialog backdrop calls `setPendingNav(null)` without ever bubbling to the drawer backdrop!
   - Confirmation dialog content when `pendingNav !== null`:
     - Header: **`Save Changes`**
     - Body: explains unsaved changes on `${story.id}` would be lost before opening `${targetStory?.id ?? pendingNav.storyId}` (`"${targetStory?.title}"`) or closing.
     - Footer buttons:
       - **`Cancel`** — calls `setPendingNav(null)` (stays on current story).
       - **`Discard & Open`** (or **`Discard Changes`** when closing) — captures `const nav = pendingNav; setPendingNav(null);` then executes `nav.type === 'open_story' ? onSelectStory(nav.storyId) : onClose()`.
       - **`Save & Open`** (or **`Save Changes`** when closing) — captures `const nav = pendingNav;` BEFORE awaiting `const ok = await onSave(buildSavePatch());`, clears `setPendingNav(null)`, and if `ok && nav`, executes `nav.type === 'open_story' ? onSelectStory(nav.storyId) : onClose()` (if save fails, stays on current story so edits are preserved).

### 3.7 `ui/src/components/Modals.tsx` (Modify)
- Update `CreateStoryModal`:
  - Accept `stories: Story[]` prop and include `dependsOn?: string[]` in `onCreate` args.
  - Add `const [dependsOn, setDependsOn] = useState<string[]>([]);` state.
  - Render `<DependsOnSection dependsOn={dependsOn} allStories={stories} onAdd={...} onRemove={...} />` inside `.sf-modal-body` (after Acceptance Criteria).
  - Pass `dependsOn: dependsOn.length > 0 ? dependsOn : undefined` to `onCreate`.

### 3.8 `ui/src/App.tsx` (Modify)
Import `formatUnmetDependenciesMessage`, `formatUnmetDependencyItem`, `getUnmetDependencies` from `../../src/dependencies` and `UnmetDependency` from `../../src/types`.

1. **Persistent Alert State & Workspace-Switch Cleanup (AC-4):**
   - Add state distinct from the 4-second auto-dismissing `toast`:
     ```ts
     interface PersistentAlert {
       title: string;
       message: string;
       details: string[];
     }
     const [persistentAlert, setPersistentAlert] = useState<PersistentAlert | null>(null);
     ```
   - **No `useEffect` timeout** on `persistentAlert` — it remains visible until the user explicitly clicks its dismiss/clear button.
   - Explicitly call `setPersistentAlert(null)` in **BOTH**:
     - `resetRepoScopedUi()`, AND
     - the `if (prevPath && nextPath !== prevPath)` branch inside `createdApp.ontoolresult`.
   - Add helper `showDependencyBlockedAlert(story: Pick<Story, 'id' | 'title'>, unmet: UnmetDependency[])`:
     ```ts
     setPersistentAlert({
       title: `Cannot Process ${story.id} — Unmet Dependencies`,
       message: formatUnmetDependenciesMessage(story, unmet),
       details: unmet.map(formatUnmetDependencyItem),
     });
     ```
   - In `callTool`, when `res.isError` is true:
     - Read `const sc = (res.structuredContent ?? {}) as Record<string, unknown>;`
     - If `sc.board` is present, sync `setBoard(sc.board as BoardState)` (updating `lastWorkspaceRef` / resetting repo UI on workspace change).
     - If `Array.isArray(sc.unmetDependencies) && sc.unmetDependencies.length > 0`: extract `const unmet = sc.unmetDependencies as UnmetDependency[];` and `const blockedStory = sc.story as Pick<Story, 'id' | 'title'> | undefined;` and call `showDependencyBlockedAlert(blockedStory ?? { id: 'Story', title: 'Blocked Story' }, unmet)` (triggering the **persistent alert**, NOT the 4-second auto-dismissing `showToast`!).
     - Otherwise keep the existing `showToast('Error: ...')` fallback.
2. **Dependency Gate on Story Processing (`handleExecuteStory`):**
   - Before calling `dispatchMessage` or `update_story`:
     ```ts
     const unmet = getUnmetDependencies(story, board.stories);
     if (unmet.length > 0) {
       showDependencyBlockedAlert(story, unmet);
       return;
     }
     ```
   - Keep `▶ Run`, `▶ Chat`, `⚡ Bg`, `▶ Run Pipeline in Chat`, `⚡ Run in Background` buttons **enabled** so clicking them triggers the clear persistent alert required by AC-4.
3. **Dependency Gate on Full Queue Execution (`handleRunQueue`):**
   - Add `handleRunQueue()` used by `▶▶ Run Full Queue Sequentially`:
     - Checks `const runnable = board.queue.filter((s) => getUnmetDependencies(s, board.stories).length === 0);`
     - If `board.queue.length > 0 && runnable.length === 0`:
       - Builds a clear list of each blocked queued story and its unmet dependencies, sets `persistentAlert`, and returns early without calling `dispatchMessage`!
     - Otherwise dispatches `buildRunQueuePrompt(board)`.
4. **Dependency Gate on `onPrepareGit` in `StoryDrawer`:**
   - Before calling `prepare_story_git`, check `const unmet = getUnmetDependencies(story, board.stories);`. If `unmet.length > 0`, call `showDependencyBlockedAlert(story, unmet)` and return early. (And if a backend `prepare_story_git` call still returns `isError` with `unmetDependencies`, `callTool` above also triggers `persistentAlert`!)
5. **Visual Dependency Indicators on Board Cards & Queue Items:**
   - On Board cards (`view === 'board'`) and Queue rows (`view === 'queue'`), when `(story.dependsOn?.length ?? 0) > 0`:
     - Compute `unmet = getUnmetDependencies(story, board.stories)`.
     - Render a compact pill:
       - If `unmet.length > 0`: `<span className="sf-pill warning" title={...}>⛓ Deps {story.dependsOn.length - unmet.length}/{story.dependsOn.length}</span>`
       - Else: `<span className="sf-pill success" title={...}>⛓ Deps {story.dependsOn.length}/{story.dependsOn.length}</span>`
6. **Wire `StoryDrawer` & `CreateStoryModal`:**
   - Render `<StoryDrawer key={`${board.workspacePath ?? ''}:${selectedStory.id}`} ... />` so switching stories cleanly remounts the drawer, resets scroll position, and resets child picker state.
   - Update `StoryDrawer` `onSave` to return `Promise<boolean>` (`const res = await callTool('update_story', { workspacePath: board.workspacePath, ...patch }); if (res) { showToast(\`Saved ${selectedStory.id}.\`); return true; } return false;`).
   - Pass `onSelectStory={(storyId) => setSelectedStoryId(storyId)}` to `StoryDrawer`.
   - Pass `stories={board.stories}` to `CreateStoryModal`.
   - Include `Depends On` IDs (when non-empty) in `handleAttachStoryContext`.
7. **Render Persistent Toast-Like Alert (`.sf-alert-toast`):**
   - Render at the bottom of `.sf-shell` (above `.sf-toast`, `z-index: 70`) with `role="alert"` and `aria-live="assertive"`:
     - Title (`⛔ {persistentAlert.title}`), message text, bulleted list of unmet dependencies (`persistentAlert.details`), and an explicit **`Dismiss`** / **`✕`** button calling `() => setPersistentAlert(null)`.

### 3.9 `ui/src/styles.css` (Modify)
Add cohesive styling using existing CSS variables (`--sf-*`):
- `.sf-dep-row`: matches `.sf-artifact-row` layout (flex row with ID, clickable `.sf-link`, status pill, right-aligned `Remove` button).
- `.sf-dep-picker`: bordered container (`background: var(--sf-bg)`, `border: 1px solid var(--sf-border-2)`, `border-radius: 6px`, `padding: 8px`, `margin-bottom: 8px`) for the inline typeahead search UI.
- `.sf-dep-suggestions`: scrollable suggestions list (`max-height: 180px`, `overflow-y: auto`, `margin-top: 6px`, flex column with gap).
- `.sf-dep-suggestion`: full-width button row with hover highlight (`--sf-info-bg`), ID/title/status top row, and single-line ellipsized description snippet.
- `.sf-confirm-backdrop`: higher `z-index: 55` so the **Save Changes** confirmation modal stacks cleanly over the open `StoryDrawer` (`z-index: 40`).
- `.sf-alert-toast`: fixed bottom-right persistent alert (`z-index: 70`, `max-width: 420px`, `background: var(--sf-bg-2)`, `border: 1px solid var(--sf-danger-text)`, `border-left: 4px solid var(--sf-danger-text)`, prominent shadow, header with dismiss button, readable message + compact `ul` of unmet dependencies).

### 3.10 Retrofitting Generative & Execution Features (AC-5)

1. **`ui/src/prompts.ts` (Modify):**
   - Add helper `formatDependsOnSection(board: BoardState, story: Story): string` displaying each dependency ID, title, and status (`done` vs incomplete) whenever `story.dependsOn.length > 0`.
   - **`buildGenerateEpicStoriesPrompt`:**
     - Update Step 3 to require `epic-story-generator` to populate each story's `dependsOn` array using existing `STORY-xxx` IDs or strictly earlier generated stories (`"order:<N>"` or exact prior story title).
     - Update Step 4 so the orchestrator creates each story sequentially in exact dependency order, **captures the real `STORY-xxx` ID returned by each `create_story` call** (mapping each story's `order` and `title` → `STORY-xxx`), resolves its `dependsOn` entries into real `STORY-xxx` IDs, and passes `dependsOn: ["STORY-xxx", ...]` to `create_story` so every generated User Story has its **Depends On User Stories** list automatically populated!
     - Preserve the explicit non-auto-execution guardrail (Step 6).
   - **`buildPlanEpicPrompt`:**
     - Instruct creating prerequisite stories first and passing `dependsOn: ["STORY-xxx", ...]` on dependent stories via `create_story`.
   - **`buildPlanSprintPrompt`:**
     - Instruct respecting `dependsOn` ordering when queueing stories and setting `dependsOn` on any newly created dependent stories.
   - **`buildRefineStoryPrompt`:**
     - Include `formatDependsOnSection(board, story)` and instruct reviewing/updating `dependsOn` via `update_story` if prerequisite stories exist.
   - **`buildGenerateArtifactPrompt`:**
     - Include `formatDependsOnSection(board, story)` whenever `story.dependsOn.length > 0` so generated Process Diagrams and UI Wireframes account for prerequisite User Stories.
   - **`buildValidateStoryPrompt`:**
     - Include `formatDependsOnSection(board, story)` whenever `story.dependsOn.length > 0` so verification has full dependency context.
   - **`buildExecuteStoryPrompt`:**
     - Include `formatDependsOnSection(board, story)`.
     - Add an initial dependency check step instructing the orchestrator to confirm every story in `story.dependsOn` has `status: "done"` before branching/processing (noting that `prepare_story_git` enforces this and refuses if any dependency is incomplete).
   - **`buildRunQueuePrompt`:**
     - Annotate each queued story line with `| Depends On: STORY-xxx, ...` when non-empty.
     - Note that `get_next_queued_story` automatically skips queued stories with unmet `dependsOn` dependencies, and instruct stopping and reporting clearly if remaining queued stories are blocked by unmet dependencies.

2. **`plugin/agents/epic-story-generator.md` (Modify):**
   - In Step 2 (Story Specifications), define exact `dependsOn` semantics: array of existing `.backlog/` story IDs (e.g. `"STORY-003"`) and/or strictly earlier generated stories referenced by `"order:<N>"` (e.g. `"order:1"`) or exact prior story `title` — so the orchestrator can unambiguously map them to newly created `STORY-xxx` IDs and pass `dependsOn` into `create_story`.
   - In Step 3 (Self-Audit), verify every `dependsOn` reference resolves to an existing story ID or strictly earlier generated story (`order < current.order`) with zero circular or forward dependencies.
   - In Step 4 (Ordered Stories JSON Block), include a 2-story example demonstrating `"dependsOn": []` on story 1 and `"dependsOn": ["order:1"]` on story 2 so the contract is unmistakable.

3. **`plugin/skills/sprintforge-plan/SKILL.md` (Modify):**
   - Interactive Step 3 (User Stories): document setting `dependsOn` (`["STORY-xxx", ...]`) on `create_story` / `update_story` whenever a story requires prerequisite User Stories to be completed first.
   - Autonomous Step 3 (Create Stories Sequentially in Dependency Order): instruct tracking each returned `STORY-xxx` ID (keyed by `order` and `title`), resolving each story's `dependsOn` references (`"order:<N>"`, prior title, or existing `STORY-xxx` ID) into concrete `STORY-xxx` IDs, and passing `dependsOn` to `create_story`.

4. **`plugin/skills/sprintforge-execute/SKILL.md` (Modify):**
   - Add a **Dependency Gate (Mandatory)** subsection before Stage 1 (and note it in Stage 1):
     - A User Story cannot be processed unless all stories listed in `story.dependsOn` have `status: "done"`.
     - `get_next_queued_story` automatically skips queued stories with unmet dependencies (and returns `story: null` with `blockedByDependencies` if all queued stories are blocked); `prepare_story_git` fails with an error listing unmet dependencies if called on a story with incomplete dependencies.
     - If a targeted story has unmet dependencies, do NOT process it — report the unmet dependencies clearly to the user and stop.

5. **`plugin/rules/AGENTS.md` (Modify):**
   - Update the "Generate Stories" rule to require tracking each created `STORY-xxx` ID in dependency order and passing resolved `dependsOn` story IDs to `create_story`.
   - Update the story execution rule to require verifying all `story.dependsOn` stories have `status: "done"` before processing (and stopping with a clear report if any dependency is incomplete).

---

## 4. Test & Verification Plan

### 4.1 Automated Tests (`tests/sprintforge.test.mjs`)
Add a comprehensive new test case: `SprintForge Depends On & Depended On By User Stories (AC-1 through AC-5, cycle validation, gating, cleanup, UI & generative sync)`:

1. **UI Bundle Assertions (`dist/ui/index.html`):**
   - Verify presence of key UI strings/handlers for AC-1 through AC-5:
     - `Depends On User Stories`
     - `Depended On By User Stories`
     - `Type part of a User Story name, description, or ID...` (search input placeholder for AC-3)
     - `No matching User Stories found.`
     - `Save Changes` / `Discard & Open` / `Save & Open` (unsaved changes confirmation dialog)
     - `Unmet Dependencies` / `Cannot process` / `Dismiss` (persistent alert for AC-4)
     - `dependsOn` wiring in `buildGenerateEpicStoriesPrompt` (AC-5)
2. **Plugin Docs Sync Assertions (AC-5):**
   - `plugin/agents/epic-story-generator.md`: documents `dependsOn`, `"order:1"`, and mapping to `STORY-xxx` IDs for `create_story`.
   - `plugin/skills/sprintforge-plan/SKILL.md`: documents passing `dependsOn` in both interactive and autonomous story generation.
   - `plugin/skills/sprintforge-execute/SKILL.md`: documents mandatory `dependsOn` completion gate (`status: "done"`), `prepare_story_git` rejection, and `get_next_queued_story` skipping.
   - `plugin/rules/AGENTS.md`: documents `dependsOn` in both story generation and execution rules.
3. **MCP Server E2E Tests (Temp Git Repo):**
   - **CRUD & Frontmatter Persistence (AC-1, AC-2):**
     - `create_story` without `dependsOn` defaults to `dependsOn: []` and omits `dependsOn:` from `.backlog/stories/STORY-001.md`.
     - `create_story` with `dependsOn: [STORY-001]` (including duplicate/whitespace normalization) persists `dependsOn:` in YAML frontmatter and returns it in `get_board_state`.
     - `update_story` adding/removing `dependsOn` updates disk frontmatter; omitting `dependsOn` in `update_story` preserves existing `dependsOn`.
     - Backwards compatibility: manually written legacy `STORY-099.md` without `dependsOn` loads cleanly with `dependsOn: []`.
   - **Validation & Cycle Prevention:**
     - Self-dependency rejected (`update_story` with `id: STORY-001, dependsOn: [STORY-001]` → `isError: true`).
     - Unknown dependency ID rejected (`create_story` with `dependsOn: ['STORY-999']` → `isError: true`, AND next valid `create_story` does **not** burn an ID!).
     - Direct 2-node cycle rejected (`STORY-001 -> STORY-002 -> STORY-001` → `isError: true`).
     - Transitive 3-node cycle rejected (`STORY-001 -> STORY-002 -> STORY-003 -> STORY-001` → `isError: true`).
   - **Processing Gate (AC-4):**
     - `prepare_story_git` on `STORY-002` (which depends on `STORY-001` with `status: 'ready'`) fails (`isError: true`), returns `unmetDependencies` naming `STORY-001`, and does NOT create/switch git branch.
     - Queueing `STORY-002` (blocked) ahead of `STORY-003` (independent): `get_next_queued_story` skips `STORY-002`, returns `STORY-003`, and reports `skippedBlockedStories` containing `STORY-002`.
     - When ONLY blocked `STORY-002` remains queued: `get_next_queued_story` with `claim: true` returns `story: null`, leaves `STORY-002` un-claimed (`status: 'queued'`), and populates `blockedByDependencies`.
     - Marking `STORY-001` `status: 'done'` unblocks `STORY-002`: `get_next_queued_story` now returns `STORY-002`, and `prepare_story_git` succeeds and creates the feature branch.
   - **Delete Cleanup:**
     - Deleting a depended-on story (`delete_story`) automatically removes its ID from other stories' `dependsOn` arrays on disk and in `board.stories`.

### 4.2 Build & Test Commands
Run inside `C:\Users\jimsa\source\repos\Antigravity\sprintforge`:
1. `npx tsc --noEmit` — verify zero TypeScript errors across `src/` and `ui/`.
2. `npm run build` — rebuild `dist/ui/index.html` and `dist/server/sprintforge-server.mjs` (must run before `npm test` so tests validate the newly built bundles).
3. `npm test` — run full `node --test tests/*.test.mjs` suite; all existing and new tests must pass with 0 failures.

---

## 5. Out-of-Scope Boundaries

The Developer Agent must **NOT**:
- Modify `package.json` version or run `npm run deploy` / release/tag/merge steps (handled exclusively by the Release Agent in Stage 5).
- Remove or alter existing interactive **"Plan Stories with AI"** or **"Generate Stories"** non-auto-execution guardrails from STORY-003.
- Disable the `▶ Run` / `▶ Chat` / `⚡ Bg` / `▶ Run Pipeline in Chat` buttons when dependencies are unmet (they must remain clickable so attempting to process displays the persistent alert per AC-4).
- Block manual `update_story` status edits (e.g., dragging/changing status dropdown manually) — dependency gating applies to **processing** (`handleExecuteStory`, `handleRunQueue`, `prepare_story_git`, `get_next_queued_story`).
- Touch unrelated subsystems (Daily Progress Reports, Multi-Repo registry, Git worktree/release mechanics in `src/git.ts`, or existing Story/Epic artifact upload internals).
- Edit `.backlog/stories/STORY-004.md` or other `.backlog/` tracking files directly (managed by SprintForge MCP tools).
