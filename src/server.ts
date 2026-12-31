import fs from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { formatUnmetDependencyItem, getUnmetDependencies } from './dependencies.js';
import {
  getDiffSummary,
  inspectGit,
  prepareStoryGit,
  releaseStoryGit,
  runShellCheck,
  storyBranchName,
} from './git.js';
import { GEMINI_MODELS, formatModelLabel, formatThinkingLabel } from './models.js';
import {
  AMBIGUITY_STRATEGIES,
  DEVELOPMENT_STRATEGIES,
  PLANNING_STRATEGIES,
  formatAmbiguityStrategyLabel,
  formatDevelopmentStrategyLabel,
  formatPlanningStrategyLabel,
} from './strategies.js';
import { BacklogStore } from './store.js';
import type {
  BoardState,
  Epic,
  GitStrategy,
  PipelineStage,
  ResolvedStoryModelConfig,
  ResolvedStoryPipelineStrategies,
  Story,
} from './types.js';

export const APP_URI = 'ui://sprintforge/app.html';
export const APP_MIME = 'text/html;profile=mcp-app';

const PANE_META: Record<string, unknown> = {
  ui: { resourceUri: APP_URI },
  'com.google.antigravity/ui': {
    entrypoints: [
      { type: 'aux_pane', title: 'SprintForge', hideFloatingComposer: true },
      { type: 'global', title: 'SprintForge' },
    ],
  },
};

const APP_ONLY_META: Record<string, unknown> = {
  ui: { visibility: ['app'] },
};

const gitStrategySchema = z.enum(['current_branch', 'feature_branch', 'git_worktree']);
const prioritySchema = z.enum(['low', 'medium', 'high', 'critical']);
const repoModelSchema = z.enum(['conversation_default', ...GEMINI_MODELS]);
const storyModelSchema = z.enum(['repo_default', ...GEMINI_MODELS]);
const repoThinkingLevelSchema = z.enum(['conversation_default', 'low', 'medium', 'high', 'xhigh']);
const storyThinkingLevelSchema = z.enum(['repo_default', 'low', 'medium', 'high', 'xhigh']);
const repoPlanningStrategySchema = z.enum(PLANNING_STRATEGIES);
const storyPlanningStrategySchema = z.enum(['repo_default', ...PLANNING_STRATEGIES]);
const repoDevelopmentStrategySchema = z.enum(DEVELOPMENT_STRATEGIES);
const storyDevelopmentStrategySchema = z.enum(['repo_default', ...DEVELOPMENT_STRATEGIES]);
const repoAmbiguityStrategySchema = z.enum(AMBIGUITY_STRATEGIES);
const storyAmbiguityStrategySchema = z.enum(['repo_default', ...AMBIGUITY_STRATEGIES]);
const storyDecisionSourceSchema = z.enum(['joint', 'unilateral']);
const storyDecisionInputSchema = z.object({
  question: z.string().trim().min(1).describe('The ambiguity or clarifying question that arose.'),
  decision: z.string().trim().min(1).describe('The final decision made on the ambiguity.'),
  source: storyDecisionSourceSchema.describe(
    '"joint" when decided with the end user; "unilateral" when decided autonomously by an agent.'
  ),
  actor: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe('Optional agent/actor role (e.g. "story-planner", "story-developer", "orchestrator").'),
  stage: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe('Optional pipeline stage (e.g. "planning", "developing", "verifying_plan", "verifying_code").'),
  rationale: z.string().trim().min(1).optional().describe('Optional concise rationale or context for the decision.'),
  decidedAt: z.string().trim().min(1).optional().describe('Optional ISO-8601 timestamp (defaults to current UTC time).'),
});
const epicStatusSchema = z.enum(['planning', 'active', 'completed', 'archived']);
const sprintStatusSchema = z.enum(['planning', 'active', 'completed']);
const storyStatusSchema = z.enum([
  'draft',
  'ready',
  'queued',
  'in_progress',
  'validating',
  'in_review',
  'done',
  'blocked',
]);
const pipelineStageSchema = z.enum([
  'idle',
  'git_branch',
  'planning',
  'verifying_plan',
  'developing',
  'verifying_code',
  'building',
  'releasing',
  'released',
  'failed',
]);
const runKindSchema = z.enum([
  'plan',
  'verify_plan',
  'implement',
  'verify_code',
  'build',
  'release',
  'validate',
]);
const executionModeSchema = z.enum(['current_chat', 'background_chat']);
const deploymentStatusSchema = z.enum(['succeeded', 'failed', 'skipped']);
const artifactKindSchema = z.enum([
  'process_diagram',
  'ui_wireframe',
  'specification',
  'flowchart',
  'diagram',
  'sample_data',
  'email',
  'other',
]);

const storyArtifactInputSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  filePath: z.string().min(1),
  kind: artifactKindSchema.optional(),
  generated: z.boolean().optional(),
  addedAt: z.string().min(1),
});

const criterionInputSchema = z.union([
  z.string().min(1),
  z.object({
    id: z.string().optional(),
    text: z.string().min(1),
    met: z.boolean().optional(),
    evidence: z.string().optional(),
  }),
]);

function summarizeBoard(board: BoardState): string {
  if (!board.workspacePath) {
    return 'SprintForge: No active workspace selected yet. Use init_or_select_workspace with a repository path to initialize .backlog/.';
  }
  if (!board.initialized) {
    return `SprintForge: Workspace "${board.workspacePath}" is not initialized with .backlog/ yet. Call init_or_select_workspace to initialize it.`;
  }
  const byStatus: Record<string, number> = {};
  for (const s of board.stories) {
    byStatus[s.status] = (byStatus[s.status] ?? 0) + 1;
  }
  const counts = Object.entries(byStatus)
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');
  const queueIds = board.queue.map((s) => s.id).join(', ') || '(empty)';
  return [
    `SprintForge — ${board.config?.projectName ?? path.basename(board.workspacePath)} (${board.workspacePath})`,
    `Git: ${board.git?.isGitRepo ? `${board.git.branch ?? 'detached'} (${board.git.dirtyCount} dirty)` : 'not a git repo'} | Default strategy: ${board.config?.gitStrategy} | Base: ${board.config?.defaultBaseBranch ?? 'main'}`,
    board.config
      ? `Model: ${formatModelLabel(board.config.model)} | Thinking: ${formatThinkingLabel(board.config.thinkingLevel)}`
      : '',
    board.config
      ? `Planning Strategy: ${formatPlanningStrategyLabel(board.config.planningStrategy)} | Development Strategy: ${formatDevelopmentStrategyLabel(board.config.developmentStrategy)} | Ambiguity Strategy: ${formatAmbiguityStrategyLabel(board.config.ambiguityStrategy)}`
      : '',
    `Epics: ${board.epics.length} | Sprints: ${board.sprints.length} | Stories: ${board.stories.length}${counts ? ` (${counts})` : ''}`,
    `Execution Queue: ${queueIds}`,
  ]
    .filter(Boolean)
    .join('\n');
}

function formatEpicArtifactsBlock(epic: Epic): string {
  if (!epic.artifacts || epic.artifacts.length === 0) return '';
  return `\nArtifacts:\n${epic.artifacts
    .map((a) => `  - (${a.id}) ${a.name}${a.kind ? ` [${a.kind}]` : ''}: ${a.filePath}`)
    .join('\n')}`;
}

