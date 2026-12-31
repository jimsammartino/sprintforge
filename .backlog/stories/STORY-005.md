---
id: STORY-005
title: Ambiguity Strategy option
epicId: EPIC-001
sprintId: SPRINT-001
status: done
pipelineStage: released
priority: medium
model: repo_default
thinkingLevel: repo_default
planningStrategy: repo_default
developmentStrategy: repo_default
ambiguityStrategy: repo_default
labels: []
acceptanceCriteria:
  - id: AC-1
    text: A "Ambiguity Strategy" drop down is shown on the Repo and User Story UIs.
    met: true
    evidence: >-
      Ambiguity Strategy dropdown rendered on ManageReposModal (Add & Edit), WorkspaceModal, SettingsModal,
      CreateStoryModal, and StoryDrawer, backed by ambiguityStrategy across types.ts, store.ts, and server.ts.
  - id: AC-2
    text: >-
      The "Ambiguity Strategy" drop downs contain the outlined options, including the extra <Use Repo default> option
      specifically in the User Story's drop down.
    met: true
    evidence: >-
      REPO_AMBIGUITY_STRATEGY_OPTIONS provides '[Suggested] Ask me if you have any questions' (default) and 'Use your
      best judgment'; STORY_AMBIGUITY_STRATEGY_OPTIONS adds '<Use Repo default>' for User Stories only; strict Zod
      schemas reject 'repo_default' on Repo tools.
  - id: AC-3
    text: >-
      The appropriate direction is given to the implementing agent(s) when processing a User Story based on the
      "Ambiguity Strategy" option selected (or the inherited value from the Repo in the case of User Stories that have
      <Use Repo default> selected).
    met: true
    evidence: >-
      resolveStoryPipelineStrategies resolves story/repo ambiguity strategy into effectiveAmbiguityStrategy &
      askUserOnAmbiguity, surfaced in get_next_queued_story, summarizeStory, ui/src/prompts.ts, SKILL.md, AGENTS.md, and
      story-{planner,developer,verifier}.md.
  - id: AC-4
    text: >-
      When "Ask me if you have any questions" is selected, a UI options prompt is shown to the end user and processing
      of the User Story is suspended until a response is received from the end user; the end user's response is used as
      the final decision on said ambiguity.
    met: true
    evidence: >-
      Under ask_user, subagents pause with AMBIGUITIES_NEEDING_USER_INPUT (omitting VERDICT / holding finalization),
      orchestrator suspends without counting against maxReviewIterations or canceling single-pass verification, prompts
      via ask_question, uses the end user's response as final decision, logs via add_story_decision, and resumes via
      send_message.
  - id: AC-5
    text: All decisions made on ambiguities are logged to the Decisions Made section of the associated User Story.
    met: true
    evidence: >-
      Story.decisionsMade defaults to [] (omitted in YAML when empty), is append-only & idempotently logged via
      add_story_decision and record_execution_run decisions, preserved across update_story/save_story_plan, and rendered
      strictly read-only at the bottom of StoryDrawer.
validationCommands: []
planFilePath: C:\Users\jimsa\source\repos\Antigravity\sprintforge\.backlog\plans\STORY-005-plan.md
gitBranch: main
executionMode: current_chat
conversationId: 3a1fd4ae-601a-4664-bbf6-044b493fa6e3
lastRunId: RUN-040
lastValidationStatus: passed
releaseVersion: 0.6.0
releaseTag: v0.6.0
releaseCommit: ea599d91eba0d87259e328d5e553902b4de50d89
deploymentStatus: succeeded
completedAt: '2026-12-31T22:28:00.512Z'
createdAt: '2026-12-31T21:49:18.328Z'
updatedAt: '2026-12-31T22:28:09.733Z'
---

Add a "Decisions Made" list (defaults to empty) to the bottom of the User Story UI. This list is read-only for the end user.

Add a Ambiguity Strategy drop down to the Repo and User Story records and UIs.
The drop down should have the following options:
 - [Suggested] Ask me if you have any questions
 - Use your best judgment

Add this option to the User Story's drop down:
 - <Use Repo default>

Ensure that new Repos start with the "Ask me if you have any questions" option selected by default.

When processing a User Story, pass this choice down to the agents handling the processing. Have the agents report any jointly made or unilateral decisions to the orchestrator; have the orchestrator append those decisions to the "Decisions Made" list at the bottom of the associated User Story.
