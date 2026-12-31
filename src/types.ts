export type GitStrategy = 'current_branch' | 'feature_branch' | 'git_worktree';

export type EpicStatus = 'planning' | 'active' | 'completed' | 'archived';

export type SprintStatus = 'planning' | 'active' | 'completed';

export type StoryStatus =
  | 'draft'
  | 'ready'
  | 'queued'
  | 'in_progress'
  | 'validating'
  | 'in_review'
  | 'done'
  | 'blocked';

export type PipelineStage =
  | 'idle'
  | 'git_branch'
  | 'planning'
  | 'verifying_plan'
  | 'developing'
  | 'verifying_code'
  | 'building'
  | 'releasing'
  | 'released'
  | 'failed';

export type Priority = 'low' | 'medium' | 'high' | 'critical';

export type GeminiModel =
  | 'Gemini Neon'
  | 'Gemini Carbon'
  | 'Gemini Helium'
  | 'Gemini Hydrogen';

export type RepoModelSetting = 'conversation_default' | GeminiModel;

export type StoryModelSetting = 'repo_default' | GeminiModel;

export type ThinkingLevel = 'low' | 'medium' | 'high' | 'xhigh';

export type RepoThinkingLevel = 'conversation_default' | ThinkingLevel;

export type StoryThinkingLevel = 'repo_default' | ThinkingLevel;

export type ThinkingSuffix = '(Low)' | '(Medium)' | '(High)' | '(XHigh)';

export interface ResolvedStoryModelConfig {
  storyModel: StoryModelSetting;
  storyThinkingLevel: StoryThinkingLevel;
  repoModel: RepoModelSetting;
  repoThinkingLevel: RepoThinkingLevel;
  effectiveModel: RepoModelSetting;
  effectiveThinkingLevel: RepoThinkingLevel;
  thinkingSuffix?: ThinkingSuffix;
  subagentModel?: string;
  xhighFallbackApplied: boolean;
}

export type PlanningStrategy =
  | 'plan_verify_iterative'
  | 'plan_verify_once'
  | 'plan_only'
  | 'no_planning';

export type StoryPlanningStrategy = 'repo_default' | PlanningStrategy;

export type DevelopmentStrategy =
  | 'develop_build_verify_iterative'
  | 'develop_build_verify_once'
  | 'develop_build_only';

export type StoryDevelopmentStrategy = 'repo_default' | DevelopmentStrategy;

export type AmbiguityStrategy = 'ask_user' | 'best_judgment';

export type StoryAmbiguityStrategy = 'repo_default' | AmbiguityStrategy;

export interface ResolvedStoryPipelineStrategies {
  storyPlanningStrategy: StoryPlanningStrategy;
  storyDevelopmentStrategy: StoryDevelopmentStrategy;
  storyAmbiguityStrategy: StoryAmbiguityStrategy;
  repoPlanningStrategy: PlanningStrategy;
  repoDevelopmentStrategy: DevelopmentStrategy;
  repoAmbiguityStrategy: AmbiguityStrategy;
  effectivePlanningStrategy: PlanningStrategy;
  effectiveDevelopmentStrategy: DevelopmentStrategy;
  effectiveAmbiguityStrategy: AmbiguityStrategy;
  runPlanner: boolean;
  runPlanVerifier: boolean;
  iteratePlanVerification: boolean;
  runCodeVerifier: boolean;
  iterateCodeVerification: boolean;
  iterateBuildFixes: boolean;
  askUserOnAmbiguity: boolean;
}

export type ExecutionMode = 'current_chat' | 'background_chat';

export type ArtifactKind =
  | 'process_diagram'
  | 'ui_wireframe'
  | 'specification'
  | 'flowchart'
  | 'diagram'
  | 'sample_data'
  | 'email'
  | 'other';

export interface StoryArtifact {
  id: string;
  name: string;
  filePath: string;
  kind?: ArtifactKind;
  generated?: boolean;
  addedAt: string;
}

export type BacklogArtifact = StoryArtifact;

export interface AcceptanceCriterion {
  id: string;
  text: string;
  met: boolean;
  evidence?: string;
}

export type StoryDecisionSource = 'joint' | 'unilateral';

export interface StoryDecision {
  id: string;
  question: string;
  decision: string;
  source: StoryDecisionSource;
  actor?: string;
  stage?: string;
  rationale?: string;
  decidedAt: string;
}

export interface StoryDecisionInput {
  question: string;
  decision: string;
  source: StoryDecisionSource;
  actor?: string;
  stage?: string;
  rationale?: string;
  decidedAt?: string;
}

export interface Epic {
  id: string;
  title: string;
  status: EpicStatus;
  priority: Priority;
  description: string;
  goals: string[];
  artifacts: StoryArtifact[];
  createdAt: string;
  updatedAt: string;
  filePath?: string;
}

export interface Sprint {
  id: string;
  name: string;
  goal: string;
  status: SprintStatus;
  gitStrategy?: GitStrategy;
  startDate?: string;
  endDate?: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
  filePath?: string;
}

