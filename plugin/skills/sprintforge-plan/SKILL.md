---
name: sprintforge-plan
description: >-
  Plan and refine Git-native epics, sprints, and user stories in SprintForge
  with codebase-aware LLM guidance and objective, testable acceptance criteria.
  Use when breaking an epic into stories, scoping a sprint, or refining a draft
  story so it is ready to queue and execute.
---

# SprintForge Planning Workflow

Use this workflow to guide a developer from high-level ideas to crisp,
queued, testable User Stories stored in `.backlog/`.

## Step 1: Inspect Workspace & Codebase Context

1. Call `get_board_state` (or `init_or_select_workspace` if `.backlog/` is not
   initialized yet) to inspect existing epics (including attached
   `epic.artifacts`), sprints, stories, and project settings (`gitStrategy`,
   `model`, `thinkingLevel`, `buildCommand`, `testCommand`).
2. Read any attached Epic artifacts (`epic.artifacts` stored under
   `.backlog/artifacts/<epicId>/` or linked paths) as well as relevant files,
   architecture docs, or existing tests in the target repository so your
   proposed stories match real file paths and conventions.

## Step 2: Clarify Ambiguities

- If key scope, UX, API, or trade-off decisions are ambiguous, ask the
  developer concise, concrete clarifying questions before writing stories.
- Do not invent unspecified product requirements.

## Step 3: Author Structured Epics, Sprints, and Stories

- **Epics (`create_epic` / `update_epic` / `add_epic_artifact` / `remove_epic_artifact`):**
  Capture the vision, user value, and 2–5 measurable goals. Attach Epic-level
  reference artifacts (specifications, wireframes, diagrams, notes, sample
  data, etc.) via `add_epic_artifact` (persisted under
  `.backlog/artifacts/<epicId>/` and `.backlog/epics/<epicId>.md`) and detach
  them via `remove_epic_artifact`. When interactively planning stories for an
  Epic, always inspect all attached `epic.artifacts`.
- **Sprints (`create_sprint` / `update_sprint`):** Set a clear sprint goal and
  optional `gitStrategy` override (`current_branch`, `feature_branch`, or
  `git_worktree`).
- **User Stories (`create_story` / `update_story`):**
  - Keep each story small enough to implement and validate in one focused run.
  - Write a concrete description with scope boundaries (what is in and out).
  - Always include **objective, testable `acceptanceCriteria`** (each item
    should be verifiable from code, tests, or behavior).
  - Set `dependsOn` (`["STORY-xxx", ...]`) on `create_story` / `update_story`
    whenever a User Story requires prerequisite User Stories to be completed
    (`status: "done"`) before it can be processed.
  - Add story-specific `validationCommands` if the story needs checks beyond
    the project's default `buildCommand` / `testCommand`.
  - Attach reference artifacts (wireframes, process diagrams, specifications,
    sample data, emails) via `add_story_artifact`, or launch
    `story-artifact-generator` to generate a Process Diagram or UI Wireframe
    and attach it to the story.
  - Set `status: "ready"` once refined, or call `queue_story` if the user wants
    it queued immediately.

## Step 4: Refresh the Board

Call `open_board` when done so the SprintForge side pane reflects all newly
created or refined epics, sprints, and stories.

---

## Autonomous Epic-to-User-Stories Generation ("Generate Stories")

When asked to **auto-generate dependency-ordered User Stories for an Epic**
(e.g., via the **Generate Stories** action on an Epic card), run this
autonomous workflow instead of interactive Q&A:

### Honor Repo Model & Thinking Level

Resolve `board.config.model` and `board.config.thinkingLevel` and apply the
4-case `Model` rule on `invoke_subagent`:
- **Case A (both concrete):** Pass `<Model> (<Thinking>)` (applying the
  `Gemini Carbon` `(XHigh)` → `(High)` fallback).
- **Case B (concrete model + `conversation_default` thinking):** Pass that
  model paired with the active conversation's thinking suffix (falling back
  from `(XHigh)` to `(High)` for `Gemini Carbon`).
- **Case C (`conversation_default` model + concrete thinking):** Pass the
  active conversation's Gemini model family with the concrete thinking suffix
  (falling back to `(High)` if the family lacks `(XHigh)`).
- **Case D (both `conversation_default`):** Omit `Model` so the subagent
  inherits the active conversation's model and thinking level unchanged.

### Step 1: Inspect Backlog & Target Epic

Call `get_board_state` to confirm the target Epic's description, goals, all
attached `epic.artifacts`, optional target Sprint, and existing Epics, Sprints,
and Stories.

### Step 2: Launch `epic-story-generator` Subagent

Call `invoke_subagent` with `TypeName: "epic-story-generator"` (applying the
Repo Model & Thinking Level rule above). Pass the Epic details, all attached
`epic.artifacts` file paths, workspace path, existing `.backlog/` context,
requested `initialStatus` (`draft` default or `ready`), optional `sprintId`,
and `runSelfAudit` (`true` by default).

Wait for `epic-story-generator` to:
1. Review the Epic's description, goals, **all attached Epic artifacts**, the
   repository codebase & markdown documentation, and all existing `.backlog/`
   stories (to prevent duplicates).
2. Decompose the Epic into right-sized, vertical-slice User Stories in **strict
   dependency/execution order** with clear In-Scope / Out-of-Scope boundaries
   and objective, testable Acceptance Criteria.
3. Run its completeness & dependency-ordering self-audit when `runSelfAudit` is
   enabled (or skip it when disabled) and return the final ordered story set.

### Step 3: Create Stories Sequentially in Dependency Order

Iterate through the returned stories **in exact dependency/execution order**,
tracking each returned `STORY-xxx` ID (keyed by both `order` and exact `title`)
after every `create_story` call. Before creating each subsequent story, resolve
its `dependsOn` references (`"order:<N>"`, exact prior story `title`, or
existing `STORY-xxx` ID) into concrete `STORY-xxx` IDs and call `create_story`
with:
- `workspacePath`
- `epicId`: target Epic ID
- `sprintId`: target Sprint ID (when selected)
- `status`: chosen `initialStatus` (`"draft"` or `"ready"`)
- `priority`, `title`, `description` (with scope boundaries & dependency
  notes), `labels`, `dependsOn` (resolved `STORY-xxx` IDs),
  `acceptanceCriteria` (objective, testable), and optional `points` /
  `validationCommands`.

### Step 4: Refresh Board & Stop (Never Auto-Execute)

Call `open_board` with `workspacePath`, `view: "board"`, and
`selectedEpicId: "<epicId>"`, then present a concise summary of the created
User Stories in dependency order. **Never queue or auto-execute generated User
Stories** — leave them for developer review.
