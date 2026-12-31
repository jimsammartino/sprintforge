import { formatModelLabel, formatThinkingLabel, resolveStoryModelConfig } from '../../src/models';
import {
  formatAmbiguityStrategyLabel,
  formatAmbiguityStrategyShortLabel,
  formatDevelopmentStrategyLabel,
  formatDevelopmentStrategyShortLabel,
  formatPlanningStrategyLabel,
  formatPlanningStrategyShortLabel,
  resolveStoryPipelineStrategies,
} from '../../src/strategies';
import type {
  BoardState,
  Epic,
  ExecutionMode,
  GitStrategy,
  ResolvedStoryModelConfig,
  ResolvedStoryPipelineStrategies,
  Sprint,
  Story,
} from '../../src/types';

function formatStrategyDirective(resolved: ResolvedStoryPipelineStrategies): string {
  const planningSource =
    resolved.storyPlanningStrategy === 'repo_default'
      ? `${formatPlanningStrategyLabel(resolved.storyPlanningStrategy)} (inherited from Repo: ${formatPlanningStrategyLabel(resolved.effectivePlanningStrategy)})`
      : formatPlanningStrategyLabel(resolved.effectivePlanningStrategy);
  const developmentSource =
    resolved.storyDevelopmentStrategy === 'repo_default'
      ? `${formatDevelopmentStrategyLabel(resolved.storyDevelopmentStrategy)} (inherited from Repo: ${formatDevelopmentStrategyLabel(resolved.effectiveDevelopmentStrategy)})`
      : formatDevelopmentStrategyLabel(resolved.effectiveDevelopmentStrategy);
  const ambiguitySource =
    resolved.storyAmbiguityStrategy === 'repo_default'
      ? `${formatAmbiguityStrategyLabel(resolved.storyAmbiguityStrategy)} (inherited from Repo: ${formatAmbiguityStrategyLabel(resolved.effectiveAmbiguityStrategy)})`
      : formatAmbiguityStrategyLabel(resolved.effectiveAmbiguityStrategy);
  return `Planning Strategy: ${planningSource} | Development Strategy: ${developmentSource} | Ambiguity Strategy: ${ambiguitySource}`;
}

function formatDecisionsMadeSection(story: Story): string {
  if (!story.decisionsMade || story.decisionsMade.length === 0) return '';
  return `Prior Decisions Made (authoritative — subagents MUST honor these and MUST NOT re-ask already-decided ambiguities):\n${story.decisionsMade
    .map(
      (d) =>
        `- [${d.id}] (${d.source}) Question: ${d.question} -> Decision: ${d.decision}${d.rationale ? ` (Rationale: ${d.rationale})` : ''}`
    )
    .join('\n')}`;
}

function formatAmbiguityDirective(resolved: ResolvedStoryPipelineStrategies, storyId: string): string {
  if (resolved.effectiveAmbiguityStrategy === 'ask_user') {
    return [
      `Ambiguity Handling Direction (\`ask_user\` — \`${formatAmbiguityStrategyLabel('ask_user')}\`):`,
      `- Pass \`Ambiguity Strategy: ask_user ([Suggested] Ask me if you have any questions)\` (along with any prior Decisions Made) down to EVERY handling subagent (\`story-planner\`, \`story-developer\`, \`story-verifier\`).`,
      `- Whenever a subagent encounters a genuine ambiguity, instruct it to pause instead of guessing (without finalizing the Execution Plan, implementing the ambiguous area, or emitting a \`VERDICT:\` block) and return a structured \`AMBIGUITIES_NEEDING_USER_INPUT\` section listing each clarifying question and 2+ concrete clickable options (placing the best option first prefixed with \`(Recommended)\`).`,
      `- Upon receiving \`AMBIGUITIES_NEEDING_USER_INPUT\`, **suspend processing of ${storyId}** (this pause does **NOT** count against \`maxReviewIterations\` and does **NOT** trigger \`plan_verify_once\` or \`develop_build_verify_once\` cancellation), invoke the \`ask_question\` UI options prompt tool so the end user sees clickable option buttons, and wait until a response is received. Treat the end user's response as the final decision on that ambiguity, log it immediately via \`add_story_decision\` (\`storyId: "${storyId}"\`, \`source: "joint"\`, \`question\`, \`decision\`, \`actor\`, \`stage\`, \`rationale\`) and call \`open_board\`, then send the final decision back to the paused agent via \`send_message\` to resume.`,
      `- When any subagent finishes and returns a \`DECISIONS_MADE\` section, append any newly made decisions to ${storyId} via \`add_story_decision\` (or \`record_execution_run\` \`decisions\`), **skipping decisions already recorded during the \`ask_question\` suspend-resume step or earlier stages** (note: \`add_story_decision\` also deduplicates idempotently), then call \`open_board\`.`,
    ].join('\n');
  }
  return [
    `Ambiguity Handling Direction (\`best_judgment\` — \`${formatAmbiguityStrategyLabel('best_judgment')}\`):`,
    `- Pass \`Ambiguity Strategy: best_judgment (Use your best judgment)\` (along with any prior Decisions Made) down to EVERY handling subagent (\`story-planner\`, \`story-developer\`, \`story-verifier\`).`,
    `- Instruct subagents to resolve ambiguities autonomously using their best judgment without pausing to ask the end user, and to report every unilateral decision in a \`DECISIONS_MADE\` section (question, final decision, rationale, \`source: unilateral\`).`,
    `- Whenever any subagent finishes and reports decisions in \`DECISIONS_MADE\`, append every newly reported decision (skipping any already logged in prior stages) to ${storyId}'s **Decisions Made** list via \`add_story_decision\` (or \`record_execution_run\` \`decisions\`) and call \`open_board\`.`,
  ].join('\n');
}

