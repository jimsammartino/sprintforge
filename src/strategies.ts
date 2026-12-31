import type {
  AmbiguityStrategy,
  DevelopmentStrategy,
  PlanningStrategy,
  ProjectConfig,
  ResolvedStoryPipelineStrategies,
  Story,
  StoryAmbiguityStrategy,
  StoryDevelopmentStrategy,
  StoryPlanningStrategy,
} from './types.js';

export const PLANNING_STRATEGIES = [
  'plan_verify_iterative',
  'plan_verify_once',
  'plan_only',
  'no_planning',
] as const;

export const DEVELOPMENT_STRATEGIES = [
  'develop_build_verify_iterative',
  'develop_build_verify_once',
  'develop_build_only',
] as const;

export const AMBIGUITY_STRATEGIES = ['ask_user', 'best_judgment'] as const;

export const DEFAULT_REPO_PLANNING_STRATEGY: PlanningStrategy = 'plan_verify_iterative';
export const DEFAULT_REPO_DEVELOPMENT_STRATEGY: DevelopmentStrategy = 'develop_build_verify_iterative';
export const DEFAULT_REPO_AMBIGUITY_STRATEGY: AmbiguityStrategy = 'ask_user';
export const DEFAULT_STORY_PLANNING_STRATEGY: StoryPlanningStrategy = 'repo_default';
export const DEFAULT_STORY_DEVELOPMENT_STRATEGY: StoryDevelopmentStrategy = 'repo_default';
export const DEFAULT_STORY_AMBIGUITY_STRATEGY: StoryAmbiguityStrategy = 'repo_default';

const USE_REPO_DEFAULT_LABEL = '<Use Repo default>';

export const REPO_PLANNING_STRATEGY_OPTIONS: ReadonlyArray<{ value: PlanningStrategy; label: string }> = [
  { value: 'plan_verify_iterative', label: '[Recommended] Plan and Verify iteratively' },
  { value: 'plan_verify_once', label: 'Plan and Verify (cancel if verification fails)' },
  { value: 'plan_only', label: 'Plan only' },
  { value: 'no_planning', label: 'No planning' },
];

export const STORY_PLANNING_STRATEGY_OPTIONS: ReadonlyArray<{ value: StoryPlanningStrategy; label: string }> = [
  { value: 'repo_default', label: USE_REPO_DEFAULT_LABEL },
  ...REPO_PLANNING_STRATEGY_OPTIONS,
];

export const REPO_DEVELOPMENT_STRATEGY_OPTIONS: ReadonlyArray<{ value: DevelopmentStrategy; label: string }> = [
  { value: 'develop_build_verify_iterative', label: '[Recommended] Develop, Build and Verify iteratively' },
  { value: 'develop_build_verify_once', label: 'Develop, Build and Verify (cancel if verification fails)' },
  { value: 'develop_build_only', label: 'Develop and Build only' },
];

export const STORY_DEVELOPMENT_STRATEGY_OPTIONS: ReadonlyArray<{ value: StoryDevelopmentStrategy; label: string }> = [
  { value: 'repo_default', label: USE_REPO_DEFAULT_LABEL },
  ...REPO_DEVELOPMENT_STRATEGY_OPTIONS,
];

export const REPO_AMBIGUITY_STRATEGY_OPTIONS: ReadonlyArray<{ value: AmbiguityStrategy; label: string }> = [
  { value: 'ask_user', label: '[Suggested] Ask me if you have any questions' },
  { value: 'best_judgment', label: 'Use your best judgment' },
];

export const STORY_AMBIGUITY_STRATEGY_OPTIONS: ReadonlyArray<{ value: StoryAmbiguityStrategy; label: string }> = [
  { value: 'repo_default', label: USE_REPO_DEFAULT_LABEL },
  ...REPO_AMBIGUITY_STRATEGY_OPTIONS,
];

export function isPlanningStrategy(v: unknown): v is PlanningStrategy {
  return typeof v === 'string' && (PLANNING_STRATEGIES as readonly string[]).includes(v);
}

export function isStoryPlanningStrategy(v: unknown): v is StoryPlanningStrategy {
  return v === 'repo_default' || isPlanningStrategy(v);
}

export function isDevelopmentStrategy(v: unknown): v is DevelopmentStrategy {
  return typeof v === 'string' && (DEVELOPMENT_STRATEGIES as readonly string[]).includes(v);
}

export function isStoryDevelopmentStrategy(v: unknown): v is StoryDevelopmentStrategy {
  return v === 'repo_default' || isDevelopmentStrategy(v);
}

export function isAmbiguityStrategy(v: unknown): v is AmbiguityStrategy {
  return typeof v === 'string' && (AMBIGUITY_STRATEGIES as readonly string[]).includes(v);
}

export function isStoryAmbiguityStrategy(v: unknown): v is StoryAmbiguityStrategy {
  return v === 'repo_default' || isAmbiguityStrategy(v);
}

export function formatPlanningStrategyLabel(strategy: PlanningStrategy | StoryPlanningStrategy): string {
  switch (strategy) {
    case 'repo_default':
      return USE_REPO_DEFAULT_LABEL;
    case 'plan_verify_iterative':
      return '[Recommended] Plan and Verify iteratively';
    case 'plan_verify_once':
      return 'Plan and Verify (cancel if verification fails)';
    case 'plan_only':
      return 'Plan only';
    case 'no_planning':
      return 'No planning';
  }
}

