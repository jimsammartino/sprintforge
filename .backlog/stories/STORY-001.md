---
id: STORY-001
title: Model setting for User Stories and Repo level Model & Thinking settings
epicId: EPIC-001
sprintId: SPRINT-001
status: done
pipelineStage: released
priority: medium
model: repo_default
thinkingLevel: high
labels: []
acceptanceCriteria:
  - id: AC-1
    text: New Repos are configured with the "<Use Conversation default>" option selected for Model and Thinking Level.
    met: true
    evidence: >-
      src/store.ts (ensureBacklogInitialized & readConfig default model/thinkingLevel to conversation_default),
      src/models.ts (REPO_*_OPTIONS), ui/src/components/Modals.tsx (ManageReposModal Add & WorkspaceModal default to
      conversation_default), tests/sprintforge.test.mjs verifies config & disk persistence.
  - id: AC-2
    text: >-
      Selecting "<Use Repo default>" uses the Repo's corresponding setting for the User Stories' Model and/or Thinking
      Level drop downs when processing the User Story.
    met: true
    evidence: >-
      src/models.ts (resolveStoryModelConfig), src/store.ts (getEffectiveModelConfig), src/server.ts (summarizeStory &
      get_next_queued_story effectiveModelConfig), ui/src/prompts.ts (formatModelDirective), plugin skills/rules, and
      tests/sprintforge.test.mjs verify all inheritance, override, Carbon xhigh fallback, and conversation_default
      combinations.
validationCommands: []
planFilePath: C:\Users\jimsa\source\repos\Antigravity\sprintforge\.backlog\plans\STORY-001-plan.md
gitBranch: main
executionMode: current_chat
conversationId: 2dfee330-84f4-4c0d-b352-1bc808b29293
lastRunId: RUN-006
lastValidationStatus: passed
releaseVersion: 0.2.0
releaseTag: v0.2.0
releaseCommit: b9b5dc16917a3e6be8f397985ead9140c0f57017
deploymentStatus: succeeded
completedAt: '2026-12-30T22:50:01.331Z'
createdAt: '2026-12-30T22:32:01.958Z'
updatedAt: '2026-12-30T22:50:01.606Z'
---

Add a "Model" drop down above "Thinking Level" to the User Story UI that is populated with the Gemini models available.
Add "<Use Repo default>" option to the "Model" and "Thinking Level" drop downs.
Add analogous "Model" and "Thinking Level" drop downs to the Repo UI to allow users to specify those selections Repo-wide; exclude the "<Use Repo default>" option from the Repo UI's drop downs; add a "<Use Conversation default>" option to the Repo UI's drop downs.
