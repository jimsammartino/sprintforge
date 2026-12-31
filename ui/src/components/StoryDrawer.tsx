import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getDependedOnByStories, normalizeDependsOn } from '../../../src/dependencies';
import {
  STORY_MODEL_OPTIONS,
  STORY_THINKING_OPTIONS,
  formatModelLabel,
  formatThinkingLabel,
} from '../../../src/models';
import {
  STORY_AMBIGUITY_STRATEGY_OPTIONS,
  STORY_DEVELOPMENT_STRATEGY_OPTIONS,
  STORY_PLANNING_STRATEGY_OPTIONS,
  formatAmbiguityStrategyLabel,
  formatDevelopmentStrategyLabel,
  formatPlanningStrategyLabel,
  resolveStoryPipelineStrategies,
} from '../../../src/strategies';
import type {
  AcceptanceCriterion,
  BoardState,
  GitStrategy,
  PipelineStage,
  Priority,
  Story,
  StoryAmbiguityStrategy,
  StoryDevelopmentStrategy,
  StoryModelSetting,
  StoryPlanningStrategy,
  StoryStatus,
  StoryThinkingLevel,
} from '../../../src/types';
import { formatArtifactKindLabel, resolveArtifactPath } from '../artifacts';
import type { GeneratableArtifactType } from '../prompts';
import { DependsOnSection } from './DependsOnSection';

export interface StoryDrawerProps {
  board: BoardState;
  story: Story;
  canMessage: boolean;
  canUpdateContext: boolean;
  busy: boolean;
  onClose: () => void;
  onSave: (patch: Record<string, unknown>) => Promise<boolean>;
  onSelectStory: (storyId: string) => void;
  onDelete: (id: string) => Promise<void>;
  onQueue: (id: string) => Promise<void>;
  onPrepareGit: (story: Story, strategy?: GitStrategy) => Promise<void>;
  onRunChecks: (id: string) => Promise<void>;
  onRefineWithAi: (story: Story) => Promise<void>;
  onExecuteStory: (story: Story, mode: 'current_chat' | 'background_chat') => Promise<void>;
  onValidateWithAi: (story: Story) => Promise<void>;
  onAttachContext: (story: Story) => Promise<void>;
  onOpenFile: (filePath: string) => Promise<void>;
  onAddArtifactFiles: (storyId: string, files: File[]) => Promise<void>;
  onRemoveArtifact: (storyId: string, artifactId: string) => Promise<void>;
  onGenerateArtifact: (savePatch: Record<string, unknown>, option: GeneratableArtifactType) => Promise<void>;
}

const GENERATE_ARTIFACT_OPTIONS: Array<{ value: GeneratableArtifactType; label: string }> = [
  { value: 'process_diagram', label: 'Process Diagram' },
  { value: 'ui_wireframe', label: 'UI Wireframe' },
];

const STATUSES: StoryStatus[] = [
  'draft',
  'ready',
  'queued',
  'in_progress',
  'validating',
  'in_review',
  'done',
  'blocked',
];

const PRIORITIES: Priority[] = ['low', 'medium', 'high', 'critical'];

const PIPELINE_STEPS: Array<{ key: PipelineStage; label: string }> = [
  { key: 'git_branch', label: '1. Branch' },
  { key: 'planning', label: '2. Plan' },
  { key: 'verifying_plan', label: '3. Verify Plan' },
  { key: 'developing', label: '4. Develop' },
  { key: 'verifying_code', label: '5. Verify Code' },
  { key: 'building', label: '6. Build' },
  { key: 'releasing', label: '7. Release' },
];

function getStepState(
  current: PipelineStage | undefined,
  stepKey: PipelineStage,
  isSkipped: boolean
): 'idle' | 'active' | 'done' | 'failed' | 'skipped' {
  if (isSkipped && current !== stepKey) return 'skipped';
  if (!current || current === 'idle') return 'idle';
  if (current === 'released') return 'done';
  if (current === 'failed') return 'failed';
  const curIdx = PIPELINE_STEPS.findIndex((s) => s.key === current);
  const stepIdx = PIPELINE_STEPS.findIndex((s) => s.key === stepKey);
  if (curIdx < 0 || stepIdx < 0) return 'idle';
  if (stepIdx < curIdx) return 'done';
  if (stepIdx === curIdx) return 'active';
  return 'idle';
}