export function formatDevelopmentStrategyLabel(strategy: DevelopmentStrategy | StoryDevelopmentStrategy): string {
  switch (strategy) {
    case 'repo_default':
      return USE_REPO_DEFAULT_LABEL;
    case 'develop_build_verify_iterative':
      return '[Recommended] Develop, Build and Verify iteratively';
    case 'develop_build_verify_once':
      return 'Develop, Build and Verify (cancel if verification fails)';
    case 'develop_build_only':
      return 'Develop and Build only';
  }
}

export function formatPlanningStrategyShortLabel(strategy: PlanningStrategy): string {
  switch (strategy) {
    case 'plan_verify_iterative':
      return 'Plan+Verify (Iter)';
    case 'plan_verify_once':
      return 'Plan+Verify (Once)';
    case 'plan_only':
      return 'Plan only';
    case 'no_planning':
      return 'No planning';
  }
}

export function formatDevelopmentStrategyShortLabel(strategy: DevelopmentStrategy): string {
  switch (strategy) {
    case 'develop_build_verify_iterative':
      return 'Dev+Build+Verify (Iter)';
    case 'develop_build_verify_once':
      return 'Dev+Build+Verify (Once)';
    case 'develop_build_only':
      return 'Dev+Build only';
  }
}

export function formatAmbiguityStrategyLabel(strategy: AmbiguityStrategy | StoryAmbiguityStrategy): string {
  switch (strategy) {
    case 'repo_default':
      return USE_REPO_DEFAULT_LABEL;
    case 'ask_user':
      return '[Suggested] Ask me if you have any questions';
    case 'best_judgment':
      return 'Use your best judgment';
  }
}

export function formatAmbiguityStrategyShortLabel(strategy: AmbiguityStrategy): string {
  switch (strategy) {
    case 'ask_user':
      return 'Ask User';
    case 'best_judgment':
      return 'Best Judgment';
  }
}

export function resolveStoryPipelineStrategies(
  story: Partial<Pick<Story, 'planningStrategy' | 'developmentStrategy' | 'ambiguityStrategy'>>,
  config?: Partial<Pick<ProjectConfig, 'planningStrategy' | 'developmentStrategy' | 'ambiguityStrategy'>>
): ResolvedStoryPipelineStrategies {
  const repoPlanningStrategy: PlanningStrategy =
    config && isPlanningStrategy(config.planningStrategy)
      ? config.planningStrategy
      : DEFAULT_REPO_PLANNING_STRATEGY;
  const repoDevelopmentStrategy: DevelopmentStrategy =
    config && isDevelopmentStrategy(config.developmentStrategy)
      ? config.developmentStrategy
      : DEFAULT_REPO_DEVELOPMENT_STRATEGY;
  const repoAmbiguityStrategy: AmbiguityStrategy =
    config && isAmbiguityStrategy(config.ambiguityStrategy)
      ? config.ambiguityStrategy
      : DEFAULT_REPO_AMBIGUITY_STRATEGY;

  const storyPlanningStrategy: StoryPlanningStrategy = isStoryPlanningStrategy(story.planningStrategy)
    ? story.planningStrategy
    : DEFAULT_STORY_PLANNING_STRATEGY;
  const storyDevelopmentStrategy: StoryDevelopmentStrategy = isStoryDevelopmentStrategy(story.developmentStrategy)
    ? story.developmentStrategy
    : DEFAULT_STORY_DEVELOPMENT_STRATEGY;
  const storyAmbiguityStrategy: StoryAmbiguityStrategy = isStoryAmbiguityStrategy(story.ambiguityStrategy)
    ? story.ambiguityStrategy
    : DEFAULT_STORY_AMBIGUITY_STRATEGY;

  const effectivePlanningStrategy: PlanningStrategy =
    storyPlanningStrategy === 'repo_default' ? repoPlanningStrategy : storyPlanningStrategy;
  const effectiveDevelopmentStrategy: DevelopmentStrategy =
    storyDevelopmentStrategy === 'repo_default' ? repoDevelopmentStrategy : storyDevelopmentStrategy;
  const effectiveAmbiguityStrategy: AmbiguityStrategy =
    storyAmbiguityStrategy === 'repo_default' ? repoAmbiguityStrategy : storyAmbiguityStrategy;

  const runPlanner = effectivePlanningStrategy !== 'no_planning';
  const runPlanVerifier =
    effectivePlanningStrategy === 'plan_verify_iterative' || effectivePlanningStrategy === 'plan_verify_once';
  const iteratePlanVerification = effectivePlanningStrategy === 'plan_verify_iterative';
  const runCodeVerifier =
    effectiveDevelopmentStrategy === 'develop_build_verify_iterative' ||
    effectiveDevelopmentStrategy === 'develop_build_verify_once';
  const iterateCodeVerification = effectiveDevelopmentStrategy === 'develop_build_verify_iterative';
  const iterateBuildFixes =
    effectiveDevelopmentStrategy === 'develop_build_verify_iterative' ||
    effectiveDevelopmentStrategy === 'develop_build_only';
  const askUserOnAmbiguity = effectiveAmbiguityStrategy === 'ask_user';

  return {
    storyPlanningStrategy,
    storyDevelopmentStrategy,
    storyAmbiguityStrategy,
    repoPlanningStrategy,
    repoDevelopmentStrategy,
    repoAmbiguityStrategy,
    effectivePlanningStrategy,
    effectiveDevelopmentStrategy,
    effectiveAmbiguityStrategy,
    runPlanner,
    runPlanVerifier,
    iteratePlanVerification,
    runCodeVerifier,
    iterateCodeVerification,
    iterateBuildFixes,
    askUserOnAmbiguity,
  };
}
