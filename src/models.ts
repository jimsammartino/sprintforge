import type {
  GeminiModel,
  ProjectConfig,
  RepoModelSetting,
  RepoThinkingLevel,
  ResolvedStoryModelConfig,
  Story,
  StoryModelSetting,
  StoryThinkingLevel,
  ThinkingLevel,
  ThinkingSuffix,
} from './types.js';

export const GEMINI_MODELS = [
  'Gemini Neon',
  'Gemini Carbon',
  'Gemini Helium',
  'Gemini Hydrogen',
] as const;

export const CONCRETE_THINKING_LEVELS = ['low', 'medium', 'high', 'xhigh'] as const;

export const USE_REPO_DEFAULT_LABEL = '<Use Repo default>';
export const USE_CONVERSATION_DEFAULT_LABEL = '<Use Conversation default>';

export const GEMINI_MODEL_SUPPORTS_XHIGH: Record<GeminiModel, boolean> = {
  'Gemini Neon': true,
  'Gemini Carbon': false,
  'Gemini Helium': true,
  'Gemini Hydrogen': true,
};

export const STORY_MODEL_OPTIONS: ReadonlyArray<{ value: StoryModelSetting; label: string }> = [
  { value: 'repo_default', label: USE_REPO_DEFAULT_LABEL },
  ...GEMINI_MODELS.map((m) => ({ value: m, label: m })),
];

export const STORY_THINKING_OPTIONS: ReadonlyArray<{ value: StoryThinkingLevel; label: string }> = [
  { value: 'repo_default', label: USE_REPO_DEFAULT_LABEL },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'xhigh', label: 'Extra High' },
];

export const REPO_MODEL_OPTIONS: ReadonlyArray<{ value: RepoModelSetting; label: string }> = [
  { value: 'conversation_default', label: USE_CONVERSATION_DEFAULT_LABEL },
  ...GEMINI_MODELS.map((m) => ({ value: m, label: m })),
];

export const REPO_THINKING_OPTIONS: ReadonlyArray<{ value: RepoThinkingLevel; label: string }> = [
  { value: 'conversation_default', label: USE_CONVERSATION_DEFAULT_LABEL },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'xhigh', label: 'Extra High' },
];

export function isGeminiModel(v: unknown): v is GeminiModel {
  return typeof v === 'string' && (GEMINI_MODELS as readonly string[]).includes(v);
}

export function isRepoModelSetting(v: unknown): v is RepoModelSetting {
  return v === 'conversation_default' || isGeminiModel(v);
}

export function isStoryModelSetting(v: unknown): v is StoryModelSetting {
  return v === 'repo_default' || isGeminiModel(v);
}

export function isConcreteThinkingLevel(v: unknown): v is ThinkingLevel {
  return typeof v === 'string' && (CONCRETE_THINKING_LEVELS as readonly string[]).includes(v);
}

export function isRepoThinkingLevel(v: unknown): v is RepoThinkingLevel {
  return v === 'conversation_default' || isConcreteThinkingLevel(v);
}

export function isStoryThinkingLevel(v: unknown): v is StoryThinkingLevel {
  return v === 'repo_default' || isConcreteThinkingLevel(v);
}

export function formatThinkingLabel(level: RepoThinkingLevel | StoryThinkingLevel): string {
  switch (level) {
    case 'repo_default':
      return USE_REPO_DEFAULT_LABEL;
    case 'conversation_default':
      return USE_CONVERSATION_DEFAULT_LABEL;
    case 'low':
      return 'Low';
    case 'medium':
      return 'Medium';
    case 'high':
      return 'High';
    case 'xhigh':
      return 'Extra High';
  }
}

export function formatModelLabel(model: RepoModelSetting | StoryModelSetting): string {
  switch (model) {
    case 'repo_default':
      return USE_REPO_DEFAULT_LABEL;
    case 'conversation_default':
      return USE_CONVERSATION_DEFAULT_LABEL;
    default:
      return model;
  }
}

export function thinkingLevelToSuffix(level: ThinkingLevel): ThinkingSuffix {
  switch (level) {
    case 'low':
      return '(Low)';
    case 'medium':
      return '(Medium)';
    case 'high':
      return '(High)';
    case 'xhigh':
      return '(XHigh)';
  }
}

export function resolveStoryModelConfig(
  story: Pick<Story, 'model' | 'thinkingLevel'>,
  config?: Pick<ProjectConfig, 'model' | 'thinkingLevel'>
): ResolvedStoryModelConfig {
  const repoModel: RepoModelSetting =
    config && isRepoModelSetting(config.model) ? config.model : 'conversation_default';
  const repoThinkingLevel: RepoThinkingLevel =
    config && isRepoThinkingLevel(config.thinkingLevel) ? config.thinkingLevel : 'conversation_default';

  const storyModel: StoryModelSetting = isStoryModelSetting(story.model) ? story.model : 'repo_default';
  const storyThinkingLevel: StoryThinkingLevel = isStoryThinkingLevel(story.thinkingLevel)
    ? story.thinkingLevel
    : 'repo_default';

  const effectiveModel: RepoModelSetting = storyModel === 'repo_default' ? repoModel : storyModel;
  const effectiveThinkingLevel: RepoThinkingLevel =
    storyThinkingLevel === 'repo_default' ? repoThinkingLevel : storyThinkingLevel;

  const xhighFallbackApplied =
    effectiveModel !== 'conversation_default' &&
    !GEMINI_MODEL_SUPPORTS_XHIGH[effectiveModel] &&
    effectiveThinkingLevel === 'xhigh';

  const thinkingSuffix: ThinkingSuffix | undefined =
    effectiveThinkingLevel === 'conversation_default'
      ? undefined
      : xhighFallbackApplied
        ? '(High)'
        : thinkingLevelToSuffix(effectiveThinkingLevel);

  const subagentModel: string | undefined =
    effectiveModel !== 'conversation_default' && thinkingSuffix !== undefined
      ? `${effectiveModel} ${thinkingSuffix}`
      : undefined;

  return {
    storyModel,
    storyThinkingLevel,
    repoModel,
    repoThinkingLevel,
    effectiveModel,
    effectiveThinkingLevel,
    thinkingSuffix,
    subagentModel,
    xhighFallbackApplied,
  };
}