export interface UnmetDependency {
  id: string;
  title?: string;
  status: StoryStatus | 'missing';
}

export interface Story {
  id: string;
  title: string;
  description: string;
  epicId?: string;
  sprintId?: string;
  status: StoryStatus;
  pipelineStage?: PipelineStage;
  priority: Priority;
  model: StoryModelSetting;
  thinkingLevel: StoryThinkingLevel;
  planningStrategy: StoryPlanningStrategy;
  developmentStrategy: StoryDevelopmentStrategy;
  ambiguityStrategy: StoryAmbiguityStrategy;
  points?: number;
  queueOrder?: number;
  labels: string[];
  dependsOn: string[];
  acceptanceCriteria: AcceptanceCriterion[];
  validationCommands: string[];
  artifacts: StoryArtifact[];
  decisionsMade: StoryDecision[];
  planFilePath?: string;
  gitBranch?: string;
  worktreePath?: string;
  executionMode?: ExecutionMode;
  conversationId?: string;
  blockerReason?: string;
  lastRunId?: string;
  lastValidationStatus?: 'passed' | 'failed' | 'pending';
  releaseVersion?: string;
  releaseTag?: string;
  releaseCommit?: string;
  deploymentStatus?: 'succeeded' | 'failed' | 'skipped';
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
  filePath?: string;
}

export interface ValidationCheckResult {
  command: string;
  cwd: string;
  exitCode: number;
  passed: boolean;
  durationMs: number;
  output: string;
}

export interface CriterionVerdict {
  criterionId: string;
  met: boolean;
  evidence: string;
}

export type ExecutionRunKind =
  | 'plan'
  | 'verify_plan'
  | 'implement'
  | 'verify_code'
  | 'build'
  | 'release'
  | 'validate';

export interface ExecutionRun {
  id: string;
  storyId: string;
  kind: ExecutionRunKind;
  status: 'running' | 'passed' | 'failed' | 'needs_review';
  actor: string;
  iteration?: number;
  executionMode?: ExecutionMode;
  conversationId?: string;
  gitBranch?: string;
  worktreePath?: string;
  diffSummary?: string;
  summary: string;
  issues?: string[];
  checks: ValidationCheckResult[];
  criterionVerdicts: CriterionVerdict[];
  startedAt: string;
  finishedAt?: string;
}

export interface ProjectConfig {
  version: number;
  projectName: string;
  gitStrategy: GitStrategy;
  defaultBaseBranch?: string;
  model: RepoModelSetting;
  thinkingLevel: RepoThinkingLevel;
  planningStrategy: PlanningStrategy;
  developmentStrategy: DevelopmentStrategy;
  ambiguityStrategy: AmbiguityStrategy;
  buildCommand: string;
  testCommand: string;
  deployCommand: string;
  versionFile?: string;
  tagPrefix: string;
  maxReviewIterations: number;
  dailyProgressReportRecipients: string[];
  nextIds: {
    epic: number;
    sprint: number;
    story: number;
    run: number;
  };
}

export interface DailyProgressStoryEntry {
  id: string;
  title: string;
  epic: string;
  sprint: string;
  priority: Priority;
  status: StoryStatus;
  completedAt: string;
}

export interface DailyProgressReport {
  workspacePath: string;
  projectName: string;
  date: string;
  recipients: string[];
  subject: string;
  stories: DailyProgressStoryEntry[];
  shouldSend: boolean;
  htmlBody: string;
  markdownTable: string;
  htmlFilePath?: string;
}

export interface WorkspaceEntry {
  path: string;
  name: string;
  lastOpenedAt: string;
  initialized?: boolean;
  exists?: boolean;
  model?: RepoModelSetting;
  thinkingLevel?: RepoThinkingLevel;
  planningStrategy?: PlanningStrategy;
  developmentStrategy?: DevelopmentStrategy;
  ambiguityStrategy?: AmbiguityStrategy;
}

export interface WorkspaceRegistry {
  activeWorkspace?: string;
  workspaces: WorkspaceEntry[];
}

export interface GitWorktreeInfo {
  path: string;
  branch?: string;
  head?: string;
}

export interface GitInfo {
  isGitRepo: boolean;
  branch?: string;
  dirtyCount: number;
  headCommit?: string;
  worktrees: GitWorktreeInfo[];
  error?: string;
}

export interface RunSummary {
  id: string;
  storyId: string;
  kind: ExecutionRunKind;
  status: ExecutionRun['status'];
  actor: string;
  iteration?: number;
  summary: string;
  issueCount: number;
  passedChecks: number;
  totalChecks: number;
  metCriteria: number;
  totalCriteria: number;
  startedAt: string;
  finishedAt?: string;
}

export interface BoardState {
  workspacePath?: string;
  initialized: boolean;
  config?: ProjectConfig;
  git?: GitInfo;
  epics: Epic[];
  sprints: Sprint[];
  stories: Story[];
  queue: Story[];
  recentRuns: RunSummary[];
  workspaces: WorkspaceEntry[];
}
