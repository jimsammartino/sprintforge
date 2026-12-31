---
id: STORY-003
title: Auto-generate dependency-ordered User Stories for an Epic (with Epic-level artifact attachments)
epicId: EPIC-001
sprintId: SPRINT-001
status: done
pipelineStage: released
priority: high
model: repo_default
thinkingLevel: repo_default
planningStrategy: repo_default
developmentStrategy: repo_default
labels:
  - ai-planning
  - epics
  - artifacts
acceptanceCriteria:
  - id: AC-1
    text: >-
      Epics support attaching, listing, opening, and removing reference artifacts persisted under
      .backlog/artifacts/<epicId>/ and .backlog/epics/<epicId>.md via add_epic_artifact and remove_epic_artifact MCP
      tools and the Epic UI, while remaining backwards-compatible with existing Epic files lacking an artifacts field.
    met: true
    evidence: >-
      src/types.ts, src/store.ts (shared artifact helpers, getEpic, addEpicArtifact, removeEpicArtifact, deleteEpic
      cleanup, legacy fallback), src/server.ts (add_epic_artifact, remove_epic_artifact), ui/src/artifacts.ts,
      ui/src/App.tsx, and ui/src/components/Modals.tsx (EditEpicModal).
  - id: AC-2
    text: >-
      The Epics UI provides a "Generate Stories" action (alongside existing "Plan Stories with AI") with options for
      initial story status (draft or ready, defaulting to draft), optional target Sprint, current vs. background chat
      dispatch, and optional pre-creation completeness/ordering audit.
    met: true
    evidence: >-
      ui/src/App.tsx (Generate Stories button alongside Plan Stories with AI inside canMessage gate) and
      ui/src/components/Modals.tsx (GenerateEpicStoriesModal with draft/ready status, Target Sprint, Current/Background
      Chat, and self-audit checkbox).
  - id: AC-3
    text: >-
      The Epic story generation workflow (buildGenerateEpicStoriesPrompt, epic-story-generator agent, sprintforge-plan
      skill, and plugin/rules/AGENTS.md) instructs the agent to review the Epic's description, goals, all attached Epic
      artifacts, repository codebase and markdown docs, and existing .backlog/ stories (to avoid duplicates), while
      honoring the Repo's Model and Thinking Level settings.
    met: true
    evidence: >-
      ui/src/prompts.ts (buildGenerateEpicStoriesPrompt honoring Repo Model & Thinking Level),
      plugin/agents/epic-story-generator.md, plugin/skills/sprintforge-plan/SKILL.md, and plugin/rules/AGENTS.md.
  - id: AC-4
    text: >-
      Generated User Stories are decomposed in strict dependency/execution order with clear scope boundaries and
      objective, testable Acceptance Criteria, automatically created in order via create_story assigned to the target
      epicId (and optional sprintId/status), and surfaced immediately via open_board.
    met: true
    evidence: >-
      plugin/agents/epic-story-generator.md (strict topological dependency ordering, scope boundaries, testable ACs,
      optional self-audit), ui/src/prompts.ts, plugin/skills/sprintforge-plan/SKILL.md, and plugin/rules/AGENTS.md
      directing sequential create_story assigned to epicId/sprintId/status followed by open_board.
  - id: AC-5
    text: >-
      Existing interactive "Plan Stories with AI" behavior remains intact, and auto-generated stories are never
      auto-executed.
    met: true
    evidence: >-
      Existing Plan Stories with AI button and buildPlanEpicPrompt preserved intact; explicit non-auto-execution
      guardrails enforced across UI modal, prompts, agent spec, skill, and rules.
  - id: AC-6
    text: >-
      Automated tests in tests/sprintforge.test.mjs cover Epic artifact attach/remove and legacy backwards
      compatibility, UI bundle assertions for the Generate Stories dialog and Epic artifacts UI, and plugin
      agent/skill/rule sync; npx tsc --noEmit, npm run build, and npm test all pass.
    met: true
    evidence: >-
      tests/sprintforge.test.mjs dedicated suite covering Epic artifacts, update_epic preservation, legacy
      compatibility, delete_epic cleanup, UI bundle assertions, and plugin doc sync; tsc exits 0 and 5/5 tests pass.
validationCommands: []
planFilePath: C:\Users\jimsa\source\repos\Antigravity\sprintforge\.backlog\plans\STORY-003-plan.md
gitBranch: main
conversationId: d7d3732a-e8ad-437a-85e1-b1488a9434e7
lastRunId: RUN-024
lastValidationStatus: passed
releaseVersion: 0.4.0
releaseTag: v0.4.0
releaseCommit: f0ae2ebd12811ccb33a858c093b5b058eb113746
deploymentStatus: succeeded
completedAt: '2026-12-31T04:18:57.450Z'
createdAt: '2026-12-31T03:51:30.107Z'
updatedAt: '2026-12-31T04:18:57.850Z'
---

Add an automated Epic-to-User-Stories generation capability to SprintForge, along with Epic-level artifact attachments so developers can attach specs, wireframes, diagrams, notes, or other reference files directly to an Epic.

### Scope
1. **Epic-Level Artifact Attachments:**
   - Mirror Story artifact support for Epics: store managed attachments under `.backlog/artifacts/<epicId>/` and persist `artifacts` metadata in `.backlog/epics/<epicId>.md` YAML frontmatter (backwards-compatible with existing Epics).
   - Add `add_epic_artifact` and `remove_epic_artifact` MCP tools in `src/server.ts` + `BacklogStore` methods in `src/store.ts`.
   - Expose Epic artifact upload, click-to-open, and remove controls in the Epics UI (and Epic edit modal/panel).
2. **Auto-Generate User Stories UI ("Generate Stories"):**
   - Add a dedicated **Generate Stories** button on each Epic card (alongside the existing interactive "Plan Stories with AI" button) that opens a lightweight options modal:
     - Initial Story Status: `draft` (default) or `ready`
     - Target Sprint: `(Backlog / None)` (default) or any existing Sprint
     - Dispatch Target: Current Chat or Background Chat
     - Optional toggle: Run completeness & dependency-ordering self-audit before creating stories (default enabled)
3. **Deep Resource Review & Dependency-Ordered Generation Workflow:**
   - Add `buildGenerateEpicStoriesPrompt` in `ui/src/prompts.ts` honoring the Repo's Model and Thinking Level settings.
   - Add a dedicated `epic-story-generator` subagent (`plugin/agents/epic-story-generator.md`) and update `plugin/skills/sprintforge-plan/SKILL.md` and `plugin/rules/AGENTS.md` to define the autonomous decomposition procedure:
     - Read all available resources: Epic title/description/goals, all attached Epic artifacts, repository codebase & markdown docs (`README.md`, architecture/design docs, tests), and existing `.backlog/` Epics/Sprints/Stories (preventing duplicates).
     - Think deeply about every task required and sequence them into right-sized, vertical-slice User Stories in strict dependency/execution order.
     - Optionally audit the proposed story set for missed Epic goals, overlaps, or ordering gaps before writing.
     - Automatically create every User Story in order via `create_story` assigned to `epicId` (with chosen `sprintId`, `status`, clear scope boundaries, priority, and objective, testable Acceptance Criteria), then call `open_board`.

### Out of Scope
- Do not remove or break the existing interactive "Plan Stories with AI" button.
- Do not auto-execute generated User Stories (generation stops after creating stories and refreshing the board for developer review).