function summarizeStory(
  story: Story,
  strategy?: GitStrategy,
  resolvedModel?: ResolvedStoryModelConfig,
  resolvedStrategies?: ResolvedStoryPipelineStrategies,
  allStories?: ReadonlyArray<Story>
): string {
  const acLines =
    story.acceptanceCriteria.length > 0
      ? story.acceptanceCriteria
          .map((ac) => `  - [${ac.met ? 'x' : ' '}] (${ac.id}) ${ac.text}${ac.evidence ? ` — ${ac.evidence}` : ''}`)
          .join('\n')
      : '  (none yet)';
  const artLines =
    story.artifacts.length > 0
      ? `Artifacts:\n${story.artifacts
          .map((a) => `  - (${a.id}) ${a.name}${a.kind ? ` [${a.kind}]` : ''}: ${a.filePath}`)
          .join('\n')}`
      : '';
  let dependsOnLine = '';
  let unmetDepsLine = '';
  if (story.dependsOn.length > 0) {
    if (allStories) {
      const byId = new Map(allStories.map((s) => [s.id, s]));
      dependsOnLine = `Depends On: ${story.dependsOn
        .map((depId) => {
          const dep = byId.get(depId);
          return dep ? `${dep.id} (${dep.status})` : `${depId} (missing)`;
        })
        .join(', ')}`;
      const unmet = getUnmetDependencies(story, allStories);
      if (unmet.length > 0) {
        unmetDepsLine = `Unmet Dependencies: ${unmet.map(formatUnmetDependencyItem).join('; ')}`;
      }
    } else {
      dependsOnLine = `Depends On: ${story.dependsOn.join(', ')}`;
    }
  }
  const modelText = `${formatModelLabel(story.model)}${
    story.model === 'repo_default' && resolvedModel
      ? ` (effective: ${formatModelLabel(resolvedModel.effectiveModel)})`
      : ''
  }`;
  const thinkingText = `${formatThinkingLabel(story.thinkingLevel)}${
    story.thinkingLevel === 'repo_default' && resolvedModel
      ? ` (effective: ${formatThinkingLabel(resolvedModel.effectiveThinkingLevel)})`
      : ''
  }`;
  const planningText = `${formatPlanningStrategyLabel(story.planningStrategy)}${
    story.planningStrategy === 'repo_default' && resolvedStrategies
      ? ` (effective: ${formatPlanningStrategyLabel(resolvedStrategies.effectivePlanningStrategy)})`
      : ''
  }`;
  const developmentText = `${formatDevelopmentStrategyLabel(story.developmentStrategy)}${
    story.developmentStrategy === 'repo_default' && resolvedStrategies
      ? ` (effective: ${formatDevelopmentStrategyLabel(resolvedStrategies.effectiveDevelopmentStrategy)})`
      : ''
  }`;
  const ambiguityText = `${formatAmbiguityStrategyLabel(story.ambiguityStrategy)}${
    story.ambiguityStrategy === 'repo_default' && resolvedStrategies
      ? ` (effective: ${formatAmbiguityStrategyLabel(resolvedStrategies.effectiveAmbiguityStrategy)})`
      : ''
  }`;
  const decisionsLines =
    story.decisionsMade && story.decisionsMade.length > 0
      ? `Decisions Made (${story.decisionsMade.length}):\n${story.decisionsMade
          .map((d) => `  - (${d.id}) [${d.source}] ${d.question} -> ${d.decision}`)
          .join('\n')}`
      : '';
  return [
    `${story.id}: ${story.title}`,
    `Status: ${story.status}${story.pipelineStage ? ` | Pipeline: ${story.pipelineStage}` : ''} | Priority: ${story.priority}${story.points !== undefined ? ` | Points: ${story.points}` : ''}${story.epicId ? ` | Epic: ${story.epicId}` : ''}${story.sprintId ? ` | Sprint: ${story.sprintId}` : ''}`,
    dependsOnLine,
    unmetDepsLine,
    `Model: ${modelText} | Thinking: ${thinkingText}`,
    resolvedModel?.subagentModel ? `Effective Subagent Model: ${resolvedModel.subagentModel}` : '',
    `Planning Strategy: ${planningText} | Development Strategy: ${developmentText} | Ambiguity Strategy: ${ambiguityText}`,
    strategy ? `Effective Git Strategy: ${strategy}` : '',
    story.gitBranch ? `Git Branch: ${story.gitBranch}` : '',
    story.worktreePath ? `Worktree: ${story.worktreePath}` : '',
    story.planFilePath ? `Plan File: ${story.planFilePath}` : '',
    story.releaseTag ? `Release: ${story.releaseTag} (${story.deploymentStatus ?? 'unknown'})` : '',
    story.description ? `Description:\n${story.description}` : '',
    artLines,
    decisionsLines,
    `Acceptance Criteria:\n${acLines}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export interface SprintForgeServerOptions {
  dataDir: string;
  htmlPathCandidates: string[];
}

export function createSprintForgeServer(options: SprintForgeServerOptions): {
  server: McpServer;
  store: BacklogStore;
} {
  const store = new BacklogStore(options.dataDir);
  const server = new McpServer(
    { name: 'sprintforge', version: '0.2.0' },
    { capabilities: { tools: {}, resources: {} } }
  );

  function loadAppHtml(): string {
    const candidates = [
      ...(process.env.SPRINTFORGE_APP_HTML ? [process.env.SPRINTFORGE_APP_HTML] : []),
      ...options.htmlPathCandidates,
    ];
    for (const candidate of candidates) {
      if (candidate && fs.existsSync(candidate)) {
        return fs.readFileSync(candidate, 'utf8');
      }
    }
    return `<!doctype html><html><body style="font-family:system-ui;padding:24px;"><h2>SprintForge UI bundle not found</h2><p>Checked paths:</p><pre>${candidates.join('\n')}</pre></body></html>`;
  }

  function requireWorkspace(explicit?: string): string {
    const ws = store.resolveWorkspace(explicit);
    if (!ws) {
      throw new Error('No active workspace selected. Pass workspacePath or call init_or_select_workspace first.');
    }
    return ws;
  }

  // ------ UI Resource ------

  server.registerResource(
    'SprintForge Board App',
    APP_URI,
    {
      title: 'SprintForge',
      description: 'Interactive SprintForge planning, queueing, multi-agent execution, tracking, and release board.',
      mimeType: APP_MIME,
      _meta: { ui: { prefersBorder: false } },
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: APP_MIME,
          text: loadAppHtml(),
          _meta: { ui: { prefersBorder: false } },
        },
      ],
    })
  );

  // ------ Entrypoint Tool: open_board ------

  server.registerTool(
    'open_board',
    {
      title: 'SprintForge',
      description:
        'Open or refresh the SprintForge interactive board in the side pane or sidebar. All arguments are optional; calling with {} opens the active workspace.',
      inputSchema: {
        workspacePath: z.string().optional().describe('Optional repository directory path to open.'),
        view: z.enum(['board', 'epics', 'queue', 'runs']).optional().describe('Initial tab to display.'),
        selectedStoryId: z.string().optional().describe('Optional story ID to inspect.'),
        selectedEpicId: z.string().optional().describe('Optional epic ID to filter/inspect.'),
        selectedSprintId: z.string().optional().describe('Optional sprint ID to filter/inspect.'),
      },
      _meta: PANE_META,
    },
    async (args) => {
      if (args.workspacePath && fs.existsSync(args.workspacePath)) {
        store.registerWorkspace(args.workspacePath, true);
      }
      const board = store.getBoardState(args.workspacePath);
      return {
        content: [{ type: 'text', text: summarizeBoard(board) }],
        structuredContent: {
          board,
          view: args.view ?? 'board',
          selectedStoryId: args.selectedStoryId,
          selectedEpicId: args.selectedEpicId,
          selectedSprintId: args.selectedSprintId,
        },
      };
    }
  );

  // ------ Workspace & Project Settings ------

  server.registerTool(
    'init_or_select_workspace',
    {
      title: 'Initialize or select workspace',
      description:
        'Select a repository directory as the active SprintForge workspace and initialize its Git-native .backlog/ directory if not already initialized.',
      inputSchema: {
        workspacePath: z.string().min(1).describe('Absolute path to the target repository directory.'),
        projectName: z.string().optional().describe('Human-readable project name.'),
        gitStrategy: gitStrategySchema.optional().describe('Default Git branching strategy for story execution.'),
        defaultBaseBranch: z.string().optional().describe('Base branch for feature branches and release merges (e.g. main).'),
        model: repoModelSchema.optional().describe('Repo-wide default Gemini model (conversation_default or concrete Gemini model; default conversation_default).'),
        thinkingLevel: repoThinkingLevelSchema.optional().describe('Repo-wide default Thinking level (conversation_default, low, medium, high, xhigh; default conversation_default).'),
        planningStrategy: repoPlanningStrategySchema.optional().describe('Repo-wide default Planning Strategy (plan_verify_iterative, plan_verify_once, plan_only, no_planning; default plan_verify_iterative).'),
        developmentStrategy: repoDevelopmentStrategySchema.optional().describe('Repo-wide default Development Strategy (develop_build_verify_iterative, develop_build_verify_once, develop_build_only; default develop_build_verify_iterative).'),
        ambiguityStrategy: repoAmbiguityStrategySchema.optional().describe('Repo-wide default Ambiguity Strategy (ask_user, best_judgment; default ask_user).'),
        buildCommand: z.string().optional().describe('Default shell command to build the project.'),
        testCommand: z.string().optional().describe('Default shell command to run tests.'),
        deployCommand: z.string().optional().describe('Shell command run by the Release Agent to deploy the new version.'),
        versionFile: z.string().optional().describe('Optional relative path to project version file (e.g. VERSION.txt or package.json).'),
        tagPrefix: z.string().optional().describe('Git version tag prefix (default "v").'),
        maxReviewIterations: z.number().int().min(1).max(10).optional().describe('Max feedback loops per verification/build gate (default 3).'),
        dailyProgressReportRecipients: z
          .array(z.string())
          .optional()
          .describe('Email addresses to receive the daily midnight sprint progress report.'),
      },
    },
    async (args) => {
      store.initWorkspace(args.workspacePath, {
        projectName: args.projectName,
        gitStrategy: args.gitStrategy,
        defaultBaseBranch: args.defaultBaseBranch,
        model: args.model,
        thinkingLevel: args.thinkingLevel,
        planningStrategy: args.planningStrategy,
        developmentStrategy: args.developmentStrategy,
        ambiguityStrategy: args.ambiguityStrategy,
        buildCommand: args.buildCommand,
        testCommand: args.testCommand,
        deployCommand: args.deployCommand,
        versionFile: args.versionFile,
        tagPrefix: args.tagPrefix,
        maxReviewIterations: args.maxReviewIterations,
        dailyProgressReportRecipients: args.dailyProgressReportRecipients,
      });
      const board = store.getBoardState(args.workspacePath);
      return {
        content: [{ type: 'text', text: `Initialized and selected workspace.\n${summarizeBoard(board)}` }],
        structuredContent: { board },
      };
    }
  );

  server.registerTool(
    'get_board_state',
    {
      title: 'Get board state',
      description: 'Read the full SprintForge backlog state (epics, sprints, stories, execution queue, git status, recent runs).',
      inputSchema: {
        workspacePath: z.string().optional().describe('Optional workspace path; defaults to active workspace.'),
      },
    },
    async (args) => {
      if (args.workspacePath && fs.existsSync(args.workspacePath)) {
        store.registerWorkspace(args.workspacePath, true);
      }
      const board = store.getBoardState(args.workspacePath);
      return {
        content: [{ type: 'text', text: summarizeBoard(board) }],
        structuredContent: { board },
      };
    }
  );

  server.registerTool(
    'update_project_config',
    {
      title: 'Update project configuration',
      description:
        'Update .backlog/config.json settings (project name, Git strategy, base branch, model, thinkingLevel, planningStrategy, developmentStrategy, ambiguityStrategy, build/test/deploy commands, versionFile, tagPrefix, maxReviewIterations, dailyProgressReportRecipients).',
      inputSchema: {
        workspacePath: z.string().optional(),
        projectName: z.string().optional(),
        gitStrategy: gitStrategySchema.optional(),
        defaultBaseBranch: z.string().optional(),
        model: repoModelSchema.optional(),
        thinkingLevel: repoThinkingLevelSchema.optional(),
        planningStrategy: repoPlanningStrategySchema.optional().describe('Repo-wide default Planning Strategy (plan_verify_iterative, plan_verify_once, plan_only, no_planning).'),
        developmentStrategy: repoDevelopmentStrategySchema.optional().describe('Repo-wide default Development Strategy (develop_build_verify_iterative, develop_build_verify_once, develop_build_only).'),
        ambiguityStrategy: repoAmbiguityStrategySchema.optional().describe('Repo-wide default Ambiguity Strategy (ask_user, best_judgment).'),
        buildCommand: z.string().optional(),
        testCommand: z.string().optional(),
        deployCommand: z.string().optional(),
        versionFile: z.string().optional(),
        tagPrefix: z.string().optional(),
        maxReviewIterations: z.number().int().min(1).max(10).optional(),
        dailyProgressReportRecipients: z.array(z.string()).optional(),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const config = store.updateConfig(ws, {
        projectName: args.projectName,
        gitStrategy: args.gitStrategy,
        defaultBaseBranch: args.defaultBaseBranch,
        model: args.model,
        thinkingLevel: args.thinkingLevel,
        planningStrategy: args.planningStrategy,
        developmentStrategy: args.developmentStrategy,
        ambiguityStrategy: args.ambiguityStrategy,
        buildCommand: args.buildCommand,
        testCommand: args.testCommand,
        deployCommand: args.deployCommand,
        versionFile: args.versionFile,
        tagPrefix: args.tagPrefix,
        maxReviewIterations: args.maxReviewIterations,
        dailyProgressReportRecipients: args.dailyProgressReportRecipients,
      });
      const board = store.getBoardState(ws);
      return {
        content: [
          {
            type: 'text',
            text: `Updated project config for ${config.projectName} (gitStrategy=${config.gitStrategy}, base=${config.defaultBaseBranch ?? 'main'}, model=${config.model}, thinkingLevel=${config.thinkingLevel}, planningStrategy=${config.planningStrategy}, developmentStrategy=${config.developmentStrategy}, ambiguityStrategy=${config.ambiguityStrategy}, tagPrefix=${config.tagPrefix}, dailyReportRecipients=${config.dailyProgressReportRecipients.length}).`,
          },
        ],
        structuredContent: { config, board },
      };
    }
  );

  server.registerTool(
    'get_daily_progress_report',
    {
      title: 'Get daily sprint progress report',
      description:
        'Check SprintForge project configuration for Daily Progress Report Recipients and compile a tabular report of User Stories completed yesterday (or on a specified YYYY-MM-DD date). Optionally writes a Gmail-ready UTF-8 HTML file for each report that should be sent.',
      inputSchema: {
        workspacePath: z.string().optional().describe('Optional single workspace path; omit to check all registered SprintForge workspaces.'),
        allWorkspaces: z
          .boolean()
          .optional()
          .describe('When true (default when workspacePath is omitted), evaluates all registered initialized workspaces.'),
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe('Optional target date (YYYY-MM-DD). Defaults to yesterday in the local/specified timezone.'),
        timeZone: z.string().optional().describe('Optional IANA timezone (e.g. America/New_York). Defaults to host local timezone.'),
        writeHtmlFile: z
          .boolean()
          .optional()
          .describe('When true, writes each sendable report HTML body to a UTF-8 file under plugin data reports/ and returns htmlFilePath.'),
      },
    },
    async (args) => {
      const reports =
        args.workspacePath && args.workspacePath.trim()
          ? [
              store.getDailyProgressReport(args.workspacePath, {
                date: args.date,
                timeZone: args.timeZone,
                writeHtmlFile: args.writeHtmlFile,
              }),
            ]
          : args.allWorkspaces === false
            ? [
                store.getDailyProgressReport(requireWorkspace(), {
                  date: args.date,
                  timeZone: args.timeZone,
                  writeHtmlFile: args.writeHtmlFile,
                }),
              ]
            : store.getDailyProgressReportsAllWorkspaces({
                date: args.date,
                timeZone: args.timeZone,
                writeHtmlFile: args.writeHtmlFile,
              });

      const summaryText =
        reports.length === 0
          ? 'No initialized SprintForge workspaces found.'
          : reports
              .map((r) =>
                [
                  `Workspace: ${r.projectName} (${r.workspacePath})`,
                  `Date: ${r.date} | Subject: ${r.subject}`,
                  `Recipients (${r.recipients.length}): ${r.recipients.join(', ') || '(none)'}`,
                  `Completed Stories: ${r.stories.length} | shouldSend: ${r.shouldSend}`,
                  r.htmlFilePath ? `HTML File: ${r.htmlFilePath}` : '',
                  r.stories.length > 0 ? `\n${r.markdownTable}` : '',
                ]
                  .filter(Boolean)
                  .join('\n')
              )
              .join('\n\n---\n\n');

      return {
        content: [{ type: 'text', text: summaryText }],
        structuredContent: { reports },
      };
    }
  );

  // ------ Epics ------

  server.registerTool(
    'create_epic',
    {
      title: 'Create epic',
      description: 'Create a new Epic stored as .backlog/epics/EPIC-xxx.md.',
      inputSchema: {
        workspacePath: z.string().optional(),
        title: z.string().min(1),
        description: z.string().optional(),
        status: epicStatusSchema.optional(),
        priority: prioritySchema.optional(),
        goals: z.array(z.string()).optional(),
        artifacts: z.array(storyArtifactInputSchema).optional(),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const epic = store.createEpic(ws, args);
      const board = store.getBoardState(ws);
      return {
        content: [
          {
            type: 'text',
            text: `Created ${epic.id}: ${epic.title} (${epic.filePath})${formatEpicArtifactsBlock(epic)}`,
          },
        ],
        structuredContent: { epic, board },
      };
    }
  );

  server.registerTool(
    'update_epic',
    {
      title: 'Update epic',
      description: 'Update an existing Epic in .backlog/epics/.',
      inputSchema: {
        workspacePath: z.string().optional(),
        id: z.string().min(1),
        title: z.string().optional(),
        description: z.string().optional(),
        status: epicStatusSchema.optional(),
        priority: prioritySchema.optional(),
        goals: z.array(z.string()).optional(),
        artifacts: z.array(storyArtifactInputSchema).optional(),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const epic = store.updateEpic(ws, args.id, args);
      const board = store.getBoardState(ws);
      return {
        content: [
          {
            type: 'text',
            text: `Updated ${epic.id}: ${epic.title} (status=${epic.status})${formatEpicArtifactsBlock(epic)}`,
          },
        ],
        structuredContent: { epic, board },
      };
    }
  );

  server.registerTool(
    'delete_epic',
    {
      title: 'Delete epic',
      description: 'Delete an Epic file and unlink it from any child stories.',
      inputSchema: {
        workspacePath: z.string().optional(),
        id: z.string().min(1),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      store.deleteEpic(ws, args.id);
      const board = store.getBoardState(ws);
      return {
        content: [{ type: 'text', text: `Deleted epic ${args.id}.` }],
        structuredContent: { deletedId: args.id, board },
      };
    }
  );

  server.registerTool(
    'add_epic_artifact',
    {
      title: 'Attach artifact to epic',
      description:
        'Attach a reference artifact (specification, wireframe, diagram, flowchart, notes, sample data, email, etc.) to an Epic so planning and story generation workflows can review it. Provide sourcePath, contentText, or contentBase64.',
      inputSchema: {
        workspacePath: z.string().optional(),
        epicId: z.string().min(1),
        name: z.string().optional().describe('Human-readable display name for the attachment.'),
        fileName: z.string().optional().describe('Target file name when saving contentText/contentBase64 or copying.'),
        sourcePath: z.string().optional().describe('Path to an existing file (workspace-relative or absolute) to attach.'),
        contentText: z.string().optional().describe('UTF-8 text content to save into .backlog/artifacts/<epicId>/ and attach.'),
        contentBase64: z.string().optional().describe('Base64-encoded file bytes to save into .backlog/artifacts/<epicId>/ and attach.'),
        kind: artifactKindSchema.optional().describe('Artifact category (e.g. process_diagram, ui_wireframe, specification).'),
        generated: z.boolean().optional().describe('True when generated by an AI subagent.'),
        copyToBacklog: z.boolean().optional().describe('When attaching sourcePath, copy into .backlog/artifacts/<epicId>/ (default true for external files, false for files already in repo).'),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const { artifact, resolvedPath, epic } = store.addEpicArtifact(ws, args.epicId, {
        name: args.name,
        fileName: args.fileName,
        sourcePath: args.sourcePath,
        contentText: args.contentText,
        contentBase64: args.contentBase64,
        kind: args.kind,
        generated: args.generated,
        copyToBacklog: args.copyToBacklog,
      });
      const board = store.getBoardState(ws);
      return {
        content: [
          {
            type: 'text',
            text: `Attached artifact ${artifact.id} ("${artifact.name}") to ${epic.id} at ${artifact.filePath}.`,
          },
        ],
        structuredContent: { artifact, resolvedPath, epic, board },
      };
    }
  );

  server.registerTool(
    'remove_epic_artifact',
    {
      title: 'Remove artifact from epic',
      description:
        'Detach an artifact from an Epic and delete its managed copy inside .backlog/artifacts/<epicId>/ if present.',
      inputSchema: {
        workspacePath: z.string().optional(),
        epicId: z.string().min(1),
        artifactId: z.string().min(1),
        deleteFile: z.boolean().optional().describe('Delete managed file under .backlog/artifacts/<epicId>/ (default true).'),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const { removed, epic } = store.removeEpicArtifact(
        ws,
        args.epicId,
        args.artifactId,
        args.deleteFile !== false
      );
      const board = store.getBoardState(ws);
      return {
        content: [
          {
            type: 'text',
            text: `Removed artifact ${removed.id} ("${removed.name}") from ${epic.id}.`,
          },
        ],
        structuredContent: { removed, epic, board },
      };
    }
  );

  // ------ Sprints ------

  server.registerTool(
    'create_sprint',
    {
      title: 'Create sprint',
      description: 'Create a new Sprint stored as .backlog/sprints/SPRINT-xxx.md. Optionally override project gitStrategy.',
      inputSchema: {
        workspacePath: z.string().optional(),
        name: z.string().min(1),
        goal: z.string().optional(),
        status: sprintStatusSchema.optional(),
        gitStrategy: gitStrategySchema.optional(),
        startDate: z.string().optional(),
        endDate: z.string().optional(),
        notes: z.string().optional(),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const sprint = store.createSprint(ws, args);
      const board = store.getBoardState(ws);
      return {
        content: [{ type: 'text', text: `Created ${sprint.id}: ${sprint.name} (${sprint.filePath})` }],
        structuredContent: { sprint, board },
      };
    }
  );

  server.registerTool(
    'update_sprint',
    {
      title: 'Update sprint',
      description: 'Update an existing Sprint in .backlog/sprints/.',
      inputSchema: {
        workspacePath: z.string().optional(),
        id: z.string().min(1),
        name: z.string().optional(),
        goal: z.string().optional(),
        status: sprintStatusSchema.optional(),
        gitStrategy: gitStrategySchema.optional(),
        clearGitStrategy: z.boolean().optional(),
        startDate: z.string().optional(),
        endDate: z.string().optional(),
        notes: z.string().optional(),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const sprint = store.updateSprint(ws, args.id, args);
      const board = store.getBoardState(ws);
      return {
        content: [{ type: 'text', text: `Updated ${sprint.id}: ${sprint.name} (status=${sprint.status})` }],
        structuredContent: { sprint, board },
      };
    }
  );

  server.registerTool(
    'delete_sprint',
    {
      title: 'Delete sprint',
      description: 'Delete a Sprint file and unassign any stories linked to it.',
      inputSchema: {
        workspacePath: z.string().optional(),
        id: z.string().min(1),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      store.deleteSprint(ws, args.id);
      const board = store.getBoardState(ws);
      return {
        content: [{ type: 'text', text: `Deleted sprint ${args.id}.` }],
        structuredContent: { deletedId: args.id, board },
      };
    }
  );

  // ------ Stories & Plans ------

  server.registerTool(
    'create_story',
    {
      title: 'Create user story',
      description:
        'Create a new User Story stored as .backlog/stories/STORY-xxx.md with testable acceptance criteria and optional Depends On User Story IDs.',
      inputSchema: {
        workspacePath: z.string().optional(),
        title: z.string().min(1),
        description: z.string().optional(),
        epicId: z.string().optional(),
        sprintId: z.string().optional(),
        status: storyStatusSchema.optional(),
        priority: prioritySchema.optional(),
        model: storyModelSchema.optional().describe('Gemini model when processing this story (repo_default or concrete Gemini model; default repo_default).'),
        thinkingLevel: storyThinkingLevelSchema.optional().describe('Gemini model Thinking level when processing this story (repo_default, low, medium, high, xhigh; default repo_default).'),
        planningStrategy: storyPlanningStrategySchema.optional().describe('Planning Strategy when processing this story (repo_default, plan_verify_iterative, plan_verify_once, plan_only, no_planning; default repo_default).'),
        developmentStrategy: storyDevelopmentStrategySchema.optional().describe('Development Strategy when processing this story (repo_default, develop_build_verify_iterative, develop_build_verify_once, develop_build_only; default repo_default).'),
        ambiguityStrategy: storyAmbiguityStrategySchema.optional().describe('Ambiguity Strategy when processing this story (repo_default, ask_user, best_judgment; default repo_default).'),
        points: z.number().int().min(0).max(100).optional(),
        labels: z.array(z.string()).optional(),
        dependsOn: z
          .array(z.string().min(1))
          .optional()
          .describe('IDs of User Stories that must be completed (status="done") before this story can be processed.'),
        acceptanceCriteria: z.array(criterionInputSchema).optional(),
        validationCommands: z.array(z.string()).optional(),
        artifacts: z.array(storyArtifactInputSchema).optional(),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const story = store.createStory(ws, args);
      const board = store.getBoardState(ws);
      return {
        content: [
          {
            type: 'text',
            text: `Created story:\n${summarizeStory(story, store.getEffectiveGitStrategy(ws, story), store.getEffectiveModelConfig(ws, story), store.getEffectivePipelineStrategies(ws, story), board.stories)}`,
          },
        ],
        structuredContent: { story, board },
      };
    }
  );

  server.registerTool(
    'update_story',
    {
      title: 'Update user story',
      description:
        'Update a User Story (status, pipelineStage, description, epic/sprint assignment, model, thinkingLevel, planningStrategy, developmentStrategy, ambiguityStrategy, dependsOn, acceptance criteria, validation commands, git info, release metadata, conversationId, or blockerReason).',
      inputSchema: {
        workspacePath: z.string().optional(),
        id: z.string().min(1),
        title: z.string().optional(),
        description: z.string().optional(),
        epicId: z.string().nullable().optional(),
        sprintId: z.string().nullable().optional(),
        status: storyStatusSchema.optional(),
        pipelineStage: pipelineStageSchema.nullable().optional(),
        priority: prioritySchema.optional(),
        model: storyModelSchema.optional().describe('Gemini model when processing this story (repo_default or concrete Gemini model).'),
        thinkingLevel: storyThinkingLevelSchema.optional().describe('Gemini model Thinking level when processing this story (repo_default, low, medium, high, xhigh).'),
        planningStrategy: storyPlanningStrategySchema.optional().describe('Planning Strategy when processing this story (repo_default, plan_verify_iterative, plan_verify_once, plan_only, no_planning).'),
        developmentStrategy: storyDevelopmentStrategySchema.optional().describe('Development Strategy when processing this story (repo_default, develop_build_verify_iterative, develop_build_verify_once, develop_build_only).'),
        ambiguityStrategy: storyAmbiguityStrategySchema.optional().describe('Ambiguity Strategy when processing this story (repo_default, ask_user, best_judgment).'),
        points: z.number().int().min(0).max(100).nullable().optional(),
        labels: z.array(z.string()).optional(),
        dependsOn: z
          .array(z.string().min(1))
          .optional()
          .describe('IDs of User Stories that must be completed (status="done") before this story can be processed.'),
        acceptanceCriteria: z.array(criterionInputSchema).optional(),
        validationCommands: z.array(z.string()).optional(),
        artifacts: z.array(storyArtifactInputSchema).optional(),
        gitBranch: z.string().nullable().optional(),
        worktreePath: z.string().nullable().optional(),
        executionMode: executionModeSchema.nullable().optional(),
        conversationId: z.string().nullable().optional(),
        blockerReason: z.string().nullable().optional(),
        releaseVersion: z.string().nullable().optional(),
        releaseTag: z.string().nullable().optional(),
        releaseCommit: z.string().nullable().optional(),
        deploymentStatus: deploymentStatusSchema.nullable().optional(),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const story = store.updateStory(ws, args.id, args);
      const board = store.getBoardState(ws);
      return {
        content: [
          {
            type: 'text',
            text: `Updated story:\n${summarizeStory(story, store.getEffectiveGitStrategy(ws, story), store.getEffectiveModelConfig(ws, story), store.getEffectivePipelineStrategies(ws, story), board.stories)}`,
          },
        ],
        structuredContent: { story, board },
      };
    }
  );

  server.registerTool(
    'delete_story',
    {
      title: 'Delete user story',
      description: 'Delete a User Story file and its plan file from .backlog/.',
      inputSchema: {
        workspacePath: z.string().optional(),
        id: z.string().min(1),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      store.deleteStory(ws, args.id);
      const board = store.getBoardState(ws);
      return {
        content: [{ type: 'text', text: `Deleted story ${args.id}.` }],
        structuredContent: { deletedId: args.id, board },
      };
    }
  );

  server.registerTool(
    'add_story_artifact',
    {
      title: 'Attach artifact to user story',
      description:
        'Attach an artifact (wireframe, process diagram, specification, flowchart, sample data, email, etc.) to a User Story so subagents working on the story can review it. Provide sourcePath, contentText, or contentBase64.',
      inputSchema: {
        workspacePath: z.string().optional(),
        storyId: z.string().min(1),
        name: z.string().optional().describe('Human-readable display name for the attachment.'),
        fileName: z.string().optional().describe('Target file name when saving contentText/contentBase64 or copying.'),
        sourcePath: z.string().optional().describe('Path to an existing file (workspace-relative or absolute) to attach.'),
        contentText: z.string().optional().describe('UTF-8 text content to save into .backlog/artifacts/<storyId>/ and attach.'),
        contentBase64: z.string().optional().describe('Base64-encoded file bytes to save into .backlog/artifacts/<storyId>/ and attach.'),
        kind: artifactKindSchema.optional().describe('Artifact category (e.g. process_diagram, ui_wireframe, specification).'),
        generated: z.boolean().optional().describe('True when generated by the Artifact Generator subagent.'),
        copyToBacklog: z.boolean().optional().describe('When attaching sourcePath, copy into .backlog/artifacts/<storyId>/ (default true for external files, false for files already in repo).'),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const { artifact, resolvedPath, story } = store.addStoryArtifact(ws, args.storyId, {
        name: args.name,
        fileName: args.fileName,
        sourcePath: args.sourcePath,
        contentText: args.contentText,
        contentBase64: args.contentBase64,
        kind: args.kind,
        generated: args.generated,
        copyToBacklog: args.copyToBacklog,
      });
      const board = store.getBoardState(ws);
      return {
        content: [
          {
            type: 'text',
            text: `Attached artifact ${artifact.id} ("${artifact.name}") to ${story.id} at ${artifact.filePath}.`,
          },
        ],
        structuredContent: { artifact, resolvedPath, story, board },
      };
    }
  );

  server.registerTool(
    'remove_story_artifact',
    {
      title: 'Remove artifact from user story',
      description:
        'Detach an artifact from a User Story and delete its managed copy inside .backlog/artifacts/<storyId>/ if present.',
      inputSchema: {
        workspacePath: z.string().optional(),
        storyId: z.string().min(1),
        artifactId: z.string().min(1),
        deleteFile: z.boolean().optional().describe('Delete managed file under .backlog/artifacts/<storyId>/ (default true).'),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const { removed, story } = store.removeStoryArtifact(
        ws,
        args.storyId,
        args.artifactId,
        args.deleteFile !== false
      );
      const board = store.getBoardState(ws);
      return {
        content: [
          {
            type: 'text',
            text: `Removed artifact ${removed.id} ("${removed.name}") from ${story.id}.`,
          },
        ],
        structuredContent: { removed, story, board },
      };
    }
  );

  server.registerTool(
    'add_story_decision',
    {
      title: 'Log ambiguity decision on user story',
      description:
        'Append a jointly made or unilateral ambiguity decision idempotently to a User Story read-only Decisions Made list (persisted in .backlog/stories/STORY-xxx.md).',
      inputSchema: {
        workspacePath: z.string().optional(),
        storyId: z.string().min(1),
        question: z.string().trim().min(1).describe('The ambiguity or clarifying question that arose.'),
        decision: z.string().trim().min(1).describe('The final decision made on the ambiguity.'),
        source: storyDecisionSourceSchema.describe(
          '"joint" when decided with the end user; "unilateral" when decided autonomously by an agent.'
        ),
        actor: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe('Optional agent/actor role (e.g. "story-planner", "story-developer", "orchestrator").'),
        stage: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe('Optional pipeline stage (e.g. "planning", "developing", "verifying_plan", "verifying_code").'),
        rationale: z.string().trim().min(1).optional().describe('Optional concise rationale or context for the decision.'),
        decidedAt: z.string().trim().min(1).optional().describe('Optional ISO-8601 timestamp (defaults to current UTC time).'),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const { decision, deduplicated, story } = store.addStoryDecision(ws, args.storyId, {
        question: args.question,
        decision: args.decision,
        source: args.source,
        actor: args.actor,
        stage: args.stage,
        rationale: args.rationale,
        decidedAt: args.decidedAt,
      });
      const board = store.getBoardState(ws);
      return {
        content: [
          {
            type: 'text',
            text: deduplicated
              ? `Decision ${decision.id} was already logged on ${story.id} (deduplicated): [${decision.source}] ${decision.question} -> ${decision.decision}`
              : `Logged decision ${decision.id} on ${story.id}: [${decision.source}] ${decision.question} -> ${decision.decision}`,
          },
        ],
        structuredContent: { decision, deduplicated, story, board },
      };
    }
  );

  server.registerTool(
    'save_story_plan',
    {
      title: 'Save story execution plan',
      description:
        'Persist the Planner Agent execution plan for a story to .backlog/plans/STORY-xxx-plan.md and update the story planFilePath and pipelineStage.',
      inputSchema: {
        workspacePath: z.string().optional(),
        storyId: z.string().min(1),
        planMarkdown: z.string().min(1),
        pipelineStage: pipelineStageSchema
          .optional()
          .describe('Optional pipelineStage to set (defaults to verifying_plan when Plan Verification is enabled, or developing for plan_only).'),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const { planFilePath, story } = store.saveStoryPlan(
        ws,
        args.storyId,
        args.planMarkdown,
        args.pipelineStage as PipelineStage | undefined
      );
      const board = store.getBoardState(ws);
      return {
        content: [{ type: 'text', text: `Saved execution plan for ${story.id} to ${planFilePath}.` }],
        structuredContent: { planFilePath, story, board },
      };
    }
  );

  server.registerTool(
    'get_story_plan',
    {
      title: 'Read story execution plan',
      description: 'Read the saved execution plan Markdown for a story from .backlog/plans/STORY-xxx-plan.md.',
      inputSchema: {
        workspacePath: z.string().optional(),
        storyId: z.string().min(1),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const res = store.getStoryPlan(ws, args.storyId);
      return {
        content: [{ type: 'text', text: res.content ?? `No execution plan saved yet for ${args.storyId}.` }],
        structuredContent: res,
      };
    }
  );

  // ------ Execution Queue ------

  server.registerTool(
    'queue_story',
    {
      title: 'Queue story for execution',
      description: 'Add a story to the execution queue (sets status=queued and assigns queueOrder).',
      inputSchema: {
        workspacePath: z.string().optional(),
        storyId: z.string().min(1),
        position: z.number().int().min(1).optional().describe('1-based queue position (defaults to end).'),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const queue = store.queueStory(ws, args.storyId, args.position);
      const board = store.getBoardState(ws);
      return {
        content: [{ type: 'text', text: `Queued ${args.storyId}. Current queue: ${queue.map((s) => `${s.queueOrder}.${s.id}`).join(', ')}` }],
        structuredContent: { queue, board },
      };
    }
  );

  server.registerTool(
    'reorder_queue',
    {
      title: 'Reorder execution queue',
      description: 'Reorder queued stories by providing their IDs in the desired execution order.',
      inputSchema: {
        workspacePath: z.string().optional(),
        orderedStoryIds: z.array(z.string().min(1)),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const queue = store.reorderQueue(ws, args.orderedStoryIds);
      const board = store.getBoardState(ws);
      return {
        content: [{ type: 'text', text: `Queue order: ${queue.map((s) => `${s.queueOrder}.${s.id}`).join(', ')}` }],
        structuredContent: { queue, board },
      };
    }
  );

  server.registerTool(
    'get_next_queued_story',
    {
      title: 'Get next queued story',
      description:
        'Inspect (and optionally claim by moving to in_progress) the next runnable story in the execution queue, automatically skipping stories with incomplete Depends On dependencies.',
      inputSchema: {
        workspacePath: z.string().optional(),
        sprintId: z.string().optional().describe('Optional filter to restrict to a specific sprint.'),
        claim: z.boolean().optional().describe('If true, transition the story to in_progress immediately.'),
        executionMode: executionModeSchema.optional(),
        conversationId: z.string().optional(),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const { story: runnable, skipped, totalQueued } = store.getNextRunnableQueuedStory(ws, args.sprintId);
      if (totalQueued === 0) {
        const board = store.getBoardState(ws);
        return {
          content: [{ type: 'text', text: 'Execution queue is empty.' }],
          structuredContent: { story: null, remainingCount: 0, blockedByDependencies: [], board },
        };
      }

      const skippedFormatted = skipped.map(({ story: s, unmet }) => ({
        storyId: s.id,
        title: s.title,
        unmet,
      }));

      if (!runnable) {
        const board = store.getBoardState(ws);
        const blockedSummary = skipped
          .map(
            ({ story: s, unmet }) =>
              `- ${s.id} ("${s.title}"): waiting on ${unmet.map(formatUnmetDependencyItem).join('; ')}`
          )
          .join('\n');
        return {
          content: [
            {
              type: 'text',
              text: `All ${totalQueued} queued stor${totalQueued === 1 ? 'y is' : 'ies are'} blocked by unmet Depends On dependencies:\n${blockedSummary}`,
            },
          ],
          structuredContent: {
            story: null,
            remainingCount: totalQueued,
            blockedByDependencies: skippedFormatted,
            board,
          },
        };
      }

      let next = runnable;
      if (args.claim) {
        next = store.updateStory(ws, next.id, {
          status: 'in_progress',
          pipelineStage: 'git_branch',
          executionMode: args.executionMode,
          conversationId: args.conversationId,
        });
      }
      const strategy = store.getEffectiveGitStrategy(ws, next);
      const effectiveModelConfig = store.getEffectiveModelConfig(ws, next);
      const effectivePipelineStrategies = store.getEffectivePipelineStrategies(ws, next);
      const board = store.getBoardState(ws);
      const skippedNotice =
        skipped.length > 0
          ? `\n\nSkipped ${skipped.length} queued stor${skipped.length === 1 ? 'y' : 'ies'} with unmet dependencies:\n${skipped
              .map(
                ({ story: s, unmet }) =>
                  `- ${s.id} ("${s.title}"): waiting on ${unmet.map(formatUnmetDependencyItem).join('; ')}`
              )
              .join('\n')}`
          : '';
      return {
        content: [
          {
            type: 'text',
            text: `${args.claim ? 'Claimed next queued story' : 'Next queued story'}:\n${summarizeStory(next, strategy, effectiveModelConfig, effectivePipelineStrategies, board.stories)}${skippedNotice}`,
          },
        ],
        structuredContent: {
          story: next,
          effectiveGitStrategy: strategy,
          effectiveModelConfig,
          effectivePipelineStrategies,
          skippedBlockedStories: skippedFormatted,
          remainingCount: Math.max(0, totalQueued - (args.claim ? 1 : 0)),
          board,
        },
      };
    }
  );

  // ------ Git Preparation, Checks, Release & Run Recording ------

  server.registerTool(
    'prepare_story_git',
    {
      title: 'Prepare story Git feature branch/worktree',
      description:
        'Create and prepare a named Git feature branch (story/<id>-<slug>) for a story (checked out directly or in a git worktree). Defaults to requiring a feature branch so queued stories always execute on their own branch. Refuses if any Depends On User Story is not done.',
      inputSchema: {
        workspacePath: z.string().optional(),
        storyId: z.string().min(1),
        strategyOverride: gitStrategySchema.optional(),
        requireFeatureBranch: z
          .boolean()
          .optional()
          .describe('If true (default), upgrades current_branch to feature_branch so every queued story gets its own named feature branch.'),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const story = store.getStory(ws, args.storyId);
      const depCheck = store.checkStoryDependencies(ws, story.id);
      if (!depCheck.ok) {
        return {
          isError: true,
          content: [{ type: 'text', text: `ERROR: ${depCheck.message}` }],
          structuredContent: {
            gitResult: { ok: false, message: depCheck.message },
            unmetDependencies: depCheck.unmet,
            story,
            board: store.getBoardState(ws),
          },
        };
      }
      const cfg = store.readConfig(ws);
      let strategy = args.strategyOverride ?? store.getEffectiveGitStrategy(ws, story);
      if (args.requireFeatureBranch !== false && strategy === 'current_branch') {
        strategy = 'feature_branch';
      }
      const res = prepareStoryGit(ws, story.id, story.title, strategy, cfg.defaultBaseBranch);
      let updatedStory = story;
      if (res.ok) {
        const effectiveStrategies = store.getEffectivePipelineStrategies(ws, story);
        updatedStory = store.updateStory(ws, story.id, {
          gitBranch: res.branch ?? null,
          worktreePath: res.worktreePath !== ws ? res.worktreePath : null,
          pipelineStage: effectiveStrategies.runPlanner ? 'planning' : 'developing',
        });
      }
      const board = store.getBoardState(ws);
      return {
        content: [{ type: 'text', text: `${res.ok ? 'OK' : 'ERROR'}: ${res.message}` }],
        structuredContent: { gitResult: res, story: updatedStory, board },
      };
    }
  );

  server.registerTool(
    'run_validation_checks',
    {
      title: 'Run build & test checks',
      description:
        'Run the story validation commands (or fallback project build/test commands) inside the story feature branch / worktree, record a build/validation run, and return structured pass/fail results.',
      inputSchema: {
        workspacePath: z.string().optional(),
        storyId: z.string().min(1),
        commands: z.array(z.string().min(1)).optional().describe('Optional explicit commands to run instead of defaults.'),
        kind: z.enum(['build', 'validate']).optional().describe('Run kind to record (default "build").'),
        actor: z.string().optional().describe('Actor name (default "story-builder").'),
        iteration: z.number().int().min(1).optional(),
        recordRun: z.boolean().optional().describe('If true (default), saves results to .backlog/runs/.'),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const story = store.getStory(ws, args.storyId);
      const cfg = store.readConfig(ws);
      const targetCwd = story.worktreePath && fs.existsSync(story.worktreePath) ? story.worktreePath : ws;

      const cmds =
        args.commands && args.commands.length > 0
          ? args.commands
          : story.validationCommands.length > 0
            ? story.validationCommands
            : [cfg.buildCommand, cfg.testCommand].map((c) => c.trim()).filter(Boolean);

      if (cmds.length === 0) {
        const board = store.getBoardState(ws);
        return {
          content: [
            {
              type: 'text',
              text: 'No build/test commands configured on this story or project. Configure buildCommand/testCommand in Project Settings or pass commands explicitly.',
            },
          ],
          structuredContent: { checks: [], allPassed: true, board },
        };
      }

      const checks = cmds.map((cmd) => runShellCheck(cmd, targetCwd));
      const allPassed = checks.every((c) => c.passed);
      const diffSummary = getDiffSummary(targetCwd, cfg.defaultBaseBranch);
      const issues = checks
        .filter((c) => !c.passed)
        .map((c) => `Command failed (exit ${c.exitCode}): ${c.command}\n${c.output.slice(0, 1500)}`);

      let recordedRunId: string | undefined;
      if (args.recordRun !== false) {
        const { run } = store.recordRun(ws, {
          storyId: story.id,
          kind: args.kind ?? 'build',
          status: allPassed ? 'passed' : 'failed',
          actor: args.actor ?? 'story-builder',
          iteration: args.iteration,
          diffSummary,
          issues,
          summary: allPassed
            ? `All ${checks.length} build/test check(s) passed.`
            : `${checks.filter((c) => !c.passed).length} of ${checks.length} build/test check(s) failed.`,
          checks,
        });
        recordedRunId = run.id;
      }

      const board = store.getBoardState(ws);
      const textLines = checks.map(
        (c) => `[${c.passed ? 'PASS' : 'FAIL'}] (${c.durationMs}ms) ${c.command}\n${c.output.slice(0, 1200)}`
      );
      return {
        content: [{ type: 'text', text: textLines.join('\n\n') }],
        structuredContent: { checks, allPassed, issues, recordedRunId, diffSummary, board },
      };
    }
  );

  server.registerTool(
    'release_story_git',
    {
      title: 'Commit, merge, push, tag, and deploy story release',
      description:
        'Used by the Release Agent to commit the story feature branch, merge it into the base branch, tag the commit with the new version number, push branch & tag (if a remote exists), run the configured deployCommand, log a release run, and update the story status based on deployment outcome.',
      inputSchema: {
        workspacePath: z.string().optional(),
        storyId: z.string().min(1),
        commitMessage: z.string().optional().describe('Commit message for the feature branch commit.'),
        baseBranch: z.string().optional().describe('Target branch to merge into (defaults to config.defaultBaseBranch or main).'),
        version: z.string().optional().describe('Explicit version (e.g. "1.2.0"); if omitted, auto-bumps from latest git tag.'),
        bump: z.enum(['patch', 'minor', 'major']).optional().describe('Semver bump when version is omitted (default "patch").'),
        push: z.boolean().optional().describe('Push merged branch and tag to Git remote if configured (default true).'),
        deployCommandOverride: z.string().optional().describe('Optional deploy command overriding project config.deployCommand.'),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const story = store.getStory(ws, args.storyId);
      const cfg = store.readConfig(ws);
      const featureCwd = story.worktreePath && fs.existsSync(story.worktreePath) ? story.worktreePath : ws;
      const featureBranch = story.gitBranch || storyBranchName(story.id, story.title);
      const baseBranch = args.baseBranch || cfg.defaultBaseBranch || 'main';
      const commitMessage = args.commitMessage?.trim() || `${story.id}: ${story.title}`;
      const deployCommand =
        args.deployCommandOverride !== undefined ? args.deployCommandOverride : cfg.deployCommand;

      const releaseRes = releaseStoryGit({
        workspacePath: ws,
        featureCwd,
        featureBranch,
        baseBranch,
        commitMessage,
        version: args.version,
        tagPrefix: cfg.tagPrefix || 'v',
        bump: args.bump ?? 'patch',
        push: args.push !== false,
        deployCommand,
      });

      const finalStatus = releaseRes.ok ? 'done' : 'blocked';
      const finalStage: PipelineStage = releaseRes.ok ? 'released' : 'failed';

      const { run } = store.recordRun(ws, {
        storyId: story.id,
        kind: 'release',
        status: releaseRes.ok ? 'passed' : 'failed',
        actor: 'story-releaser',
        gitBranch: featureBranch,
        worktreePath: story.worktreePath,
        summary: releaseRes.ok
          ? `Released ${releaseRes.tag} (${releaseRes.commitSha ?? 'HEAD'}) merged into ${releaseRes.mergedInto}; deployment ${releaseRes.deploymentStatus}.`
          : `Release failed at step "${releaseRes.stepFailed}": ${releaseRes.error}`,
        issues: releaseRes.ok ? undefined : [releaseRes.error ?? `Failed at ${releaseRes.stepFailed}`],
        checks: releaseRes.deployCheck ? [releaseRes.deployCheck] : [],
        nextStoryStatus: finalStatus,
        nextPipelineStage: finalStage,
        blockerReason: releaseRes.ok ? undefined : `Release failed (${releaseRes.stepFailed}): ${releaseRes.error}`,
      });

      const updatedStory = store.updateStory(ws, story.id, {
        status: finalStatus,
        pipelineStage: finalStage,
        releaseVersion: releaseRes.version,
        releaseTag: releaseRes.tag,
        releaseCommit: releaseRes.commitSha ?? null,
        deploymentStatus: releaseRes.deploymentStatus,
        blockerReason: releaseRes.ok ? null : `Release failed (${releaseRes.stepFailed}): ${releaseRes.error}`,
      });

      const board = store.getBoardState(ws);
      return {
        content: [
          {
            type: 'text',
            text: [
              releaseRes.ok ? `RELEASE SUCCEEDED: ${releaseRes.tag}` : `RELEASE FAILED (${releaseRes.stepFailed}): ${releaseRes.error}`,
              ...releaseRes.stepsLog.map((s) => `- ${s}`),
              `Story ${updatedStory.id} status updated to "${updatedStory.status}".`,
            ].join('\n'),
          },
        ],
        structuredContent: { releaseResult: releaseRes, run, story: updatedStory, board },
      };
    }
  );

  server.registerTool(
    'record_execution_run',
    {
      title: 'Record pipeline agent run',
      description:
        'Persist an agent stage run (plan, verify_plan, implement, verify_code, build, release, validate) into .backlog/runs/RUN-xxx.json, capture documented issues & acceptance criteria verdicts, optionally append ambiguity decisions to the story Decisions Made list, and optionally advance story status and pipelineStage.',
      inputSchema: {
        workspacePath: z.string().optional(),
        storyId: z.string().min(1),
        kind: runKindSchema,
        status: z.enum(['running', 'passed', 'failed', 'needs_review']),
        actor: z.string().optional().describe('Agent role (e.g. "story-planner", "story-verifier", "story-developer", "story-builder", "story-releaser").'),
        iteration: z.number().int().min(1).optional(),
        executionMode: executionModeSchema.optional(),
        conversationId: z.string().optional(),
        summary: z.string().min(1),
        issues: z.array(z.string()).optional().describe('Documented issues returned by Verifier or Build Agent.'),
        includeGitDiff: z.boolean().optional().describe('If true (default), attaches current git diff summary.'),
        criterionVerdicts: z
          .array(
            z.object({
              criterionId: z.string().min(1),
              met: z.boolean(),
              evidence: z.string(),
            })
          )
          .optional(),
        nextStoryStatus: storyStatusSchema.optional(),
        nextPipelineStage: pipelineStageSchema.optional(),
        blockerReason: z.string().optional(),
        decisions: z
          .array(storyDecisionInputSchema)
          .optional()
          .describe('Optional ambiguity decisions made during this stage to append (idempotently) to the story Decisions Made list.'),
      },
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const story = store.getStory(ws, args.storyId);
      const cfg = store.readConfig(ws);
      const targetCwd = story.worktreePath && fs.existsSync(story.worktreePath) ? story.worktreePath : ws;
      const diffSummary = args.includeGitDiff !== false ? getDiffSummary(targetCwd, cfg.defaultBaseBranch) : undefined;
      const gitInfo = inspectGit(targetCwd);

      const {
        run,
        story: updatedStory,
        addedDecisions,
        deduplicatedDecisions,
      } = store.recordRun(ws, {
        storyId: args.storyId,
        kind: args.kind,
        status: args.status,
        actor: args.actor,
        iteration: args.iteration,
        executionMode: args.executionMode,
        conversationId: args.conversationId,
        gitBranch: gitInfo.branch ?? story.gitBranch,
        worktreePath: story.worktreePath,
        diffSummary,
        summary: args.summary,
        issues: args.issues,
        criterionVerdicts: args.criterionVerdicts,
        nextStoryStatus: args.nextStoryStatus,
        nextPipelineStage: args.nextPipelineStage,
        blockerReason: args.blockerReason,
        decisions: args.decisions,
      });

      const board = store.getBoardState(ws);
      const decisionsNote =
        addedDecisions.length > 0 || deduplicatedDecisions.length > 0
          ? ` (logged ${addedDecisions.length} new decision${addedDecisions.length === 1 ? '' : 's'}${
              deduplicatedDecisions.length > 0 ? `, ${deduplicatedDecisions.length} deduplicated` : ''
            })`
          : '';
      return {
        content: [
          {
            type: 'text',
            text: `Recorded ${run.id} (${run.kind}/${run.status}) for ${updatedStory.id} -> status=${updatedStory.status}, stage=${updatedStory.pipelineStage ?? 'idle'}${decisionsNote}.`,
          },
        ],
        structuredContent: { run, story: updatedStory, addedDecisions, deduplicatedDecisions, board },
      };
    }
  );

  // ------ App-only Tools ------

  server.registerTool(
    'app_get_run_details',
    {
      title: 'Get detailed run log',
      description: 'Fetch full execution/validation run details including documented issues, command outputs, and git diff summary.',
      inputSchema: {
        workspacePath: z.string().optional(),
        runId: z.string().min(1),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const run = store.getRun(ws, args.runId);
      return {
        content: [{ type: 'text', text: `${run.id}: ${run.summary}` }],
        structuredContent: { run },
      };
    }
  );

  server.registerTool(
    'app_update_workspace',
    {
      title: 'Update registered repository',
      description:
        'Update a registered SprintForge repository entry (display name, local path, and/or repo-wide model, thinkingLevel, planningStrategy, developmentStrategy & ambiguityStrategy). Syncs .backlog/config.json when initialized.',
      inputSchema: {
        originalPath: z.string().min(1),
        workspacePath: z.string().min(1).optional(),
        name: z.string().min(1).optional(),
        initIfMissing: z.boolean().optional(),
        model: repoModelSchema.optional(),
        thinkingLevel: repoThinkingLevelSchema.optional(),
        planningStrategy: repoPlanningStrategySchema.optional().describe('Repo-wide default Planning Strategy (plan_verify_iterative, plan_verify_once, plan_only, no_planning).'),
        developmentStrategy: repoDevelopmentStrategySchema.optional().describe('Repo-wide default Development Strategy (develop_build_verify_iterative, develop_build_verify_once, develop_build_only).'),
        ambiguityStrategy: repoAmbiguityStrategySchema.optional().describe('Repo-wide default Ambiguity Strategy (ask_user, best_judgment).'),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      const workspace = store.updateWorkspaceEntry(args.originalPath, {
        path: args.workspacePath,
        name: args.name,
        initIfMissing: args.initIfMissing,
        model: args.model,
        thinkingLevel: args.thinkingLevel,
        planningStrategy: args.planningStrategy,
        developmentStrategy: args.developmentStrategy,
        ambiguityStrategy: args.ambiguityStrategy,
      });
      const board = store.getBoardState();
      return {
        content: [{ type: 'text', text: `Updated repository "${workspace.name}" (${workspace.path}).` }],
        structuredContent: { workspace, board },
      };
    }
  );

  server.registerTool(
    'app_remove_workspace',
    {
      title: 'Remove workspace from recent list',
      description: 'Remove a workspace path from SprintForge recent workspaces registry (does not delete any files).',
      inputSchema: {
        workspacePath: z.string().min(1),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      store.removeWorkspaceFromRegistry(args.workspacePath);
      const board = store.getBoardState();
      return {
        content: [{ type: 'text', text: `Removed ${args.workspacePath} from recent workspaces.` }],
        structuredContent: { board },
      };
    }
  );

  server.registerTool(
    'app_get_diff_summary',
    {
      title: 'Get story git diff summary',
      description: 'Inspect git status and diff summary for a story workspace or worktree.',
      inputSchema: {
        workspacePath: z.string().optional(),
        storyId: z.string().min(1),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      const ws = requireWorkspace(args.workspacePath);
      const story = store.getStory(ws, args.storyId);
      const cfg = store.readConfig(ws);
      const targetCwd = story.worktreePath && fs.existsSync(story.worktreePath) ? story.worktreePath : ws;
      const diffSummary = getDiffSummary(targetCwd, cfg.defaultBaseBranch);
      return {
        content: [{ type: 'text', text: diffSummary }],
        structuredContent: { diffSummary, cwd: targetCwd },
      };
    }
  );

  return { server, store };
}