function formatModelDirective(
  resolved: ResolvedStoryModelConfig,
  opts?: { scopeLabel?: string; repoOnly?: boolean }
): string {
  const scopeLabel = opts?.scopeLabel ?? 'this story';
  const repoOnly = opts?.repoOnly ?? false;
  const modelSource = repoOnly
    ? formatModelLabel(resolved.effectiveModel)
    : resolved.storyModel === 'repo_default'
      ? `${formatModelLabel(resolved.storyModel)} (inherited from Repo: ${formatModelLabel(resolved.effectiveModel)})`
      : formatModelLabel(resolved.effectiveModel);
  const thinkingSource = repoOnly
    ? formatThinkingLabel(resolved.effectiveThinkingLevel)
    : resolved.storyThinkingLevel === 'repo_default'
      ? `${formatThinkingLabel(resolved.storyThinkingLevel)} (inherited from Repo: ${formatThinkingLabel(resolved.effectiveThinkingLevel)})`
      : formatThinkingLabel(resolved.effectiveThinkingLevel);

  const summary = `Model: ${modelSource} | Thinking Level: ${thinkingSource}`;

  // Case A: Both concrete
  if (resolved.subagentModel) {
    const fallbackNote = resolved.xhighFallbackApplied
      ? ` (\`Gemini Carbon\` does not support \`(XHigh)\`, so \`(High)\` is used)`
      : '';
    return `${summary} — explicitly set the \`Model\` parameter on EVERY \`invoke_subagent\` call for ${scopeLabel} to \`${resolved.subagentModel}\`${fallbackNote}.`;
  }

  // Case B: Concrete effectiveModel, effectiveThinkingLevel === 'conversation_default'
  if (resolved.effectiveModel !== 'conversation_default') {
    const carbonNote =
      resolved.effectiveModel === 'Gemini Carbon'
        ? ` (if the active conversation uses \`(XHigh)\`, fall back to \`Gemini Carbon (High)\`)`
        : '';
    return `${summary} — explicitly set the \`Model\` parameter on EVERY \`invoke_subagent\` call for ${scopeLabel} to \`${resolved.effectiveModel}\` paired with the active conversation's current Thinking tier suffix (e.g. \`${resolved.effectiveModel} (High)\`)${carbonNote}.`;
  }

  // Case C: effectiveModel === 'conversation_default', concrete effectiveThinkingLevel
  if (resolved.thinkingSuffix) {
    return `${summary} — explicitly set the \`Model\` parameter on EVERY \`invoke_subagent\` call for ${scopeLabel} to the active conversation's Gemini model family with suffix \`${resolved.thinkingSuffix}\` (e.g. \`Gemini Neon ${resolved.thinkingSuffix}\`; if the active family lacks \`(XHigh)\`, fall back to \`(High)\`).`;
  }

  // Case D: Both 'conversation_default'
  return `${summary} — omit the \`Model\` parameter on \`invoke_subagent\` calls (or inherit the active conversation's current model and thinking level unchanged).`;
}

