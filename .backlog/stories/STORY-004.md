---
id: STORY-004
title: Allow users to build a list of Depends On User Stories in the User Story UI
epicId: EPIC-001
sprintId: SPRINT-001
status: done
pipelineStage: released
priority: medium
model: repo_default
thinkingLevel: repo_default
planningStrategy: repo_default
developmentStrategy: repo_default
labels: []
acceptanceCriteria:
  - id: AC-1
    text: The UI for editing a User Story has a Depends On User Stories list.
    met: true
    evidence: >-
      ui/src/components/StoryDrawer.tsx renders DependsOnSection displaying the Depends On User Stories list with ID,
      clickable title, status badge, and empty state; also included in CreateStoryModal (ui/src/components/Modals.tsx).
  - id: AC-2
    text: The Depends On User Stories list allows users to add and remove User Stories to and from the list.
    met: true
    evidence: >-
      ui/src/components/DependsOnSection.tsx provides + Add button above the list and Remove button per item; persisted
      to YAML frontmatter via buildSavePatch, src/store.ts, and src/server.ts.
  - id: AC-3
    text: >-
      The Depends On User Story Add UI allows users to type part of a User Story name and the UI shows suggested User
      Stories from which to choose that match that partial name or description.
    met: true
    evidence: >-
      ui/src/components/DependsOnSection.tsx paired with src/dependencies.ts (filterDependencyCandidates) provides
      inline typeahead search matching story title/name, description, and ID (excluding self, duplicates, and cycles)
      with 1-click selection.
  - id: AC-4
    text: >-
      Attempting to process a User Story that has one or more Depends On User Stories defined either fails to process if
      the depended on user stories are not successfully completed and a Toast-like alert appears in the UI and remains
      until cleared.
    met: true
    evidence: >-
      UI processing gates in App.tsx (handleExecuteStory, handleRunQueue, onPrepareGit, callTool unmetDependencies
      interception) & StoryDrawer.tsx (gatedStory), persistent dismissible toast-like alert (.sf-alert-toast, no
      setTimeout), and backend gates in src/store.ts & src/server.ts (prepare_story_git, get_next_queued_story),
      verified by E2E tests.
  - id: AC-5
    text: Retrofit the Depends On User Stories functionality into the generative features such as those added in STORY-003.
    met: true
    evidence: >-
      ui/src/prompts.ts (buildGenerateEpicStoriesPrompt mapping order/titles/IDs to dependsOn in create_story, plus
      Plan/Sprint/Refine/Artifact/Validate/Execute/Queue prompts), plugin/agents/epic-story-generator.md,
      plugin/skills/sprintforge-plan/SKILL.md, plugin/skills/sprintforge-execute/SKILL.md, and plugin/rules/AGENTS.md.
validationCommands: []
planFilePath: C:\Users\jimsa\source\repos\Antigravity\sprintforge\.backlog\plans\STORY-004-plan.md
gitBranch: main
executionMode: current_chat
conversationId: 6eb3fb9d-8855-466e-9580-eea6a97138c9
lastRunId: RUN-032
lastValidationStatus: passed
releaseVersion: 0.5.0
releaseTag: v0.5.0
releaseCommit: c2a93a0bbea179c3006b4dca14940f60909f848d
deploymentStatus: succeeded
completedAt: '2026-12-31T04:45:56.673Z'
createdAt: '2026-12-31T03:55:41.528Z'
updatedAt: '2026-12-31T04:45:57.005Z'
---

Allow users to build a list of Depends On User Stories in the User Story UI. The user can click an Add button above the list to add a User Story on which the current User Story depends. The user can click a Remove button to remove a Depends On User Story from the list. A User Story cannot be processed without its Depends On User Stories first having been successfully completed.

Add a Depended On By User Stories list that presents a read-only list of the User Stories that depend on this User Story. The name of each User Story should be clickable, allowing the user to open that User Story. Show a Save Changes dialog if any unsaved changes would be lost.

Ensure that the Depends On User Stories functionality is incorporated into the features that generate user stories (such as the functionality added in STORY-003).
