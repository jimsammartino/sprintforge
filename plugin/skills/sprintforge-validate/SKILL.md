---
name: sprintforge-validate
description: >-
  Independently validate a SprintForge user story's execution plan or feature
  branch code changes using the Verifier Agent and Build Agent, then record
  structured issues and per-criterion verdicts in .backlog/runs/.
---

# SprintForge Independent Verification Workflow

Use this workflow when running an on-demand verification pass on a User Story
outside the full automated queue pipeline.

## Step 1: Load Story & Config

Call `get_board_state` and `get_story_plan` for the story ID to gather the
story spec, acceptance criteria, attached story artifacts, git branch, worktree
path, and project build/test commands.

## Step 2: Run Verifier Agent (Code Review Mode)

Resolve `story.model` and `story.thinkingLevel` against Repo defaults
`config.model` and `config.thinkingLevel` (`"repo_default"` inherits the Repo
setting; `"conversation_default"` inherits the active conversation's model
family and/or thinking tier; `Gemini Carbon` with `xhigh` falls back to
`(High)`). Launch `invoke_subagent` with `TypeName: "story-verifier"` (setting
`Model` per those resolved settings, or omitting `Model` when both resolve to
`"conversation_default"`) in **Code Review Mode** (passing all attached User
Story artifacts alongside the story and plan) to audit the feature branch diff
against:
1. Potential bugs
2. Violations of architecture, coding standards, or other markdown docs
3. Inconsistencies with the User Story and acceptance criteria
4. Out-of-scope changes

Wait for it to finish and record its findings via `record_execution_run`
(`kind: "verify_code"`, `actor: "story-verifier"`, `issues`, `criterionVerdicts`).

## Step 3: Run Build Agent / Deterministic Checks

Call `run_validation_checks` (`kind: "build"`) or launch `story-builder` via
`invoke_subagent` (using the same resolved `Model` setting from Step 2) to
verify the feature branch builds and passes tests cleanly.

## Step 4: Refresh Board & Report

Update the story's `lastValidationStatus` and `status` (`in_review` if all
checks & verification pass, or `blocked` with `blockerReason` if issues were
found), call `open_board`, and present the findings clearly.