export type GeneratableArtifactType = 'process_diagram' | 'ui_wireframe';

function formatArtifactsSection(story: Story): string {
  if (!story.artifacts || story.artifacts.length === 0) return '';
  return `Attached Artifacts (MUST be read and reviewed by subagents working on this story):\n${story.artifacts
    .map((a) => `- [${a.id}] ${a.name}${a.kind ? ` (${a.kind})` : ''}: \`${a.filePath}\``)
    .join('\n')}`;
}

function formatDependsOnSection(board: BoardState, story: Story): string {
  if (!story.dependsOn || story.dependsOn.length === 0) return '';
  const byId = new Map(board.stories.map((s) => [s.id, s]));
  const lines = story.dependsOn.map((depId) => {
    const dep = byId.get(depId);
    if (!dep) return `- ${depId} (missing — MUST be resolved before processing)`;
    const stateNote = dep.status === 'done' ? 'done' : `${dep.status} — incomplete`;
    return `- ${dep.id}: ${dep.title} (${stateNote})`;
  });
  return `Depends On User Stories (ALL must have status="done" before processing this story):\n${lines.join('\n')}`;
}

function formatEpicArtifactsSection(epic: Epic): string {
  if (!epic.artifacts || epic.artifacts.length === 0) return '';
  return `Attached Epic Artifacts (MUST be read and reviewed in full):\n${epic.artifacts
    .map((a) => `- [${a.id}] ${a.name}${a.kind ? ` (${a.kind})` : ''}: \`${a.filePath}\``)
    .join('\n')}`;
}

export function buildPlanEpicPrompt(board: BoardState, epic: Epic): string {
  return [
    `Use the \`sprintforge-plan\` workflow for workspace \`${board.workspacePath}\`.`,
    `Help me refine Epic ${epic.id} ("${epic.title}") into well-scoped, testable User Stories.`,
    epic.description ? `Epic description:\n${epic.description}` : '',
    epic.goals.length > 0 ? `Goals:\n${epic.goals.map((g) => `- ${g}`).join('\n')}` : '',
    formatEpicArtifactsSection(epic),
    `Inspect the codebase first, ask clarifying questions if any requirements are ambiguous, then create prerequisite stories first and pass \`dependsOn: ["STORY-xxx", ...]\` on dependent stories using the SprintForge MCP tools (\`create_story\`) with explicit acceptance criteria and assign them to ${epic.id}.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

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
): string {
  const initialStatus = options.initialStatus ?? 'draft';
  const sprintId = options.sprintId || undefined;
  const dispatchTarget: ExecutionMode = options.dispatchTarget ?? 'current_chat';
  const runSelfAudit = options.runSelfAudit ?? true;

  const resolvedModel = resolveStoryModelConfig(
    { model: 'repo_default', thinkingLevel: 'repo_default' },
    board.config
  );
  const targetSprint = sprintId ? board.sprints.find((s) => s.id === sprintId) : undefined;
  const existingEpicStories = board.stories.filter((s) => s.epicId === epic.id);
  const artifactsSection = formatEpicArtifactsSection(epic) || 'Attached Epic Artifacts: (none)';

  return [
    `Use the \`sprintforge-plan\` autonomous Epic-to-User-Stories generation workflow for workspace \`${board.workspacePath}\`.`,
    `Epic: ${epic.id} — ${epic.title} (Status: ${epic.status} | Priority: ${epic.priority})`,
    epic.description ? `Epic Description:\n${epic.description}` : 'Epic Description: (none)',
    epic.goals.length > 0
      ? `Epic Goals:\n${epic.goals.map((g) => `- ${g}`).join('\n')}`
      : 'Epic Goals: (none listed)',
    artifactsSection,
    targetSprint
      ? `Target Sprint: ${targetSprint.id} — ${targetSprint.name}${targetSprint.goal ? ` (Goal: ${targetSprint.goal})` : ''}`
      : sprintId
        ? `Target Sprint: ${sprintId}`
        : 'Target Sprint: (Backlog / None)',
    `Initial Story Status: \`${initialStatus}\` | Dispatch Mode: \`${dispatchTarget}\` | Pre-Creation Self-Audit: ${runSelfAudit ? 'enabled (`runSelfAudit: true`)' : 'disabled (`runSelfAudit: false`)'}`,
    formatModelDirective(resolvedModel, { scopeLabel: 'this Epic story generation', repoOnly: true }),
    existingEpicStories.length > 0
      ? `Existing Stories Already Assigned to ${epic.id} (do NOT duplicate):\n${existingEpicStories
          .map((s) => `- ${s.id}: ${s.title} (${s.status})`)
          .join('\n')}`
      : '',
    `Instructions:`,
    `1. Call \`get_board_state\` for \`${board.workspacePath}\` (if needed for the latest state) and launch a subagent via \`invoke_subagent\` with \`TypeName: "epic-story-generator"\` and \`Role: "Epic Story Generator"\`, strictly honoring the Repo Model & Thinking Level directive above.`,
    `2. Pass the full Epic details (${epic.id}), all attached Epic artifact file paths, workspace path (\`${board.workspacePath}\`), target initial status (\`${initialStatus}\`), target sprint (${sprintId ? `\`${sprintId}\`` : 'none'}), existing backlog context, and \`runSelfAudit: ${runSelfAudit}\` to \`epic-story-generator\`.`,
    `3. Wait for \`epic-story-generator\` to deeply review all available resources — the Epic's description and goals, every attached Epic artifact, the repository codebase and markdown documentation (\`README.md\`, \`AGENTS.md\`, \`ARCHITECTURE.md\`, design docs, and tests), and all existing \`.backlog/\` Epics/Sprints/Stories (to strictly prevent duplicates) — decompose the Epic into right-sized, vertical-slice User Stories in **strict dependency/execution order** with clear In-Scope / Out-of-Scope boundaries, a populated \`dependsOn\` array referencing existing \`STORY-xxx\` IDs and/or strictly earlier generated stories (\`"order:<N>"\` or exact prior story title), and objective, testable Acceptance Criteria${runSelfAudit ? ', perform its completeness & dependency-ordering self-audit to catch missed Epic goals, overlaps, or ordering gaps,' : ' (skipping the optional self-audit since it is disabled),'} and return the final ordered story set.`,
    `4. Automatically create EVERY returned User Story **sequentially in exact dependency order** via \`create_story\` with \`workspacePath: "${board.workspacePath}"\`, \`epicId: "${epic.id}"\`, ${sprintId ? `\`sprintId: "${sprintId}"\`, ` : ''}\`status: "${initialStatus}"\`, \`priority\`, \`title\`, \`description\` (including clear In-Scope / Out-of-Scope boundaries and dependency notes), \`labels\`, \`dependsOn\` (resolved to real \`STORY-xxx\` IDs), \`acceptanceCriteria\` (objective, testable), and optional \`validationCommands\`. After each \`create_story\` call, **capture the real \`STORY-xxx\` ID returned** (mapping each story's \`order\` and exact \`title\` → \`STORY-xxx\`) and resolve each subsequent story's \`dependsOn\` entries (\`"order:<N>"\`, prior story title, or existing \`STORY-xxx\` ID) into real \`STORY-xxx\` IDs passed via \`dependsOn: ["STORY-xxx", ...]\` so every generated User Story has its **Depends On User Stories** list automatically populated.`,
    `5. Call \`open_board\` with \`workspacePath: "${board.workspacePath}"\`, \`view: "board"\`, and \`selectedEpicId: "${epic.id}"\` so the newly created stories appear immediately on the board.`,
    `6. **Do NOT queue or auto-execute any generated User Stories.** Stop after creating all stories, refreshing the board, and summarizing the created stories in dependency order for developer review.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function buildPlanSprintPrompt(board: BoardState, sprint: Sprint): string {
  return [
    `Use the \`sprintforge-plan\` workflow for workspace \`${board.workspacePath}\`.`,
    `Let's plan ${sprint.id} ("${sprint.name}").`,
    sprint.goal ? `Sprint Goal: ${sprint.goal}` : '',
    `Review the current backlog epics and stories in SprintForge, propose which stories belong in ${sprint.id} (or create missing ones, setting \`dependsOn: ["STORY-xxx", ...]\` on any dependent stories), verify their acceptance criteria are objective and testable, and queue the agreed stories respecting \`dependsOn\` prerequisite ordering.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function buildRefineStoryPrompt(board: BoardState, story: Story): string {
  return [
    `Use the \`sprintforge-plan\` workflow for workspace \`${board.workspacePath}\`.`,
    `Help me refine User Story ${story.id} ("${story.title}") so it is ready to queue and execute.`,
    story.description ? `Current description:\n${story.description}` : 'Current description: (empty)',
    formatDependsOnSection(board, story),
    story.acceptanceCriteria.length > 0
      ? `Current acceptance criteria:\n${story.acceptanceCriteria.map((ac) => `- [${ac.id}] ${ac.text}`).join('\n')}`
      : 'Current acceptance criteria: (none yet)',
    formatArtifactsSection(story),
    `Inspect the relevant files in the codebase, clarify any gaps with me, then update ${story.id} via \`update_story\` with crisp acceptance criteria, \`dependsOn\` (if prerequisite User Stories exist), validation commands, and status="ready".`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function buildExecuteStoryPrompt(
  board: BoardState,
  story: Story,
  effectiveStrategy: GitStrategy,
  mode: 'current_chat' | 'background_chat'
): string {
  const cfg = board.config;
  const criteriaText =
    story.acceptanceCriteria.length > 0
      ? story.acceptanceCriteria.map((ac) => `- [${ac.id}] ${ac.text}`).join('\n')
      : '(No explicit criteria listed — verify requirements from description and record criteria before finishing.)';

  const branchStrategy = effectiveStrategy === 'git_worktree' ? 'git_worktree' : 'feature_branch';
  const resolvedModel = resolveStoryModelConfig(story, board.config);
  const resolvedStrategies = resolveStoryPipelineStrategies(story, board.config);

  const stageSteps: string[] = [
    `Verify that every User Story listed in \`${story.id}.dependsOn\` has \`status: "done"\` before creating a branch or running any stage (\`prepare_story_git\` enforces this gate and refuses if any dependency is incomplete; if any dependency is incomplete, stop and report the unmet dependencies clearly).`,
    `Create a new Git feature branch named for ${story.id} via \`prepare_story_git\` (\`requireFeatureBranch: true\`).`,
  ];

  switch (resolvedStrategies.effectivePlanningStrategy) {
    case 'plan_verify_iterative':
      stageSteps.push(
        `Launch **Planner Agent** (\`story-planner\`) to write an execution plan; save it via \`save_story_plan\`.`,
        `Launch **Verifier Agent** (\`story-verifier\`, Plan Review Mode) to audit the plan for (1) architecture/coding-standards/markdown-doc violations, (2) potential oversights/code issues, and (3) story misinterpretation. If any issues are found, send them back to the Planner Agent and re-verify iteratively (up to \`maxReviewIterations\`) until \`VERDICT: APPROVED\`.`
      );
      break;
    case 'plan_verify_once':
      stageSteps.push(
        `Launch **Planner Agent** (\`story-planner\`) to write an execution plan; save it via \`save_story_plan\`.`,
        `Launch **Verifier Agent** (\`story-verifier\`, Plan Review Mode) **once** (single pass — do NOT loop). If \`VERDICT: ISSUES_FOUND\`, record the failed \`verify_plan\` run via \`record_execution_run\`, mark ${story.id} \`status: "blocked"\` with \`pipelineStage: "failed"\` and a clear \`blockerReason\`, call \`open_board\`, and **cancel/stop processing immediately** (do NOT send issues back to the Planner Agent or proceed to Development).`
      );
      break;
    case 'plan_only':
      stageSteps.push(
        `Launch **Planner Agent** (\`story-planner\`) to write an execution plan; save it via \`save_story_plan\` (\`pipelineStage: "developing"\`). **Skip Plan Verification (\`story-verifier\` Plan Review Mode) completely** and proceed directly to Development.`
      );
      break;
    case 'no_planning':
      stageSteps.push(
        `**Skip Planning (\`story-planner\`) and Plan Verification (\`story-verifier\` Plan Review Mode) completely** — proceed directly from Feature Branch to Development.`
      );
      break;
  }

  if (resolvedStrategies.runPlanner) {
    const planAdj = resolvedStrategies.runPlanVerifier ? 'approved' : 'saved';
    stageSteps.push(
      `Launch **Developer Agent** (\`story-developer\`) to execute the ${planAdj} execution plan in the new feature branch.`
    );
  } else {
    stageSteps.push(
      `Launch **Developer Agent** (\`story-developer\`) to implement ${story.id} directly in the new feature branch from the User Story description, acceptance criteria, attached artifacts, and repository documentation (no execution plan file exists under \`No planning\`).`
    );
  }

  switch (resolvedStrategies.effectiveDevelopmentStrategy) {
    case 'develop_build_verify_iterative':
      stageSteps.push(
        `Launch **Verifier Agent** (\`story-verifier\`, Code Review Mode) to audit the feature-branch changes for potential bugs, architecture/coding-standards/markdown-doc violations, story inconsistencies, and out-of-scope edits. If any issues are found, send them back to the Developer Agent and re-verify iteratively (up to \`maxReviewIterations\`) until \`VERDICT: APPROVED\`.`,
        `Launch **Build Agent** (\`story-builder\`) to build and test the feature branch and document any build errors/failures. If any issues are found, send them back to the Developer Agent (re-verifying code if changed materially) and re-run Build Agent iteratively (up to \`maxReviewIterations\`) until \`VERDICT: PASSED\`.`
      );
      break;
    case 'develop_build_verify_once':
      stageSteps.push(
        `Launch **Verifier Agent** (\`story-verifier\`, Code Review Mode) **once** (single pass — do NOT loop). If \`VERDICT: ISSUES_FOUND\`, record the failed \`verify_code\` run via \`record_execution_run\`, mark ${story.id} \`status: "blocked"\` with \`pipelineStage: "failed"\` and a clear \`blockerReason\`, call \`open_board\`, and **cancel/stop processing immediately** (do NOT loop back to the Developer Agent).`,
        `Launch **Build Agent** (\`story-builder\`) **once** (single pass — do NOT loop) to build and test the feature branch. If \`VERDICT: ISSUES_FOUND\`, record the failed \`build\` run via \`record_execution_run\`, mark ${story.id} \`status: "blocked"\` with \`pipelineStage: "failed"\` and a clear \`blockerReason\`, call \`open_board\`, and **cancel/stop processing immediately** (do NOT loop back to the Developer Agent).`
      );
      break;
    case 'develop_build_only':
      stageSteps.push(
        `**Skip Code Verification (\`story-verifier\` Code Review Mode) completely.** Launch **Build Agent** (\`story-builder\`) to build and test the feature branch and document any build errors/failures. If any build or test failures are found, send them back to the Developer Agent and re-run the Build Agent iteratively (up to \`maxReviewIterations\`, without invoking Code Verifier) until \`VERDICT: PASSED\`.`
      );
      break;
  }

  stageSteps.push(
    `Launch **Release Agent** (\`story-releaser\`) to follow the repository's \`DEPLOY.md\` runbook if present (or standard commit, merge, push, version tag, and \`deployCommand\` otherwise) and report the exact deployment outcome.`,
    `Record every executed stage run via \`record_execution_run\`, ensure all jointly made and unilateral ambiguity decisions reported by subagents are logged to ${story.id}'s Decisions Made list via \`add_story_decision\` (or \`record_execution_run\` \`decisions\`), update ${story.id}'s final status according to the Release Agent's deployment outcome (\`done\` on success, \`blocked\` on failure), and call \`open_board\`.`
  );

  const numberedSteps = stageSteps.map((step, i) => `${i + 1}. ${step}`);

  return [
    `Use the \`sprintforge-execute\` multi-agent delivery pipeline to process User Story ${story.id} in workspace \`${board.workspacePath}\`.`,
    `Story: ${story.id} — ${story.title}`,
    formatModelDirective(resolvedModel),
    formatStrategyDirective(resolvedStrategies),
    formatAmbiguityDirective(resolvedStrategies, story.id),
    `Execution Mode: ${mode} | Feature Branch Strategy: ${branchStrategy} | Base Branch: ${cfg?.defaultBaseBranch ?? 'main'} | Max Review Iterations: ${cfg?.maxReviewIterations ?? 3}`,
    cfg?.buildCommand ? `Build Command: \`${cfg.buildCommand}\`` : '',
    cfg?.testCommand ? `Test Command: \`${cfg.testCommand}\`` : '',
    cfg?.deployCommand ? `Deploy Command: \`${cfg.deployCommand}\`` : '',
    cfg?.versionFile ? `Version File: \`${cfg.versionFile}\` (tag prefix: \`${cfg.tagPrefix}\`)` : `Tag Prefix: \`${cfg?.tagPrefix ?? 'v'}\``,
    story.description ? `Description:\n${story.description}` : '',
    formatDependsOnSection(board, story),
    formatArtifactsSection(story),
    formatDecisionsMadeSection(story),
    `Acceptance Criteria:\n${criteriaText}`,
    `Execute EVERY stage below in order according to the resolved Planning Strategy, Development Strategy, and Ambiguity Strategy, waiting for each launched agent to finish before proceeding:`,
    ...numberedSteps,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function buildRunQueuePrompt(board: BoardState, sprintId?: string): string {
  const queued = board.queue.filter((s) => (!sprintId ? true : s.sprintId === sprintId));
  const list = queued
    .map((s, idx) => {
      const r = resolveStoryModelConfig(s, board.config);
      const strat = resolveStoryPipelineStrategies(s, board.config);
      const target = r.subagentModel
        ? r.subagentModel
        : r.effectiveModel !== 'conversation_default'
          ? `${r.effectiveModel} + conversation thinking`
          : r.thinkingSuffix
            ? `conversation model ${r.thinkingSuffix}`
            : 'conversation default (omit Model)';
      const depsSuffix =
        s.dependsOn && s.dependsOn.length > 0 ? ` | Depends On: ${s.dependsOn.join(', ')}` : '';
      return `${idx + 1}. ${s.id}: ${s.title} [Model: ${formatModelLabel(r.storyModel)}, Thinking: ${formatThinkingLabel(r.storyThinkingLevel)} -> ${target} | Plan: ${formatPlanningStrategyShortLabel(strat.effectivePlanningStrategy)} | Dev: ${formatDevelopmentStrategyShortLabel(strat.effectiveDevelopmentStrategy)} | Ambiguity: ${formatAmbiguityStrategyShortLabel(strat.effectiveAmbiguityStrategy)}${depsSuffix}]`;
    })
    .join('\n');
  return [
    `Use the \`sprintforge-execute\` multi-agent delivery pipeline to process the queued SprintForge stories sequentially in workspace \`${board.workspacePath}\`.`,
    sprintId ? `Scope: Sprint ${sprintId}` : 'Scope: All queued stories',
    `Current Queue:\n${list}`,
    `For each queued story in order: claim the next runnable story via \`get_next_queued_story\` (\`claim: true\`, which automatically skips queued stories whose \`dependsOn\` prerequisites are not yet \`done\`). If \`get_next_queued_story\` returns \`story: null\` with \`blockedByDependencies\`, stop and report the unmet dependencies clearly to the user. Otherwise inspect both \`effectiveModelConfig\` and \`effectivePipelineStrategies\` (resolving \`repo_default\` against Repo \`config.model\`, \`config.thinkingLevel\`, \`config.planningStrategy\`, \`config.developmentStrategy\`, and \`config.ambiguityStrategy\`; honoring \`conversation_default\` and applying \`Gemini Carbon\` \`(XHigh)\` → \`(High)\` fallback). On EVERY \`invoke_subagent\` call apply the 4-case Model rule: (A) both concrete → pass \`effectiveModelConfig.subagentModel\`; (B) concrete model + \`conversation_default\` thinking → pass that model with the active conversation's thinking suffix; (C) \`conversation_default\` model + concrete thinking → pass the active conversation's Gemini family with \`thinkingSuffix\`; (D) both \`conversation_default\` → omit \`Model\`. Pass \`effectiveAmbiguityStrategy\` (\`ask_user\` vs \`best_judgment\`) and any prior \`story.decisionsMade\` down to every handling subagent: when \`ask_user\` is effective and a subagent pauses with \`AMBIGUITIES_NEEDING_USER_INPUT\`, suspend processing of the story (without counting against \`maxReviewIterations\` or triggering \`plan_verify_once\` / \`develop_build_verify_once\` cancellation), show a UI options prompt via \`ask_question\` and wait for the end user's response, log the user's final decision via \`add_story_decision\` (\`source: "joint"\`) + \`open_board\`, and resume the agent via \`send_message\`; in both modes, append all newly reported joint/unilateral decisions from \`DECISIONS_MADE\` via \`add_story_decision\` (or \`record_execution_run\` \`decisions\`) and refresh with \`open_board\`. Create the story's named feature branch and execute each story strictly according to its resolved \`effectivePlanningStrategy\` (\`plan_verify_iterative\`, \`plan_verify_once\`, \`plan_only\`, or \`no_planning\`), \`effectiveDevelopmentStrategy\` (\`develop_build_verify_iterative\`, \`develop_build_verify_once\`, or \`develop_build_only\`), and \`effectiveAmbiguityStrategy\` (\`ask_user\` or \`best_judgment\`) per \`sprintforge-execute\`, followed by Release Agent commit/merge/push/tag/deploy and final story status update. Stop and report immediately if any story becomes \`blocked\`.`,
  ].join('\n\n');
}

export function buildValidateStoryPrompt(board: BoardState, story: Story): string {
  const criteriaText =
    story.acceptanceCriteria.length > 0
      ? story.acceptanceCriteria.map((ac) => `- [${ac.id}] ${ac.text}`).join('\n')
      : '(None listed — inspect diff against story title/description.)';

  const resolvedModel = resolveStoryModelConfig(story, board.config);
  return [
    `Use the \`sprintforge-validate\` workflow to independently verify User Story ${story.id} ("${story.title}") in workspace \`${board.workspacePath}\`.`,
    formatModelDirective(resolvedModel),
    story.gitBranch ? `Branch: ${story.gitBranch}` : '',
    story.worktreePath ? `Worktree: ${story.worktreePath}` : '',
    formatDependsOnSection(board, story),
    formatArtifactsSection(story),
    `Acceptance Criteria to verify:\n${criteriaText}`,
    `Launch **Verifier Agent** (\`story-verifier\`, Code Review Mode) and **Build Agent** (\`story-builder\` / \`run_validation_checks\`) to audit bugs, architecture/coding-standards/markdown-doc violations, story inconsistencies, out-of-scope edits, and build health, then record findings via \`record_execution_run\` and refresh the board.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function buildGenerateArtifactPrompt(
  board: BoardState,
  story: Story,
  artifactType: GeneratableArtifactType
): string {
  const label = artifactType === 'process_diagram' ? 'Process Diagram' : 'UI Wireframe';
  const criteriaText =
    story.acceptanceCriteria.length > 0
      ? story.acceptanceCriteria.map((ac) => `- [${ac.id}] ${ac.text}`).join('\n')
      : '(None listed yet — derive details from title and description.)';

  return [
    `Generate a **${label}** artifact for SprintForge User Story ${story.id} ("${story.title}") in workspace \`${board.workspacePath}\`.`,
    story.description ? `Description:\n${story.description}` : '',
    formatDependsOnSection(board, story),
    `Acceptance Criteria:\n${criteriaText}`,
    formatArtifactsSection(story),
    `Instructions:`,
    `1. Launch a subagent using \`invoke_subagent\` with \`TypeName: "story-artifact-generator"\` and \`Role: "${label} Generator"\`.`,
    `2. Pass the full User Story (${story.id}), workspace path (\`${board.workspacePath}\`), existing artifacts (if any), and requested artifact type \`${artifactType}\` (${label}) to the subagent.`,
    `3. Wait for the subagent to read the User Story and relevant codebase files and generate the ${label} inside \`.backlog/artifacts/${story.id}/\`.`,
    `4. Attach the generated file to ${story.id} by calling \`add_story_artifact\` with \`workspacePath: "${board.workspacePath}"\`, \`storyId: "${story.id}"\`, \`sourcePath\` set to the generated file path, \`name\` set to a clear title (e.g. "${story.id} ${label}"), \`kind: "${artifactType}"\`, and \`generated: true\`.`,
    `5. Call \`open_board\` with \`selectedStoryId: "${story.id}"\` so the newly attached artifact immediately appears in the User Story's Artifacts section.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}
