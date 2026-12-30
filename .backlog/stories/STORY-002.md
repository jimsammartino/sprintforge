---
id: STORY-002
title: Add Planning Strategy and Development Strategy options to Repo UI and User Story UI
epicId: EPIC-001
sprintId: SPRINT-001
status: done
pipelineStage: released
priority: high
model: repo_default
thinkingLevel: high
planningStrategy: repo_default
developmentStrategy: repo_default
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
gitBranch: main
executionMode: current_chat
conversationId: 768b978b-15c3-48df-8ca8-6402feb86795
lastRunId: RUN-014
lastValidationStatus: passed
releaseVersion: 0.3.0
releaseTag: v0.3.0
releaseCommit: 06e99e86982148e19468211479974ef54783d9a5
deploymentStatus: succeeded
completedAt: '2026-12-30T23:23:34.260Z'
createdAt: '2026-12-30T22:57:57.456Z'
updatedAt: '2026-12-30T23:23:34.567Z'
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
