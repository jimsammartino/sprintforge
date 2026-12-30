import type { BoardState, Epic, GitStrategy, Sprint, Story, ThinkingLevel } from '../../src/types';

function formatThinkingSpec(level?: ThinkingLevel): { label: string; suffix: string } {
  switch (level) {
    case 'low':
      return { label: 'Low', suffix: '(Low)' };
    case 'medium':
      return { label: 'Medium', suffix: '(Medium)' };
    case 'xhigh':
      return { label: 'Extra High', suffix: '(XHigh)' };
    case 'high':
    default:
      return { label: 'High', suffix: '(High)' };
  }
}

export type GeneratableArtifactType = 'process_diagram' | 'ui_wireframe';

function formatArtifactsSection(story: Story): string {
  if (!story.artifacts || story.artifacts.length === 0) return '';
  return `Attached Artifacts (MUST be read and reviewed by subagents working on this story):\n${story.artifacts
    .map((a) => `- [${a.id}] ${a.name}${a.kind ? ` (${a.kind})` : ''}: \`${a.filePath}\``)
    .join('\n')}`;
}

export function buildPlanEpicPrompt(board: BoardState, epic: Epic): string {
  return [
    `Use the \`sprintforge-plan\` workflow for workspace \`${board.workspacePath}\`.`,
    `Help me refine Epic ${epic.id} ("${epic.title}") into well-scoped, testable User Stories.`,
    epic.description ? `Epic description:\n${epic.description}` : '',
    epic.goals.length > 0 ? `Goals:\n${epic.goals.map((g) => `- ${g}`).join('\n')}` : '',
    `Inspect the codebase first, ask clarifying questions if any requirements are ambiguous, then create stories using the SprintForge MCP tools with explicit acceptance criteria and assign them to ${epic.id}.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function buildPlanSprintPrompt(board: BoardState, sprint: Sprint): string {
  return [
    `Use the \`sprintforge-plan\` workflow for workspace \`${board.workspacePath}\`.`,
    `Let's plan ${sprint.id} ("${sprint.name}").`,
    sprint.goal ? `Sprint Goal: ${sprint.goal}` : '',
    `Review the current backlog epics and stories in SprintForge, propose which stories belong in ${sprint.id} (or create missing ones), verify their acceptance criteria are objective and testable, and queue the agreed stories in execution order.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function buildRefineStoryPrompt(board: BoardState, story: Story): string {
  return [
    `Use the \`sprintforge-plan\` workflow for workspace \`${board.workspacePath}\`.`,
    `Help me refine User Story ${story.id} ("${story.title}") so it is ready to queue and execute.`,
    story.description ? `Current description:\n${story.description}` : 'Current description: (empty)',
    story.acceptanceCriteria.length > 0
      ? `Current acceptance criteria:\n${story.acceptanceCriteria.map((ac) => `- [${ac.id}] ${ac.text}`).join('\n')}`
      : 'Current acceptance criteria: (none yet)',
    formatArtifactsSection(story),
    `Inspect the relevant files in the codebase, clarify any gaps with me, then update ${story.id} via \`update_story\` with crisp acceptance criteria, validation commands, and status="ready".`,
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
  const thinking = formatThinkingSpec(story.thinkingLevel);

  return [
    `Use the \`sprintforge-execute\` multi-agent delivery pipeline to process User Story ${story.id} in workspace \`${board.workspacePath}\`.`,
    `Story: ${story.id} — ${story.title}`,
    `Thinking Level (Gemini): ${thinking.label} — explicitly set the \`Model\` parameter on EVERY \`invoke_subagent\` call for this story to the matching Gemini model variant ending in \`${thinking.suffix}\` (e.g. \`Gemini Neon ${thinking.suffix}\`, matching the active Gemini model family; if a family lacks \`(XHigh)\`, use \`(High)\`).`,
    `Execution Mode: ${mode} | Feature Branch Strategy: ${branchStrategy} | Base Branch: ${cfg?.defaultBaseBranch ?? 'main'} | Max Review Iterations: ${cfg?.maxReviewIterations ?? 3}`,
    cfg?.buildCommand ? `Build Command: \`${cfg.buildCommand}\`` : '',
    cfg?.testCommand ? `Test Command: \`${cfg.testCommand}\`` : '',
    cfg?.deployCommand ? `Deploy Command: \`${cfg.deployCommand}\`` : '',
    cfg?.versionFile ? `Version File: \`${cfg.versionFile}\` (tag prefix: \`${cfg.tagPrefix}\`)` : `Tag Prefix: \`${cfg?.tagPrefix ?? 'v'}\``,
    story.description ? `Description:\n${story.description}` : '',
    formatArtifactsSection(story),
    `Acceptance Criteria:\n${criteriaText}`,
    `Execute EVERY stage in order, waiting for each launched agent to finish before proceeding:`,
    `1. Create a new Git feature branch named for ${story.id} via \`prepare_story_git\` (\`requireFeatureBranch: true\`).`,
    `2. Launch **Planner Agent** (\`story-planner\`) to write an execution plan; save it via \`save_story_plan\`.`,
    `3. Launch **Verifier Agent** (\`story-verifier\`, Plan Review Mode) to audit the plan for (1) architecture/coding-standards/markdown-doc violations, (2) potential oversights/code issues, and (3) story misinterpretation. If any issues are found, send them back to the Planner Agent and re-verify until approved.`,
    `4. Launch **Developer Agent** (\`story-developer\`) to execute the approved plan in the new feature branch.`,
    `5. Launch **Verifier Agent** (\`story-verifier\`, Code Review Mode) to audit the feature-branch changes for potential bugs, architecture/coding-standards/markdown-doc violations, story inconsistencies, and out-of-scope edits. If any issues are found, send them back to the Developer Agent and re-verify until approved.`,
    `6. Launch **Build Agent** (\`story-builder\`) to build and test the feature branch and document any build errors/failures. If any issues are found, send them back to the Developer Agent until the build is clean.`,
    `7. Launch **Release Agent** (\`story-releaser\`) to follow the repository's \`DEPLOY.md\` runbook if present (or standard commit, merge, push, version tag, and \`deployCommand\` otherwise) and report the exact deployment outcome.`,
    `8. Record every stage run via \`record_execution_run\`, update ${story.id}'s final status according to the Release Agent's deployment outcome (\`done\` on success, \`blocked\` on failure), and call \`open_board\`.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function buildRunQueuePrompt(board: BoardState, sprintId?: string): string {
  const queued = board.queue.filter((s) => (!sprintId ? true : s.sprintId === sprintId));
  const list = queued
    .map((s, idx) => {
      const t = formatThinkingSpec(s.thinkingLevel);
      return `${idx + 1}. ${s.id}: ${s.title} [Thinking: ${t.label} -> ${t.suffix}]`;
    })
    .join('\n');
  return [
    `Use the \`sprintforge-execute\` multi-agent delivery pipeline to process the queued SprintForge stories sequentially in workspace \`${board.workspacePath}\`.`,
    sprintId ? `Scope: Sprint ${sprintId}` : 'Scope: All queued stories',
    `Current Queue:\n${list}`,
    `For each queued story in order: claim it via \`get_next_queued_story\` (\`claim: true\`), read its \`thinkingLevel\` (default \`high\`) and explicitly pass the matching Gemini Thinking level \`Model\` variant (\`(Low)\`, \`(Medium)\`, \`(High)\`, or \`(XHigh)\`) on EVERY \`invoke_subagent\` call for that story, create its named feature branch, and run the complete pipeline (Planner Agent ↔ Verifier Agent → Developer Agent ↔ Verifier Agent → Build Agent ↔ Developer Agent → Release Agent commit/merge/push/tag/deploy → update story status from deployment outcome). Stop and report immediately if any story becomes \`blocked\`.`,
  ].join('\n\n');
}

export function buildValidateStoryPrompt(board: BoardState, story: Story): string {
  const criteriaText =
    story.acceptanceCriteria.length > 0
      ? story.acceptanceCriteria.map((ac) => `- [${ac.id}] ${ac.text}`).join('\n')
      : '(None listed — inspect diff against story title/description.)';

  const thinking = formatThinkingSpec(story.thinkingLevel);
  return [
    `Use the \`sprintforge-validate\` workflow to independently verify User Story ${story.id} ("${story.title}") in workspace \`${board.workspacePath}\`.`,
    `Thinking Level (Gemini): ${thinking.label} — pass the matching Gemini \`${thinking.suffix}\` \`Model\` variant on \`invoke_subagent\` calls.`,
    story.gitBranch ? `Branch: ${story.gitBranch}` : '',
    story.worktreePath ? `Worktree: ${story.worktreePath}` : '',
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
