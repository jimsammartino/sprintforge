---
id: STORY-002
title: Add Planning Strategy and Development Strategy options to Repo UI and User Story UI
epicId: EPIC-001
sprintId: SPRINT-001
status: validating
pipelineStage: releasing
priority: high
model: repo_default
thinkingLevel: high
labels: []
acceptanceCriteria:
  - id: AC-1
    text: >-
      Ensure that the selected or inherited Planning Strategy is actually applied correctly when processing User
      Stories.
    met: true
    evidence: >-
      src/strategies.ts (resolveStoryPipelineStrategies & derived flags), src/store.ts (getEffectivePipelineStrategies &
      strategy-aware saveStoryPlan), src/server.ts (get_next_queued_story effectivePipelineStrategies &
      prepare_story_git no_planning transition), ui/src/prompts.ts (dynamic per-strategy prompt generation), plugin
      skills/rules/agents, and tests/sprintforge.test.mjs E2E coverage.
  - id: AC-2
    text: >-
      Ensure that the selected or inherited Development Strategy is actually applied correctly when processing User
      Stories.
    met: true
    evidence: >-
      src/strategies.ts (resolveStoryPipelineStrategies & derived flags), src/store.ts & src/server.ts
      (effectivePipelineStrategies & summarizeStory), ui/src/prompts.ts (dynamic Developer/Code Verifier/Build Agent
      instructions for iterative, cancel-on-failure, and build-only), plugin skills/rules/agents, and
      tests/sprintforge.test.mjs E2E coverage.
validationCommands: []
planFilePath: C:\Users\jimsa\source\repos\Antigravity\sprintforge\.backlog\plans\STORY-002-plan.md
gitBranch: story/story-002-add-planning-strategy-and-development-stra
executionMode: current_chat
conversationId: 2e46f2f0-6b17-4b91-ac1a-b10bec08db29
lastRunId: RUN-013
lastValidationStatus: passed
createdAt: '2026-12-30T22:57:57.456Z'
updatedAt: '2026-12-30T23:21:52.217Z'
---

Add a Planning Strategy drop down to the Repo UI and User Story UI.
The Planning Strategy drop down should contain the following options:
 - [Recommended] Plan and Verify iteratively
 - Plan and Verify (cancel if verification fails)
 - Plan only
 - No planning
The Development Strategy drop down should have the following options:
 - [Recommended] Develop, Build and Verify iteratively
 - Develop, Build and Verify (cancel if verification fails)
 - Develop and Build only
Add "<Use Repo default>" options to the Planning Strategy and Development Strategy drop downs in the User Story UI.
Default the Planning Strategy for Repos to "[Recommended] Plan and Verify iteratively"
Default the Development Strategy for Repos to "[Recommended] Develop, Build and Verify iteratively"