export const StoryDrawer: React.FC<StoryDrawerProps> = ({
  board,
  story,
  canMessage,
  canUpdateContext,
  busy,
  onClose,
  onSave,
  onSelectStory,
  onDelete,
  onQueue,
  onPrepareGit,
  onRunChecks,
  onRefineWithAi,
  onExecuteStory,
  onValidateWithAi,
  onAttachContext,
  onOpenFile,
  onAddArtifactFiles,
  onRemoveArtifact,
  onGenerateArtifact,
}) => {
  const [title, setTitle] = useState(story.title);
  const [description, setDescription] = useState(story.description);
  const [status, setStatus] = useState<StoryStatus>(story.status);
  const [priority, setPriority] = useState<Priority>(story.priority);
  const [model, setModel] = useState<StoryModelSetting>(story.model ?? 'repo_default');
  const [thinkingLevel, setThinkingLevel] = useState<StoryThinkingLevel>(story.thinkingLevel ?? 'repo_default');
  const [planningStrategy, setPlanningStrategy] = useState<StoryPlanningStrategy>(
    story.planningStrategy ?? 'repo_default'
  );
  const [developmentStrategy, setDevelopmentStrategy] = useState<StoryDevelopmentStrategy>(
    story.developmentStrategy ?? 'repo_default'
  );
  const [ambiguityStrategy, setAmbiguityStrategy] = useState<StoryAmbiguityStrategy>(
    story.ambiguityStrategy ?? 'repo_default'
  );
  const [epicId, setEpicId] = useState(story.epicId ?? '');
  const [sprintId, setSprintId] = useState(story.sprintId ?? '');
  const [points, setPoints] = useState(story.points !== undefined ? String(story.points) : '');
  const [blockerReason, setBlockerReason] = useState(story.blockerReason ?? '');
  const [criteria, setCriteria] = useState<AcceptanceCriterion[]>(story.acceptanceCriteria);
  const [newCriterion, setNewCriterion] = useState('');
  const [commandsText, setCommandsText] = useState(story.validationCommands.join('\n'));
  const [dependsOn, setDependsOn] = useState<string[]>(story.dependsOn ?? []);
  const [pendingNav, setPendingNav] = useState<
    null | { type: 'open_story'; storyId: string } | { type: 'close' }
  >(null);
  const [generateMenuOpen, setGenerateMenuOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const generateMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!generateMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (generateMenuRef.current && !generateMenuRef.current.contains(e.target as Node)) {
        setGenerateMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGenerateMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [generateMenuOpen]);

  useEffect(() => {
    setTitle(story.title);
    setDescription(story.description);
    setStatus(story.status);
    setPriority(story.priority);
    setModel(story.model ?? 'repo_default');
    setThinkingLevel(story.thinkingLevel ?? 'repo_default');
    setPlanningStrategy(story.planningStrategy ?? 'repo_default');
    setDevelopmentStrategy(story.developmentStrategy ?? 'repo_default');
    setAmbiguityStrategy(story.ambiguityStrategy ?? 'repo_default');
    setEpicId(story.epicId ?? '');
    setSprintId(story.sprintId ?? '');
    setPoints(story.points !== undefined ? String(story.points) : '');
    setBlockerReason(story.blockerReason ?? '');
    setCriteria(story.acceptanceCriteria);
    setCommandsText(story.validationCommands.join('\n'));
    setDependsOn(story.dependsOn ?? []);
  }, [story]);

  const dependedOnBy = useMemo(
    () => getDependedOnByStories(story.id, board.stories),
    [story.id, board.stories]
  );

  const hasUnsavedChanges = useMemo(() => {
    if (title !== story.title) return true;
    if (description !== story.description) return true;
    if (status !== story.status) return true;
    if (priority !== story.priority) return true;
    if (model !== (story.model ?? 'repo_default')) return true;
    if (thinkingLevel !== (story.thinkingLevel ?? 'repo_default')) return true;
    if (planningStrategy !== (story.planningStrategy ?? 'repo_default')) return true;
    if (developmentStrategy !== (story.developmentStrategy ?? 'repo_default')) return true;
    if (ambiguityStrategy !== (story.ambiguityStrategy ?? 'repo_default')) return true;
    if (epicId !== (story.epicId ?? '')) return true;
    if (sprintId !== (story.sprintId ?? '')) return true;
    if (points.trim() !== (story.points !== undefined ? String(story.points) : '')) return true;
    if (blockerReason !== (story.blockerReason ?? '')) return true;

    const currentCmds = commandsText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const savedCmds = story.validationCommands.map((l) => l.trim()).filter(Boolean);
    if (currentCmds.length !== savedCmds.length) return true;
    for (let i = 0; i < currentCmds.length; i += 1) {
      if (currentCmds[i] !== savedCmds[i]) return true;
    }

    if (criteria.length !== story.acceptanceCriteria.length) return true;
    for (let i = 0; i < criteria.length; i += 1) {
      const a = criteria[i];
      const b = story.acceptanceCriteria[i];
      if (a.id !== b.id || a.text !== b.text || a.met !== b.met || (a.evidence ?? '') !== (b.evidence ?? '')) {
        return true;
      }
    }

    const savedDeps = story.dependsOn ?? [];
    if (dependsOn.length !== savedDeps.length) return true;
    for (let i = 0; i < dependsOn.length; i += 1) {
      if (dependsOn[i] !== savedDeps[i]) return true;
    }

    return false;
  }, [
    title,
    description,
    status,
    priority,
    model,
    thinkingLevel,
    planningStrategy,
    developmentStrategy,
    ambiguityStrategy,
    epicId,
    sprintId,
    points,
    blockerReason,
    commandsText,
    criteria,
    dependsOn,
    story,
  ]);

  const gatedStory: Story = useMemo(
    () => ({
      ...story,
      dependsOn: normalizeDependsOn([...(story.dependsOn ?? []), ...dependsOn]),
    }),
    [story, dependsOn]
  );

  const requestOpenStory = (targetStoryId: string) => {
    if (targetStoryId === story.id) return;
    if (hasUnsavedChanges) {
      setPendingNav({ type: 'open_story', storyId: targetStoryId });
      return;
    }
    onSelectStory(targetStoryId);
  };

  const requestClose = () => {
    if (hasUnsavedChanges) {
      setPendingNav({ type: 'close' });
      return;
    }
    onClose();
  };

  const effectiveGitStrategy: GitStrategy = (() => {
    if (sprintId) {
      const sp = board.sprints.find((s) => s.id === sprintId);
      if (sp?.gitStrategy) return sp.gitStrategy;
    }
    return board.config?.gitStrategy ?? 'feature_branch';
  })();

  const resolvedStrategies = resolveStoryPipelineStrategies(
    { planningStrategy, developmentStrategy, ambiguityStrategy },
    board.config
  );

  const isStepSkipped = (stepKey: PipelineStage): boolean => {
    if (stepKey === 'planning') return !resolvedStrategies.runPlanner;
    if (stepKey === 'verifying_plan') return !resolvedStrategies.runPlanVerifier;
    if (stepKey === 'verifying_code') return !resolvedStrategies.runCodeVerifier;
    return false;
  };

  const handleAddCriterion = () => {
    const trimmed = newCriterion.trim();
    if (!trimmed) return;
    const nextNum = criteria.length + 1;
    setCriteria([...criteria, { id: `AC-${nextNum}`, text: trimmed, met: false }]);
    setNewCriterion('');
  };

  const handleToggleCriterion = (id: string) => {
    setCriteria(criteria.map((c) => (c.id === id ? { ...c, met: !c.met } : c)));
  };

  const handleRemoveCriterion = (id: string) => {
    setCriteria(criteria.filter((c) => c.id !== id));
  };

  const buildSavePatch = (): Record<string, unknown> => {
    const parsedPoints = points.trim() === '' ? null : Number.parseInt(points, 10);
    return {
      id: story.id,
      title: title.trim() || story.title,
      description,
      status,
      priority,
      model,
      thinkingLevel,
      planningStrategy,
      developmentStrategy,
      ambiguityStrategy,
      epicId: epicId || null,
      sprintId: sprintId || null,
      points: Number.isNaN(parsedPoints as number) ? null : parsedPoints,
      blockerReason: blockerReason.trim() || null,
      dependsOn,
      acceptanceCriteria: criteria,
      validationCommands: commandsText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
    };
  };

  const handleSave = async () => {
    await onSave(buildSavePatch());
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';
    await onAddArtifactFiles(story.id, files);
  };

  const handlePickGenerateOption = async (option: GeneratableArtifactType) => {
    setGenerateMenuOpen(false);
    await onGenerateArtifact(buildSavePatch(), option);
  };

  const artifacts = story.artifacts ?? [];
  const decisions = story.decisionsMade ?? [];

  const metCount = criteria.filter((c) => c.met).length;
  const pendingTargetStory =
    pendingNav?.type === 'open_story'
      ? board.stories.find((s) => s.id === pendingNav.storyId)
      : undefined;

  return (
    <>
      <div className="sf-backdrop" onClick={requestClose}>
        <div className="sf-drawer" onClick={(e) => e.stopPropagation()}>
          <div className="sf-drawer-head">
            <div className="sf-row">
              <span className="sf-id">{story.id}</span>
              <span className={`sf-pill ${story.status === 'done' ? 'success' : story.status === 'blocked' ? 'danger' : 'info'}`}>
                {story.status.replace('_', ' ')}
              </span>
              {story.releaseTag && (
                <span className={`sf-pill ${story.deploymentStatus === 'succeeded' ? 'success' : 'danger'}`}>
                  🏷 {story.releaseTag}
                </span>
              )}
            </div>
            <div className="sf-row">
              {story.planFilePath && (
                <button className="sf-btn sm" disabled={busy} onClick={() => onOpenFile(story.planFilePath!)}>
                  Open Plan
                </button>
              )}
              {story.filePath && (
                <button className="sf-btn sm" disabled={busy} onClick={() => onOpenFile(story.filePath!)}>
                  Open .md
                </button>
              )}
              {canUpdateContext && (
                <button className="sf-btn sm" disabled={busy} onClick={() => onAttachContext(story)}>
                  Attach to Chat
                </button>
              )}
              <button className="sf-btn ghost sm" onClick={requestClose}>
                ✕
              </button>
            </div>
          </div>

        <div className="sf-drawer-body">
          {/* Pipeline Progress Stepper */}
          <div className="sf-panel" style={{ marginBottom: 10 }}>
            <div className="sf-card-top">
              <span className="sf-label">Delivery Pipeline</span>
              <span className="sf-muted" style={{ fontSize: 11 }}>
                Stage: <strong>{(story.pipelineStage ?? 'idle').replace('_', ' ')}</strong>
              </span>
            </div>
            <div className="sf-stepper">
              {PIPELINE_STEPS.map((st) => {
                const state = getStepState(story.pipelineStage, st.key, isStepSkipped(st.key));
                return (
                  <span
                    key={st.key}
                    className={`sf-step ${state}`}
                    title={state === 'skipped' ? 'Skipped by selected strategy' : undefined}
                  >
                    {state === 'done' ? '✓ ' : ''}
                    {st.label}
                  </span>
                );
              })}
            </div>
          </div>

          {/* AI & Execution Actions */}
          <div className="sf-panel" style={{ marginBottom: 12 }}>
            <div className="sf-label" style={{ marginBottom: 6 }}>
              LLM Guidance, Multi-Agent Pipeline &amp; Verification
            </div>
            <div className="sf-row">
              {canMessage ? (
                <>
                  <button className="sf-btn sm" disabled={busy} onClick={() => onRefineWithAi(story)}>
                    ✨ Refine with AI
                  </button>
                  <button
                    className="sf-btn primary sm"
                    disabled={busy}
                    onClick={() => onExecuteStory(gatedStory, 'current_chat')}
                  >
                    ▶ Run Pipeline in Chat
                  </button>
                  <button
                    className="sf-btn sm"
                    disabled={busy}
                    onClick={() => onExecuteStory(gatedStory, 'background_chat')}
                  >
                    ⚡ Run in Background
                  </button>
                  <button className="sf-btn sm" disabled={busy} onClick={() => onValidateWithAi(story)}>
                    🛡 Verify &amp; Build
                  </button>
                </>
              ) : (
                <span className="sf-muted">
                  Open SprintForge in a conversation side pane to dispatch AI actions directly.
                </span>
              )}
              <button className="sf-btn sm" disabled={busy} onClick={() => onRunChecks(story.id)}>
                ✓ Run Checks
              </button>
              {story.status !== 'queued' && story.status !== 'done' && (
                <button className="sf-btn sm" disabled={busy} onClick={() => onQueue(story.id)}>
                  + Queue
                </button>
              )}
            </div>
          </div>

          {(story.gitBranch || story.worktreePath || story.conversationId || story.releaseTag) && (
            <div className="sf-panel" style={{ marginBottom: 10, padding: 8 }}>
              {story.gitBranch && (
                <div className="sf-muted">
                  Feature Branch: <code>{story.gitBranch}</code>
                </div>
              )}
              {story.worktreePath && (
                <div className="sf-muted">
                  Worktree: <code>{story.worktreePath}</code>
                </div>
              )}
              {story.releaseTag && (
                <div className="sf-muted">
                  Release: <code>{story.releaseTag}</code>
                  {story.releaseCommit ? ` (${story.releaseCommit})` : ''} • Deployment:{' '}
                  <strong>{story.deploymentStatus ?? 'unknown'}</strong>
                </div>
              )}
              {story.conversationId && (
                <div className="sf-muted">
                  Conversation: <code>{story.conversationId}</code> ({story.executionMode ?? 'chat'})
                </div>
              )}
            </div>
          )}

          <div className="sf-field">
            <label className="sf-label">Title</label>
            <input className="sf-input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>

          <div className="sf-grid-2">
            <div className="sf-field">
              <label className="sf-label">Status</label>
              <select className="sf-select" value={status} onChange={(e) => setStatus(e.target.value as StoryStatus)}>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </div>
            <div className="sf-field">
              <label className="sf-label">Priority</label>
              <select className="sf-select" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="sf-grid-2">
            <div className="sf-field">
              <label className="sf-label">Epic</label>
              <select className="sf-select" value={epicId} onChange={(e) => setEpicId(e.target.value)}>
                <option value="">(None)</option>
                {board.epics.map((ep) => (
                  <option key={ep.id} value={ep.id}>
                    {ep.id}: {ep.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="sf-field">
              <label className="sf-label">Sprint</label>
              <select className="sf-select" value={sprintId} onChange={(e) => setSprintId(e.target.value)}>
                <option value="">(Backlog)</option>
                {board.sprints.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.id}: {sp.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="sf-field">
            <label className="sf-label">Model</label>
            <select
              className="sf-select"
              value={model}
              onChange={(e) => setModel(e.target.value as StoryModelSetting)}
            >
              {STORY_MODEL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            {model === 'repo_default' && board.config && (
              <div className="sf-field-hint">Repo default: {formatModelLabel(board.config.model)}</div>
            )}
          </div>

          <div className="sf-field">
            <label className="sf-label">Thinking Level</label>
            <select
              className="sf-select"
              value={thinkingLevel}
              onChange={(e) => setThinkingLevel(e.target.value as StoryThinkingLevel)}
            >
              {STORY_THINKING_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            {thinkingLevel === 'repo_default' && board.config && (
              <div className="sf-field-hint">Repo default: {formatThinkingLabel(board.config.thinkingLevel)}</div>
            )}
          </div>

          <div className="sf-field">
            <label className="sf-label">Planning Strategy</label>
            <select
              className="sf-select"
              value={planningStrategy}
              onChange={(e) => setPlanningStrategy(e.target.value as StoryPlanningStrategy)}
            >
              {STORY_PLANNING_STRATEGY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            {planningStrategy === 'repo_default' && board.config && (
              <div className="sf-field-hint">
                Repo default: {formatPlanningStrategyLabel(board.config.planningStrategy)}
              </div>
            )}
          </div>

          <div className="sf-field">
            <label className="sf-label">Development Strategy</label>
            <select
              className="sf-select"
              value={developmentStrategy}
              onChange={(e) => setDevelopmentStrategy(e.target.value as StoryDevelopmentStrategy)}
            >
              {STORY_DEVELOPMENT_STRATEGY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            {developmentStrategy === 'repo_default' && board.config && (
              <div className="sf-field-hint">
                Repo default: {formatDevelopmentStrategyLabel(board.config.developmentStrategy)}
              </div>
            )}
          </div>

          <div className="sf-field">
            <label className="sf-label">Ambiguity Strategy</label>
            <select
              className="sf-select"
              value={ambiguityStrategy}
              onChange={(e) => setAmbiguityStrategy(e.target.value as StoryAmbiguityStrategy)}
            >
              {STORY_AMBIGUITY_STRATEGY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            {ambiguityStrategy === 'repo_default' && board.config && (
              <div className="sf-field-hint">
                Repo default: {formatAmbiguityStrategyLabel(board.config.ambiguityStrategy)}
              </div>
            )}
          </div>

          <div className="sf-grid-2">
            <div className="sf-field">
              <label className="sf-label">Story Points</label>
              <input
                className="sf-input"
                type="number"
                min={0}
                max={100}
                value={points}
                onChange={(e) => setPoints(e.target.value)}
                placeholder="e.g. 3"
              />
            </div>
            <div className="sf-field">
              <label className="sf-label">Feature Branch Setup</label>
              <div className="sf-row">
                <button
                  className="sf-btn sm"
                  disabled={busy}
                  onClick={() =>
                    onPrepareGit(
                      gatedStory,
                      effectiveGitStrategy === 'git_worktree' ? 'git_worktree' : 'feature_branch'
                    )
                  }
                >
                  Create Branch ({effectiveGitStrategy === 'git_worktree' ? 'worktree' : 'feature_branch'})
                </button>
              </div>
            </div>
          </div>

          <div className="sf-field">
            <label className="sf-label">Description (Markdown)</label>
            <textarea
              className="sf-textarea"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="As a developer, I want ... so that ..."
            />
          </div>

          <div className="sf-field">
            <label className="sf-label">
              Acceptance Criteria ({metCount}/{criteria.length} met)
            </label>
            {criteria.map((c) => (
              <div key={c.id} className="sf-ac-row">
                <input type="checkbox" checked={c.met} onChange={() => handleToggleCriterion(c.id)} />
                <div style={{ flex: 1 }}>
                  <div>
                    <span className="sf-id" style={{ marginRight: 6 }}>
                      {c.id}
                    </span>
                    <span style={{ textDecoration: c.met ? 'line-through' : 'none' }}>{c.text}</span>
                  </div>
                  {c.evidence && (
                    <div className="sf-muted" style={{ marginTop: 2 }}>
                      Evidence: {c.evidence}
                    </div>
                  )}
                </div>
                <button className="sf-btn ghost sm" onClick={() => handleRemoveCriterion(c.id)}>
                  ✕
                </button>
              </div>
            ))}
            <div className="sf-row" style={{ marginTop: 4 }}>
              <input
                className="sf-input"
                style={{ flex: 1 }}
                value={newCriterion}
                onChange={(e) => setNewCriterion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCriterion();
                  }
                }}
                placeholder="Add testable acceptance criterion..."
              />
              <button className="sf-btn sm" onClick={handleAddCriterion}>
                Add
              </button>
            </div>
          </div>

          <DependsOnSection
            currentStoryId={story.id}
            dependsOn={dependsOn}
            allStories={board.stories}
            disabled={busy}
            onAdd={(depId) => setDependsOn((prev) => (prev.includes(depId) ? prev : [...prev, depId]))}
            onRemove={(depId) => setDependsOn((prev) => prev.filter((id) => id !== depId))}
            onOpenStory={requestOpenStory}
          />

          <div className="sf-field">
            <div className="sf-card-top" style={{ marginBottom: 4 }}>
              <label className="sf-label" style={{ margin: 0 }}>
                Depended On By User Stories ({dependedOnBy.length})
              </label>
              <span className="sf-pill">Read-only</span>
            </div>
            {dependedOnBy.length === 0 ? (
              <div
                className="sf-muted"
                style={{
                  fontSize: 11.5,
                  padding: '6px 8px',
                  border: '1px dashed var(--sf-border-2)',
                  borderRadius: 6,
                }}
              >
                No other User Stories depend on this User Story.
              </div>
            ) : (
              dependedOnBy.map((depBy) => (
                <div key={depBy.id} className="sf-dep-row">
                  <div className="sf-dep-row-info">
                    <span className="sf-id">{depBy.id}</span>
                    <button
                      type="button"
                      className="sf-link"
                      title={depBy.title}
                      onClick={() => requestOpenStory(depBy.id)}
                    >
                      {depBy.title}
                    </button>
                  </div>
                  <span
                    className={`sf-pill ${
                      depBy.status === 'done'
                        ? 'success'
                        : depBy.status === 'blocked'
                          ? 'danger'
                          : ''
                    }`}
                  >
                    {depBy.status.replace(/_/g, ' ')}
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="sf-field">
            <div className="sf-card-top" style={{ marginBottom: 4 }}>
              <label className="sf-label" style={{ margin: 0 }}>
                Artifacts ({artifacts.length})
              </label>
              <div className="sf-row">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  style={{ display: 'none' }}
                  onChange={(e) => void handleFilesSelected(e)}
                />
                <button
                  type="button"
                  className="sf-btn sm"
                  disabled={busy}
                  onClick={() => fileInputRef.current?.click()}
                >
                  + Add Artifact
                </button>
                <div className="sf-dropdown" ref={generateMenuRef}>
                  <button
                    type="button"
                    className="sf-btn primary sm"
                    disabled={busy}
                    onClick={() => setGenerateMenuOpen((open) => !open)}
                    title={
                      canMessage
                        ? 'Save User Story and launch a subagent to generate and attach an artifact'
                        : 'Open SprintForge in a conversation side pane to generate artifacts with a subagent'
                    }
                  >
                    ✨ Generate Artifact ▾
                  </button>
                  {generateMenuOpen && (
                    <div className="sf-dropdown-menu" role="menu">
                      {GENERATE_ARTIFACT_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          role="menuitem"
                          className="sf-dropdown-item"
                          disabled={busy}
                          onClick={() => void handlePickGenerateOption(opt.value)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {artifacts.length === 0 ? (
              <div className="sf-muted" style={{ fontSize: 11.5, padding: '6px 8px', border: '1px dashed var(--sf-border-2)', borderRadius: 6 }}>
                No artifacts attached yet. Attach wireframes, specifications, flowcharts, diagrams, sample data, or emails for subagents to review — or generate one with AI.
              </div>
            ) : (
              artifacts.map((art) => {
                const kindLabel = formatArtifactKindLabel(art.kind);
                return (
                  <div key={art.id} className="sf-artifact-row">
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="sf-row" style={{ gap: 6 }}>
                        <button
                          type="button"
                          className="sf-link"
                          title={art.filePath}
                          onClick={() => void onOpenFile(resolveArtifactPath(board.workspacePath, art.filePath))}
                        >
                          📎 {art.name}
                        </button>
                        {kindLabel && <span className="sf-pill">{kindLabel}</span>}
                        {art.generated && <span className="sf-pill info">AI</span>}
                      </div>
                      <div className="sf-muted" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {art.filePath}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="sf-btn danger sm"
                      disabled={busy}
                      onClick={() => void onRemoveArtifact(story.id, art.id)}
                    >
                      Remove
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <div className="sf-field">
            <label className="sf-label">Story Build/Test Commands (one per line; overrides project defaults)</label>
            <textarea
              className="sf-textarea"
              rows={2}
              value={commandsText}
              onChange={(e) => setCommandsText(e.target.value)}
              placeholder="Leave empty to use project build/test commands"
            />
          </div>

          {(status === 'blocked' || blockerReason) && (
            <div className="sf-field">
              <label className="sf-label">Blocker Reason</label>
              <textarea
                className="sf-textarea"
                rows={2}
                value={blockerReason}
                onChange={(e) => setBlockerReason(e.target.value)}
                placeholder="What blocked execution, verification, build, or deployment?"
              />
            </div>
          )}

          {/* Read-only Decisions Made section */}
          <div className="sf-field sf-decisions-section">
            <div className="sf-card-top" style={{ marginBottom: 4 }}>
              <label className="sf-label" style={{ margin: 0 }}>
                Decisions Made ({decisions.length})
              </label>
              <span className="sf-pill">Read-only</span>
            </div>
            {decisions.length === 0 ? (
              <div
                className="sf-muted"
                style={{
                  fontSize: 11.5,
                  padding: '6px 8px',
                  border: '1px dashed var(--sf-border-2)',
                  borderRadius: 6,
                }}
              >
                No ambiguity decisions logged yet.
              </div>
            ) : (
              <div className="sf-decision-list">
                {decisions.map((dec) => (
                  <div key={dec.id} className="sf-decision-card">
                    <div className="sf-decision-head">
                      <span className="sf-id">{dec.id}</span>
                      <span className={`sf-pill ${dec.source === 'joint' ? 'info' : 'warning'}`}>
                        {dec.source === 'joint' ? 'Joint (User)' : 'Unilateral (Agent)'}
                      </span>
                      {dec.stage && <span className="sf-pill">{dec.stage}</span>}
                      {dec.actor && <span className="sf-pill">{dec.actor}</span>}
                      <span className="sf-decision-time">{new Date(dec.decidedAt).toLocaleString()}</span>
                    </div>
                    <div className="sf-decision-question">
                      <strong>Question:</strong> {dec.question}
                    </div>
                    <div className="sf-decision-answer">
                      <strong>Decision:</strong> {dec.decision}
                    </div>
                    {dec.rationale && (
                      <div className="sf-decision-rationale">Rationale: {dec.rationale}</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="sf-drawer-foot">
          <button
            className="sf-btn danger sm"
            disabled={busy}
            onClick={() => onDelete(story.id)}
          >
            Delete Story
          </button>
          <div className="sf-row">
            <button className="sf-btn sm" onClick={requestClose}>
              Cancel
            </button>
            <button className="sf-btn primary sm" disabled={busy} onClick={handleSave}>
              Save Changes
            </button>
          </div>
        </div>
      </div>
    </div>

    {pendingNav && (
      <div className="sf-backdrop center sf-confirm-backdrop" onClick={() => setPendingNav(null)}>
        <div
          className="sf-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sf-save-changes-title"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="sf-modal-head">
            <strong id="sf-save-changes-title">Save Changes</strong>
            <button className="sf-btn ghost sm" onClick={() => setPendingNav(null)}>
              ✕
            </button>
          </div>
          <div className="sf-modal-body">
            <p style={{ margin: 0 }}>
              {pendingNav.type === 'open_story'
                ? `You have unsaved changes on ${story.id}. Save your changes before opening ${
                    pendingTargetStory
                      ? `${pendingTargetStory.id} ("${pendingTargetStory.title}")`
                      : pendingNav.storyId
                  }?`
                : `You have unsaved changes on ${story.id}. Save your changes before closing?`}
            </p>
          </div>
          <div className="sf-modal-foot">
            <button className="sf-btn sm" disabled={busy} onClick={() => setPendingNav(null)}>
              Cancel
            </button>
            <div className="sf-row">
              <button
                className="sf-btn danger sm"
                disabled={busy}
                onClick={() => {
                  const nav = pendingNav;
                  setPendingNav(null);
                  if (nav.type === 'open_story') {
                    onSelectStory(nav.storyId);
                  } else {
                    onClose();
                  }
                }}
              >
                {pendingNav.type === 'open_story' ? 'Discard & Open' : 'Discard Changes'}
              </button>
              <button
                className="sf-btn primary sm"
                disabled={busy}
                onClick={async () => {
                  const nav = pendingNav;
                  const ok = await onSave(buildSavePatch());
                  setPendingNav(null);
                  if (ok && nav) {
                    if (nav.type === 'open_story') {
                      onSelectStory(nav.storyId);
                    } else {
                      onClose();
                    }
                  }
                }}
              >
                {pendingNav.type === 'open_story' ? 'Save & Open' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      </div>
    )}
    </>
  );
};
