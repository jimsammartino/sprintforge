import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp, useHostStyles } from '@modelcontextprotocol/ext-apps/react';
import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';
import {
  formatUnmetDependenciesMessage,
  formatUnmetDependencyItem,
  getUnmetDependencies,
} from '../../src/dependencies';
import { resolveStoryModelConfig, formatModelLabel, formatThinkingLabel } from '../../src/models';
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
  ExecutionRun,
  GitStrategy,
  ProjectConfig,
  Sprint,
  Story,
  StoryStatus,
  UnmetDependency,
} from '../../src/types';
import {
  CreateEpicModal,
  CreateSprintModal,
  CreateStoryModal,
  EditEpicModal,
  GenerateEpicStoriesModal,
  ManageReposModal,
  SettingsModal,
  WorkspaceModal,
} from './components/Modals';
import { StoryDrawer } from './components/StoryDrawer';
import { formatArtifactKindLabel, readFileAsBase64, resolveArtifactPath } from './artifacts';
import {
  buildExecuteStoryPrompt,
  buildGenerateArtifactPrompt,
  buildGenerateEpicStoriesPrompt,
  buildPlanEpicPrompt,
  buildPlanSprintPrompt,
  buildRefineStoryPrompt,
  buildRunQueuePrompt,
  buildValidateStoryPrompt,
  type GeneratableArtifactType,
} from './prompts';

type ViewTab = 'board' | 'epics' | 'queue' | 'runs';

interface PersistentAlert {
  title: string;
  message: string;
  details: string[];
}

const BOARD_COLUMNS: Array<{ status: StoryStatus; label: string }> = [
  { status: 'draft', label: 'Draft' },
  { status: 'ready', label: 'Ready' },
  { status: 'queued', label: 'Queued' },
  { status: 'in_progress', label: 'In Progress' },
  { status: 'validating', label: 'Validating' },
  { status: 'in_review', label: 'In Review' },
  { status: 'done', label: 'Done' },
  { status: 'blocked', label: 'Blocked' },
];

function storyModelBadge(
  story: Story,
  config?: ProjectConfig
): { text: string; title: string } {
  const resolved = resolveStoryModelConfig(story, config);
  const text =
    resolved.storyModel !== 'repo_default'
      ? formatModelLabel(resolved.storyModel)
      : `Repo (${resolved.effectiveModel === 'conversation_default' ? 'Conv.' : resolved.effectiveModel})`;
  const title =
    resolved.storyModel === 'repo_default'
      ? `Model: ${formatModelLabel(resolved.storyModel)} → effective: ${formatModelLabel(resolved.effectiveModel)}`
      : `Model: ${formatModelLabel(resolved.storyModel)}`;
  return { text, title };
}

function storyThinkingBadge(
  story: Story,
  config?: ProjectConfig
): { text: string; title: string } {
  const resolved = resolveStoryModelConfig(story, config);
  const text =
    resolved.storyThinkingLevel !== 'repo_default'
      ? formatThinkingLabel(resolved.storyThinkingLevel)
      : `Repo (${resolved.effectiveThinkingLevel === 'conversation_default' ? 'Conv.' : formatThinkingLabel(resolved.effectiveThinkingLevel)})`;
  const title =
    resolved.storyThinkingLevel === 'repo_default'
      ? `Thinking Level: ${formatThinkingLabel(resolved.storyThinkingLevel)} → effective: ${formatThinkingLabel(resolved.effectiveThinkingLevel)}`
      : `Thinking Level: ${formatThinkingLabel(resolved.storyThinkingLevel)}`;
  return { text, title };
}

function storyPlanningBadge(
  story: Story,
  config?: ProjectConfig
): { text: string; title: string; isCustom: boolean } {
  const resolved = resolveStoryPipelineStrategies(story, config);
  const shortEff = formatPlanningStrategyShortLabel(resolved.effectivePlanningStrategy);
  const text = resolved.storyPlanningStrategy !== 'repo_default' ? shortEff : `Repo (${shortEff})`;
  const title =
    resolved.storyPlanningStrategy === 'repo_default'
      ? `Planning Strategy: ${formatPlanningStrategyLabel(resolved.storyPlanningStrategy)} → effective: ${formatPlanningStrategyLabel(resolved.effectivePlanningStrategy)}`
      : `Planning Strategy: ${formatPlanningStrategyLabel(resolved.storyPlanningStrategy)}`;
  const isCustom =
    resolved.storyPlanningStrategy !== 'repo_default' ||
    resolved.effectivePlanningStrategy !== 'plan_verify_iterative';
  return { text, title, isCustom };
}

function storyDevelopmentBadge(
  story: Story,
  config?: ProjectConfig
): { text: string; title: string; isCustom: boolean } {
  const resolved = resolveStoryPipelineStrategies(story, config);
  const shortEff = formatDevelopmentStrategyShortLabel(resolved.effectiveDevelopmentStrategy);
  const text = resolved.storyDevelopmentStrategy !== 'repo_default' ? shortEff : `Repo (${shortEff})`;
  const title =
    resolved.storyDevelopmentStrategy === 'repo_default'
      ? `Development Strategy: ${formatDevelopmentStrategyLabel(resolved.storyDevelopmentStrategy)} → effective: ${formatDevelopmentStrategyLabel(resolved.effectiveDevelopmentStrategy)}`
      : `Development Strategy: ${formatDevelopmentStrategyLabel(resolved.storyDevelopmentStrategy)}`;
  const isCustom =
    resolved.storyDevelopmentStrategy !== 'repo_default' ||
    resolved.effectiveDevelopmentStrategy !== 'develop_build_verify_iterative';
  return { text, title, isCustom };
}

function storyAmbiguityBadge(
  story: Story,
  config?: ProjectConfig
): { text: string; title: string; isCustom: boolean } {
  const resolved = resolveStoryPipelineStrategies(story, config);
  const shortEff = formatAmbiguityStrategyShortLabel(resolved.effectiveAmbiguityStrategy);
  const text = resolved.storyAmbiguityStrategy !== 'repo_default' ? shortEff : `Repo (${shortEff})`;
  const title =
    resolved.storyAmbiguityStrategy === 'repo_default'
      ? `Ambiguity Strategy: ${formatAmbiguityStrategyLabel(resolved.storyAmbiguityStrategy)} → effective: ${formatAmbiguityStrategyLabel(resolved.effectiveAmbiguityStrategy)}`
      : `Ambiguity Strategy: ${formatAmbiguityStrategyLabel(resolved.storyAmbiguityStrategy)}`;
  const isCustom =
    resolved.storyAmbiguityStrategy !== 'repo_default' ||
    resolved.effectiveAmbiguityStrategy !== 'ask_user';
  return { text, title, isCustom };
}

function toFileUri(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  return normalized.startsWith('/') ? `file://${normalized}` : `file:///${normalized}`;
}

export const AppView: React.FC = () => {
  const [hostContext, setHostContext] = useState<McpUiHostContext | undefined>(undefined);
  const [board, setBoard] = useState<BoardState | null>(null);
  const [view, setView] = useState<ViewTab>('board');
  const [filterSprintId, setFilterSprintId] = useState<string>('');
  const [filterEpicId, setFilterEpicId] = useState<string>('');
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(null);
  const [editingEpicId, setEditingEpicId] = useState<string | null>(null);
  const [generateStoriesEpicId, setGenerateStoriesEpicId] = useState<string | null>(null);
  const [expandedRun, setExpandedRun] = useState<ExecutionRun | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [persistentAlert, setPersistentAlert] = useState<PersistentAlert | null>(null);
  const [modal, setModal] = useState<null | 'workspace' | 'repos' | 'repos_add' | 'settings' | 'epic' | 'sprint' | 'story'>(null);
  const lastWorkspaceRef = useRef<string | undefined>(undefined);
  const epicFileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingArtifactEpicIdRef = useRef<string | null>(null);

  const resetRepoScopedUi = useCallback(() => {
    setFilterSprintId('');
    setFilterEpicId('');
    setSelectedStoryId(null);
    setEditingEpicId(null);
    setGenerateStoriesEpicId(null);
    setExpandedRun(null);
    setPersistentAlert(null);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  const showDependencyBlockedAlert = useCallback(
    (story: Pick<Story, 'id' | 'title'>, unmet: UnmetDependency[]) => {
      setPersistentAlert({
        title: `Cannot Process ${story.id} — Unmet Dependencies`,
        message: formatUnmetDependenciesMessage(story, unmet),
        details: unmet.map(formatUnmetDependencyItem),
      });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const { app, isConnected, error } = useApp({
    appInfo: { name: 'SprintForge', version: '0.1.0' },
    capabilities: {},
    onAppCreated: (createdApp) => {
      createdApp.ontoolresult = (result) => {
        const sc = result.structuredContent as
          | {
              board?: BoardState;
              view?: ViewTab;
              selectedStoryId?: string;
              selectedEpicId?: string;
              selectedSprintId?: string;
            }
          | undefined;
        if (sc?.board) {
          const nextPath = sc.board.workspacePath?.toLowerCase();
          const prevPath = lastWorkspaceRef.current?.toLowerCase();
          if (prevPath && nextPath !== prevPath) {
            setFilterSprintId(sc.selectedSprintId ?? '');
            setFilterEpicId(sc.selectedEpicId ?? '');
            setSelectedStoryId(sc.selectedStoryId ?? null);
            setEditingEpicId(null);
            setGenerateStoriesEpicId(null);
            setExpandedRun(null);
            setPersistentAlert(null);
          } else {
            if (sc.selectedStoryId) setSelectedStoryId(sc.selectedStoryId);
            if (sc.selectedEpicId) setFilterEpicId(sc.selectedEpicId);
            if (sc.selectedSprintId) setFilterSprintId(sc.selectedSprintId);
          }
          lastWorkspaceRef.current = sc.board.workspacePath;
          setBoard(sc.board);
        } else {
          if (sc?.selectedStoryId) setSelectedStoryId(sc.selectedStoryId);
          if (sc?.selectedEpicId) setFilterEpicId(sc.selectedEpicId);
          if (sc?.selectedSprintId) setFilterSprintId(sc.selectedSprintId);
        }
        if (sc?.view) setView(sc.view);
      };
      createdApp.onhostcontextchanged = (ctx) => {
        setHostContext((prev) => ({ ...prev, ...ctx }));
      };
    },
  });

  useHostStyles(app, hostContext ?? app?.getHostContext());

  useEffect(() => {
    if (isConnected && app) {
      setHostContext(app.getHostContext());
    }
  }, [isConnected, app]);

  const hostCaps = useMemo(() => (isConnected && app ? app.getHostCapabilities() : undefined), [isConnected, app]);
  const canMessage = Boolean(hostCaps?.message);
  const canUpdateContext = Boolean(hostCaps?.updateModelContext);

  const callTool = useCallback(
    async <T = Record<string, unknown>>(name: string, args: Record<string, unknown> = {}): Promise<T | null> => {
      if (!app) return null;
      setBusy(true);
      try {
        const res = await app.callServerTool({ name, arguments: args });
        const sc = (res.structuredContent ?? {}) as Record<string, unknown>;
        if (sc.board) {
          const nextBoard = sc.board as BoardState;
          const nextPath = nextBoard.workspacePath?.toLowerCase();
          const prevPath = lastWorkspaceRef.current?.toLowerCase();
          if (prevPath && nextPath !== prevPath) {
            resetRepoScopedUi();
          }
          lastWorkspaceRef.current = nextBoard.workspacePath;
          setBoard(nextBoard);
        }
        if (res.isError) {
          if (Array.isArray(sc.unmetDependencies) && sc.unmetDependencies.length > 0) {
            const unmet = sc.unmetDependencies as UnmetDependency[];
            const blockedStory = sc.story as Pick<Story, 'id' | 'title'> | undefined;
            showDependencyBlockedAlert(
              blockedStory ?? { id: 'Story', title: 'Blocked Story' },
              unmet
            );
          } else {
            const text = res.content?.find((c) => c.type === 'text');
            showToast(`Error: ${text && 'text' in text ? text.text : 'Tool failed'}`);
          }
          return null;
        }
        return sc as T;
      } catch (err) {
        showToast(`Tool error: ${err instanceof Error ? err.message : String(err)}`);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [app, showToast, showDependencyBlockedAlert, resetRepoScopedUi]
  );

  const handleSelectRepo = useCallback(
    async (workspacePath: string) => {
      if (!workspacePath) return;
      resetRepoScopedUi();
      const res = await callTool<{ board?: BoardState }>('get_board_state', { workspacePath });
      if (res?.board) {
        const label = res.board.config?.projectName ?? res.board.workspaces.find((w) => w.path.toLowerCase() === workspacePath.toLowerCase())?.name ?? workspacePath;
        showToast(`Switched to ${label}.`);
      }
    },
    [callTool, resetRepoScopedUi, showToast]
  );

  // Initial fetch if tool result hasn't arrived yet
  useEffect(() => {
    if (isConnected && app && !board) {
      void callTool('get_board_state', {});
    }
  }, [isConnected, app, board, callTool]);

  const effectiveGitStrategy = useCallback(
    (story: Story): GitStrategy => {
      if (story.sprintId && board) {
        const sp = board.sprints.find((s) => s.id === story.sprintId);
        if (sp?.gitStrategy) return sp.gitStrategy;
      }
      return board?.config?.gitStrategy ?? 'feature_branch';
    },
    [board]
  );

  const dispatchMessage = useCallback(
    async (text: string, target: 'current' | 'new'): Promise<string | undefined> => {
      if (!app || !canMessage) {
        showToast('Open SprintForge in a conversation side pane to send AI actions.');
        return undefined;
      }
      setBusy(true);
      try {
        const params: Record<string, unknown> = {
          role: 'user',
          content: [{ type: 'text', text }],
        };
        if (target === 'new') {
          params._meta = { 'com.google.antigravity/message': { target: 'new' } };
        }
        const res = await app.sendMessage(params as Parameters<typeof app.sendMessage>[0]);
        if (res.isError) {
          showToast('Host declined message dispatch.');
          return undefined;
        }
        const meta = res._meta as { 'com.google.antigravity/message'?: { conversationId?: string } } | undefined;
        const convId = meta?.['com.google.antigravity/message']?.conversationId;
        showToast(
          target === 'new'
            ? `Dispatched to background conversation${convId ? ` (${convId.slice(0, 8)})` : ''}.`
            : 'Sent to active AGY conversation.'
        );
        return convId;
      } catch (err) {
        showToast(`Dispatch failed: ${err instanceof Error ? err.message : String(err)}`);
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [app, canMessage, showToast]
  );

  const handleOpenFile = useCallback(
    async (filePath: string) => {
      if (!app) return;
      try {
        const res = await app.request(
          {
            method: 'com.google.antigravity/toggle-aux-pane',
            params: { tabType: 'fileView', uri: toFileUri(filePath) },
          } as unknown as Parameters<typeof app.request>[0],
          z.object({ isError: z.boolean().optional() }).passthrough()
        );
        if (res.isError) {
          showToast(`File path: ${filePath}`);
        }
      } catch {
        showToast(`File path: ${filePath}`);
      }
    },
    [app, showToast]
  );

  const handleAttachStoryContext = useCallback(
    async (story: Story) => {
      if (!app || !canUpdateContext || !board) return;
      const resolved = resolveStoryModelConfig(story, board.config);
      const resolvedStrategies = resolveStoryPipelineStrategies(story, board.config);
      const modelSummary = `${formatModelLabel(resolved.storyModel)}${
        resolved.storyModel === 'repo_default' ? ` (effective: ${formatModelLabel(resolved.effectiveModel)})` : ''
      }`;
      const thinkingSummary = `${formatThinkingLabel(resolved.storyThinkingLevel)}${
        resolved.storyThinkingLevel === 'repo_default'
          ? ` (effective: ${formatThinkingLabel(resolved.effectiveThinkingLevel)})`
          : ''
      }`;
      const planningSummary = `${formatPlanningStrategyLabel(resolvedStrategies.storyPlanningStrategy)}${
        resolvedStrategies.storyPlanningStrategy === 'repo_default'
          ? ` (effective: ${formatPlanningStrategyLabel(resolvedStrategies.effectivePlanningStrategy)})`
          : ''
      }`;
      const developmentSummary = `${formatDevelopmentStrategyLabel(resolvedStrategies.storyDevelopmentStrategy)}${
        resolvedStrategies.storyDevelopmentStrategy === 'repo_default'
          ? ` (effective: ${formatDevelopmentStrategyLabel(resolvedStrategies.effectiveDevelopmentStrategy)})`
          : ''
      }`;
      const ambiguitySummary = `${formatAmbiguityStrategyLabel(resolvedStrategies.storyAmbiguityStrategy)}${
        resolvedStrategies.storyAmbiguityStrategy === 'repo_default'
          ? ` (effective: ${formatAmbiguityStrategyLabel(resolvedStrategies.effectiveAmbiguityStrategy)})`
          : ''
      }`;
      const summary = [
        `SprintForge Story ${story.id}: ${story.title}`,
        `Workspace: ${board.workspacePath}`,
        `Status: ${story.status} | Priority: ${story.priority}`,
        `Model: ${modelSummary} | Thinking Level: ${thinkingSummary}${resolved.subagentModel ? ` | Subagent Model: ${resolved.subagentModel}` : ''}`,
        `Planning Strategy: ${planningSummary} | Development Strategy: ${developmentSummary} | Ambiguity Strategy: ${ambiguitySummary}`,
        story.dependsOn && story.dependsOn.length > 0 ? `Depends On: ${story.dependsOn.join(', ')}` : '',
        story.description ? `Description:\n${story.description}` : '',
        story.artifacts && story.artifacts.length > 0
          ? `Attached Artifacts:\n${story.artifacts.map((a) => `- [${a.id}] ${a.name}: ${a.filePath}`).join('\n')}`
          : '',
        story.decisionsMade && story.decisionsMade.length > 0
          ? `Decisions Made:\n${story.decisionsMade.map((d) => `- [${d.id}] (${d.source}) ${d.question} -> ${d.decision}`).join('\n')}`
          : '',
        story.acceptanceCriteria.length > 0
          ? `Acceptance Criteria:\n${story.acceptanceCriteria.map((c) => `- [${c.met ? 'x' : ' '}] (${c.id}) ${c.text}`).join('\n')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      try {
        await app.updateModelContext({
          content: [
            {
              type: 'text',
              text: summary,
              _meta: {
                'com.google.antigravity/ui': {
                  label: `${story.id}: ${story.title}`,
                  description: `SprintForge story (${story.status})`,
                },
              },
            },
          ],
        });
        showToast(`Attached ${story.id} to your next chat message.`);
      } catch (err) {
        showToast(`Attach failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [app, canUpdateContext, board, showToast]
  );

  const handleExecuteStory = useCallback(
    async (story: Story, mode: 'current_chat' | 'background_chat') => {
      if (!board) return;
      const unmet = getUnmetDependencies(story, board.stories);
      if (unmet.length > 0) {
        showDependencyBlockedAlert(story, unmet);
        return;
      }
      const strategy = effectiveGitStrategy(story);
      const prompt = buildExecuteStoryPrompt(board, story, strategy, mode);
      const convId = await dispatchMessage(prompt, mode === 'background_chat' ? 'new' : 'current');
      await callTool('update_story', {
        workspacePath: board.workspacePath,
        id: story.id,
        status: 'in_progress',
        pipelineStage: 'git_branch',
        executionMode: mode,
        ...(convId ? { conversationId: convId } : {}),
      });
    },
    [board, effectiveGitStrategy, dispatchMessage, callTool, showDependencyBlockedAlert]
  );

  const handleRunQueue = useCallback(async () => {
    if (!board || board.queue.length === 0) return;
    const runnable = board.queue.filter((s) => getUnmetDependencies(s, board.stories).length === 0);
    if (runnable.length === 0) {
      const details = board.queue.map((s) => {
        const unmet = getUnmetDependencies(s, board.stories);
        return `${s.id} ("${s.title}") → waiting on ${unmet.map(formatUnmetDependencyItem).join('; ')}`;
      });
      setPersistentAlert({
        title: 'Cannot Process Queue — Unmet Dependencies',
        message: `Cannot process execution queue: all ${board.queue.length} queued user stor${
          board.queue.length === 1 ? 'y is' : 'ies are'
        } blocked by incomplete Depends On user stories. Complete prerequisite user stories first.`,
        details,
      });
      return;
    }
    await dispatchMessage(buildRunQueuePrompt(board), 'current');
  }, [board, dispatchMessage]);

  const handleMoveQueue = useCallback(
    async (storyId: string, delta: -1 | 1) => {
      if (!board) return;
      const ids = board.queue.map((s) => s.id);
      const idx = ids.indexOf(storyId);
      const nextIdx = idx + delta;
      if (idx < 0 || nextIdx < 0 || nextIdx >= ids.length) return;
      [ids[idx], ids[nextIdx]] = [ids[nextIdx], ids[idx]];
      await callTool('reorder_queue', { workspacePath: board.workspacePath, orderedStoryIds: ids });
    },
    [board, callTool]
  );

  const handleAddEpicArtifactFiles = useCallback(
    async (epicId: string, files: File[]) => {
      if (!board) return;
      let added = 0;
      for (const file of files) {
        try {
          const contentBase64 = await readFileAsBase64(file);
          const res = await callTool('add_epic_artifact', {
            workspacePath: board.workspacePath,
            epicId,
            name: file.name,
            fileName: file.name,
            contentBase64,
          });
          if (res) added += 1;
        } catch (err) {
          showToast(`Attach failed (${file.name}): ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      if (added > 0) {
        showToast(`Attached ${added} artifact${added === 1 ? '' : 's'} to ${epicId}.`);
      }
    },
    [board, callTool, showToast]
  );

  const handleRemoveEpicArtifact = useCallback(
    async (epicId: string, artifactId: string) => {
      if (!board) return;
      const res = await callTool('remove_epic_artifact', {
        workspacePath: board.workspacePath,
        epicId,
        artifactId,
      });
      if (res) {
        showToast(`Removed artifact ${artifactId} from ${epicId}.`);
      }
    },
    [board, callTool, showToast]
  );

  const filteredStories = useMemo(() => {
    if (!board) return [];
    return board.stories.filter((s) => {
      if (filterSprintId && s.sprintId !== filterSprintId) return false;
      if (filterEpicId && s.epicId !== filterEpicId) return false;
      return true;
    });
  }, [board, filterSprintId, filterEpicId]);

  const selectedStory = useMemo(
    () => (board && selectedStoryId ? board.stories.find((s) => s.id === selectedStoryId) ?? null : null),
    [board, selectedStoryId]
  );

  const editingEpic = useMemo(
    () => (board && editingEpicId ? board.epics.find((e) => e.id === editingEpicId) ?? null : null),
    [board, editingEpicId]
  );

  const generateStoriesEpic = useMemo(
    () => (board && generateStoriesEpicId ? board.epics.find((e) => e.id === generateStoriesEpicId) ?? null : null),
    [board, generateStoriesEpicId]
  );

  if (error) {
    return (
      <div className="sf-main">
        <div className="sf-banner danger">Failed to connect MCP App: {error.message}</div>
      </div>
    );
  }

  if (!isConnected || !board) {
    return (
      <div className="sf-main">
        <div className="sf-empty">Connecting to SprintForge MCP server...</div>
      </div>
    );
  }

  return (
    <div className="sf-shell">
      {/* Header */}
      <header className="sf-header">
        <div className="sf-brand">
          <div className="sf-logo">SF</div>
          <div className="sf-title-group">
            <span className="sf-title">SprintForge</span>
            <div className="sf-repo-controls">
              <select
                className="sf-select compact sf-repo-select"
                aria-label="Select repository"
                title={board.workspacePath ?? 'Select repository'}
                disabled={busy || (board.workspaces.length === 0 && !board.workspacePath)}
                value={board.workspacePath ?? ''}
                onChange={(e) => {
                  if (e.target.value) {
                    void handleSelectRepo(e.target.value);
                  }
                }}
              >
                {!board.workspacePath && (
                  <option value="">{board.workspaces.length === 0 ? 'No repos added' : 'Select repository...'}</option>
                )}
                {board.workspaces.map((w) => (
                  <option key={w.path} value={w.path}>
                    {w.name}
                  </option>
                ))}
                {board.workspacePath &&
                  !board.workspaces.some((w) => w.path.toLowerCase() === board.workspacePath!.toLowerCase()) && (
                    <option value={board.workspacePath}>{board.config?.projectName ?? board.workspacePath}</option>
                  )}
              </select>
              <button
                className="sf-btn sm"
                disabled={busy}
                onClick={() => setModal('repos')}
                title="Add, edit, or remove repositories"
              >
                Manage Repos
              </button>
            </div>
            {board.git?.isGitRepo && (
              <span className="sf-pill">
                ⎇ {board.git.branch ?? 'HEAD'}
                {board.git.dirtyCount > 0 ? ` • ${board.git.dirtyCount} dirty` : ''}
              </span>
            )}
            {board.config && (
              <span className="sf-pill info" title="Default Git strategy for story execution">
                {board.config.gitStrategy}
              </span>
            )}
          </div>
        </div>

        <div className="sf-header-actions">
          {board.initialized && (
            <>
              <button className="sf-btn sm" disabled={busy} onClick={() => setModal('settings')}>
                ⚙ Settings
              </button>
              <button className="sf-btn primary sm" disabled={busy} onClick={() => setModal('story')}>
                + Story
              </button>
            </>
          )}
          <button
            className="sf-btn sm"
            disabled={busy}
            onClick={() => void callTool('get_board_state', { workspacePath: board.workspacePath })}
            title="Refresh from .backlog/ on disk"
          >
            ↻
          </button>
        </div>
      </header>

      {/* Uninitialized / No workspace onboarding */}
      {!board.initialized ? (
        <main className="sf-main">
          <div className="sf-empty" style={{ maxWidth: 520, margin: '24px auto' }}>
            <h3 style={{ marginTop: 0 }}>Initialize Git-Native Backlog (.backlog/)</h3>
            <p className="sf-muted">
              {board.workspacePath
                ? `Selected workspace "${board.workspacePath}" does not have a .backlog/ directory yet.`
                : 'Point SprintForge at any local repository to store epics, sprints, user stories, and validation logs in Git-tracked Markdown files.'}
            </p>
            <div className="sf-row" style={{ justifyContent: 'center', marginTop: 14 }}>
              <button
                className="sf-btn primary"
                onClick={() => setModal(board.workspacePath ? 'workspace' : 'repos_add')}
              >
                {board.workspacePath ? 'Initialize This Repo' : '+ Add Repository'}
              </button>
              <button className="sf-btn" onClick={() => setModal('repos')}>
                Manage Repos
              </button>
            </div>
          </div>
        </main>
      ) : (
        <>
          {/* Nav Tabs */}
          <nav className="sf-nav">
            <div className="sf-tabs">
              <button className={`sf-tab ${view === 'board' ? 'active' : ''}`} onClick={() => setView('board')}>
                Board <span className="sf-count">{board.stories.length}</span>
              </button>
              <button className={`sf-tab ${view === 'epics' ? 'active' : ''}`} onClick={() => setView('epics')}>
                Epics &amp; Sprints <span className="sf-count">{board.epics.length + board.sprints.length}</span>
              </button>
              <button className={`sf-tab ${view === 'queue' ? 'active' : ''}`} onClick={() => setView('queue')}>
                Queue <span className="sf-count">{board.queue.length}</span>
              </button>
              <button className={`sf-tab ${view === 'runs' ? 'active' : ''}`} onClick={() => setView('runs')}>
                Validation &amp; Runs <span className="sf-count">{board.recentRuns.length}</span>
              </button>
            </div>

            {!canMessage && (
              <span className="sf-muted">Sidebar mode • Open in conversation side pane for 1-click AI dispatch</span>
            )}
          </nav>

          <main className="sf-main">
            {/* VIEW 1: KANBAN BOARD */}
            {view === 'board' && (
              <>
                <div className="sf-filters">
                  <div className="sf-row">
                    <select
                      className="sf-select compact"
                      value={filterSprintId}
                      onChange={(e) => setFilterSprintId(e.target.value)}
                    >
                      <option value="">All Sprints</option>
                      {board.sprints.map((sp) => (
                        <option key={sp.id} value={sp.id}>
                          {sp.id}: {sp.name}
                        </option>
                      ))}
                    </select>
                    <select
                      className="sf-select compact"
                      value={filterEpicId}
                      onChange={(e) => setFilterEpicId(e.target.value)}
                    >
                      <option value="">All Epics</option>
                      {board.epics.map((ep) => (
                        <option key={ep.id} value={ep.id}>
                          {ep.id}: {ep.title}
                        </option>
                      ))}
                    </select>
                    {(filterSprintId || filterEpicId) && (
                      <button
                        className="sf-btn ghost sm"
                        onClick={() => {
                          setFilterSprintId('');
                          setFilterEpicId('');
                        }}
                      >
                        Clear filters
                      </button>
                    )}
                  </div>
                  <div className="sf-row">
                    <button className="sf-btn sm" onClick={() => setModal('epic')}>
                      + Epic
                    </button>
                    <button className="sf-btn sm" onClick={() => setModal('sprint')}>
                      + Sprint
                    </button>
                  </div>
                </div>

                <div className="sf-board">
                  {BOARD_COLUMNS.map((col) => {
                    const colStories = filteredStories
                      .filter((s) => s.status === col.status)
                      .sort((a, b) => (a.queueOrder ?? 9999) - (b.queueOrder ?? 9999));
                    return (
                      <div key={col.status} className="sf-col">
                        <div className="sf-col-head">
                          <span>{col.label}</span>
                          <span className="sf-count">{colStories.length}</span>
                        </div>
                        {colStories.length === 0 ? (
                          <div className="sf-muted" style={{ fontSize: 11, padding: '6px 2px' }}>
                            No stories
                          </div>
                        ) : (
                          colStories.map((story) => {
                            const met = story.acceptanceCriteria.filter((c) => c.met).length;
                            const total = story.acceptanceCriteria.length;
                            const depCount = story.dependsOn?.length ?? 0;
                            const unmetDeps = depCount > 0 ? getUnmetDependencies(story, board.stories) : [];
                            const mBadge = storyModelBadge(story, board.config);
                            const tBadge = storyThinkingBadge(story, board.config);
                            const pBadge = storyPlanningBadge(story, board.config);
                            const dBadge = storyDevelopmentBadge(story, board.config);
                            const aBadge = storyAmbiguityBadge(story, board.config);
                            return (
                              <div
                                key={story.id}
                                className="sf-card"
                                onClick={() => setSelectedStoryId(story.id)}
                              >
                                <div className="sf-card-top">
                                  <span className="sf-id">
                                    {story.queueOrder ? `#${story.queueOrder} ` : ''}
                                    {story.id}
                                  </span>
                                  <span
                                    className={`sf-pill ${
                                      story.priority === 'critical'
                                        ? 'danger'
                                        : story.priority === 'high'
                                          ? 'warning'
                                          : ''
                                    }`}
                                  >
                                    {story.priority}
                                  </span>
                                </div>
                                <div className="sf-card-title">{story.title}</div>
                                <div className="sf-card-meta">
                                  {story.epicId && <span className="sf-pill">{story.epicId}</span>}
                                  {story.sprintId && <span className="sf-pill info">{story.sprintId}</span>}
                                  <span className="sf-pill" title={mBadge.title}>
                                    🤖 {mBadge.text}
                                  </span>
                                  <span className="sf-pill" title={tBadge.title}>
                                    🧠 {tBadge.text}
                                  </span>
                                  {pBadge.isCustom && (
                                    <span className="sf-pill" title={pBadge.title}>
                                      📋 {pBadge.text}
                                    </span>
                                  )}
                                  {dBadge.isCustom && (
                                    <span className="sf-pill" title={dBadge.title}>
                                      🛠 {dBadge.text}
                                    </span>
                                  )}
                                  {aBadge.isCustom && (
                                    <span className="sf-pill" title={aBadge.title}>
                                      ❓ {aBadge.text}
                                    </span>
                                  )}
                                  {story.pipelineStage && story.pipelineStage !== 'idle' && (
                                    <span
                                      className={`sf-pill ${
                                        story.pipelineStage === 'released'
                                          ? 'success'
                                          : story.pipelineStage === 'failed'
                                            ? 'danger'
                                            : 'info'
                                      }`}
                                    >
                                      {story.pipelineStage.replace('_', ' ')}
                                    </span>
                                  )}
                                  {story.releaseTag && (
                                    <span className="sf-pill success">🏷 {story.releaseTag}</span>
                                  )}
                                  {total > 0 && (
                                    <span className={`sf-pill ${met === total ? 'success' : ''}`}>
                                      AC {met}/{total}
                                    </span>
                                  )}
                                  {depCount > 0 && (
                                    <span
                                      className={`sf-pill ${unmetDeps.length > 0 ? 'warning' : 'success'}`}
                                      title={
                                        unmetDeps.length > 0
                                          ? `Unmet dependencies: ${unmetDeps.map(formatUnmetDependencyItem).join('; ')}`
                                          : `All ${depCount} Depends On user stories completed`
                                      }
                                    >
                                      ⛓ Deps {depCount - unmetDeps.length}/{depCount}
                                    </span>
                                  )}
                                  {(story.artifacts?.length ?? 0) > 0 && (
                                    <span className="sf-pill">📎 {story.artifacts.length}</span>
                                  )}
                                  {(story.decisionsMade?.length ?? 0) > 0 && (
                                    <span
                                      className="sf-pill"
                                      title={`${story.decisionsMade.length} ambiguity decision(s) logged`}
                                    >
                                      ⚖ {story.decisionsMade.length}
                                    </span>
                                  )}
                                </div>
                                <div className="sf-card-actions" onClick={(e) => e.stopPropagation()}>
                                  {(story.status === 'draft' || story.status === 'ready') && (
                                    <button
                                      className="sf-btn sm"
                                      disabled={busy}
                                      onClick={() =>
                                        void callTool('queue_story', {
                                          workspacePath: board.workspacePath,
                                          storyId: story.id,
                                        })
                                      }
                                    >
                                      Queue
                                    </button>
                                  )}
                                  {story.status === 'queued' && canMessage && (
                                    <button
                                      className="sf-btn primary sm"
                                      disabled={busy}
                                      onClick={() => void handleExecuteStory(story, 'current_chat')}
                                    >
                                      ▶ Run
                                    </button>
                                  )}
                                  {story.status === 'in_review' && (
                                    <button
                                      className="sf-btn success sm"
                                      disabled={busy}
                                      onClick={() =>
                                        void callTool('update_story', {
                                          workspacePath: board.workspacePath,
                                          id: story.id,
                                          status: 'done',
                                        })
                                      }
                                    >
                                      ✓ Done
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {/* VIEW 2: EPICS & SPRINTS */}
            {view === 'epics' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                <input
                  ref={epicFileInputRef}
                  type="file"
                  multiple
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const files = e.target.files ? Array.from(e.target.files) : [];
                    const targetEpicId = pendingArtifactEpicIdRef.current;
                    pendingArtifactEpicIdRef.current = null;
                    e.target.value = '';
                    if (!targetEpicId || files.length === 0) return;
                    void handleAddEpicArtifactFiles(targetEpicId, files);
                  }}
                />
                <section>
                  <div className="sf-section-head">
                    <h3>Epics ({board.epics.length})</h3>
                    <button className="sf-btn primary sm" onClick={() => setModal('epic')}>
                      + New Epic
                    </button>
                  </div>
                  {board.epics.length === 0 ? (
                    <div className="sf-empty">No epics yet. Create an Epic and click "Generate Stories" or "Plan Stories with AI" to generate stories.</div>
                  ) : (
                    <div className="sf-list">
                      {board.epics.map((epic: Epic) => {
                        const childStories = board.stories.filter((s) => s.epicId === epic.id);
                        const doneCount = childStories.filter((s) => s.status === 'done').length;
                        const pct = childStories.length > 0 ? Math.round((doneCount / childStories.length) * 100) : 0;
                        const epicArtifacts = epic.artifacts ?? [];
                        return (
                          <div key={epic.id} className="sf-panel">
                            <div className="sf-card-top">
                              <div className="sf-row">
                                <span className="sf-id">{epic.id}</span>
                                <strong>{epic.title}</strong>
                                <span className="sf-pill">{epic.status}</span>
                                <span className="sf-pill">{epic.priority}</span>
                              </div>
                              <div className="sf-row">
                                {canMessage && (
                                  <>
                                    <button
                                      className="sf-btn primary sm"
                                      disabled={busy}
                                      onClick={() => setGenerateStoriesEpicId(epic.id)}
                                    >
                                      ⚡ Generate Stories
                                    </button>
                                    <button
                                      className="sf-btn sm"
                                      disabled={busy}
                                      onClick={() => void dispatchMessage(buildPlanEpicPrompt(board, epic), 'current')}
                                    >
                                      ✨ Plan Stories with AI
                                    </button>
                                  </>
                                )}
                                <button
                                  className="sf-btn sm"
                                  disabled={busy}
                                  onClick={() => setEditingEpicId(epic.id)}
                                >
                                  Edit
                                </button>
                                <button
                                  className="sf-btn sm"
                                  onClick={() => {
                                    setFilterEpicId(epic.id);
                                    setView('board');
                                  }}
                                >
                                  View Stories ({childStories.length})
                                </button>
                                {epic.filePath && (
                                  <button className="sf-btn sm" onClick={() => void handleOpenFile(epic.filePath!)}>
                                    .md
                                  </button>
                                )}
                                <button
                                  className="sf-btn danger sm"
                                  disabled={busy}
                                  onClick={async () => {
                                    const res = await callTool('delete_epic', {
                                      workspacePath: board.workspacePath,
                                      id: epic.id,
                                    });
                                    if (res) {
                                      if (editingEpicId === epic.id) setEditingEpicId(null);
                                      if (generateStoriesEpicId === epic.id) setGenerateStoriesEpicId(null);
                                    }
                                  }}
                                >
                                  ✕
                                </button>
                              </div>
                            </div>
                            {epic.description && (
                              <p className="sf-muted" style={{ margin: '6px 0 4px' }}>
                                {epic.description}
                              </p>
                            )}
                            {epic.goals.length > 0 && (
                              <ul className="sf-epic-goals">
                                {epic.goals.map((goal, idx) => (
                                  <li key={idx}>{goal}</li>
                                ))}
                              </ul>
                            )}
                            <div className="sf-muted" style={{ fontSize: 11 }}>
                              Progress: {doneCount}/{childStories.length} stories done ({pct}%)
                            </div>
                            <div className="sf-progress">
                              <div className="sf-progress-fill" style={{ width: `${pct}%` }} />
                            </div>
                            <div className="sf-epic-artifacts">
                              <div className="sf-epic-artifacts-head">
                                <span className="sf-label">Artifacts ({epicArtifacts.length})</span>
                                <button
                                  type="button"
                                  className="sf-btn sm"
                                  disabled={busy}
                                  onClick={() => {
                                    pendingArtifactEpicIdRef.current = epic.id;
                                    epicFileInputRef.current?.click();
                                  }}
                                >
                                  + Attach File
                                </button>
                              </div>
                              {epicArtifacts.length === 0 ? (
                                <div className="sf-muted" style={{ fontSize: 11.5 }}>
                                  No reference artifacts attached yet. Attach specs, wireframes, diagrams, or notes.
                                </div>
                              ) : (
                                epicArtifacts.map((art) => {
                                  const kindLabel = formatArtifactKindLabel(art.kind);
                                  return (
                                    <div key={art.id} className="sf-artifact-row">
                                      <div style={{ flex: 1, minWidth: 0 }}>
                                        <div className="sf-row" style={{ gap: 6 }}>
                                          <button
                                            type="button"
                                            className="sf-link"
                                            title={art.filePath}
                                            onClick={() =>
                                              void handleOpenFile(resolveArtifactPath(board.workspacePath, art.filePath))
                                            }
                                          >
                                            📎 {art.name}
                                          </button>
                                          {kindLabel && <span className="sf-pill">{kindLabel}</span>}
                                          {art.generated && <span className="sf-pill info">AI</span>}
                                        </div>
                                        <div
                                          className="sf-muted"
                                          style={{
                                            fontSize: 11,
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            whiteSpace: 'nowrap',
                                          }}
                                        >
                                          {art.filePath}
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        className="sf-btn danger sm"
                                        disabled={busy}
                                        onClick={() => void handleRemoveEpicArtifact(epic.id, art.id)}
                                      >
                                        Remove
                                      </button>
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section>
                  <div className="sf-section-head">
                    <h3>Sprints ({board.sprints.length})</h3>
                    <button className="sf-btn primary sm" onClick={() => setModal('sprint')}>
                      + New Sprint
                    </button>
                  </div>
                  {board.sprints.length === 0 ? (
                    <div className="sf-empty">No sprints yet. Create a Sprint to group, configure Git strategy, and queue stories.</div>
                  ) : (
                    <div className="sf-list">
                      {board.sprints.map((sprint: Sprint) => {
                        const sprintStories = board.stories.filter((s) => s.sprintId === sprint.id);
                        const doneCount = sprintStories.filter((s) => s.status === 'done').length;
                        const pct = sprintStories.length > 0 ? Math.round((doneCount / sprintStories.length) * 100) : 0;
                        return (
                          <div key={sprint.id} className="sf-panel">
                            <div className="sf-card-top">
                              <div className="sf-row">
                                <span className="sf-id">{sprint.id}</span>
                                <strong>{sprint.name}</strong>
                                <span className={`sf-pill ${sprint.status === 'active' ? 'success' : ''}`}>
                                  {sprint.status}
                                </span>
                                <span className="sf-pill info">
                                  Git: {sprint.gitStrategy ?? `${board.config?.gitStrategy} (inherited)`}
                                </span>
                              </div>
                              <div className="sf-row">
                                {canMessage && (
                                  <button
                                    className="sf-btn primary sm"
                                    disabled={busy}
                                    onClick={() => void dispatchMessage(buildPlanSprintPrompt(board, sprint), 'current')}
                                  >
                                    ✨ Plan Sprint with AI
                                  </button>
                                )}
                                <button
                                  className="sf-btn sm"
                                  onClick={() => {
                                    setFilterSprintId(sprint.id);
                                    setView('board');
                                  }}
                                >
                                  Filter Board ({sprintStories.length})
                                </button>
                                <button
                                  className="sf-btn danger sm"
                                  disabled={busy}
                                  onClick={() =>
                                    void callTool('delete_sprint', { workspacePath: board.workspacePath, id: sprint.id })
                                  }
                                >
                                  ✕
                                </button>
                              </div>
                            </div>
                            {sprint.goal && (
                              <p className="sf-muted" style={{ margin: '6px 0 4px' }}>
                                Goal: {sprint.goal}
                              </p>
                            )}
                            <div className="sf-muted" style={{ fontSize: 11 }}>
                              Progress: {doneCount}/{sprintStories.length} done ({pct}%)
                              {sprint.startDate || sprint.endDate
                                ? ` • ${sprint.startDate ?? '?'} → ${sprint.endDate ?? '?'}`
                                : ''}
                            </div>
                            <div className="sf-progress">
                              <div className="sf-progress-fill" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* VIEW 3: EXECUTION QUEUE */}
            {view === 'queue' && (
              <div>
                <div className="sf-section-head">
                  <h3>Execution Queue ({board.queue.length})</h3>
                  <div className="sf-row">
                    {canMessage && board.queue.length > 0 && (
                      <>
                        <button
                          className="sf-btn primary sm"
                          disabled={busy}
                          onClick={() => void handleExecuteStory(board.queue[0], 'current_chat')}
                        >
                          ▶ Run Next in Chat
                        </button>
                        <button
                          className="sf-btn sm"
                          disabled={busy}
                          onClick={() => void handleExecuteStory(board.queue[0], 'background_chat')}
                        >
                          ⚡ Dispatch Next to Background
                        </button>
                        <button
                          className="sf-btn sm"
                          disabled={busy}
                          onClick={() => void handleRunQueue()}
                        >
                          ▶▶ Run Full Queue Sequentially
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {board.queue.length === 0 ? (
                  <div className="sf-empty">
                    No stories queued yet. Click <strong>Queue</strong> on any Draft/Ready story card to schedule it for AGY execution.
                  </div>
                ) : (
                  <div className="sf-list">
                    {board.queue.map((story, idx) => {
                      const mBadge = storyModelBadge(story, board.config);
                      const tBadge = storyThinkingBadge(story, board.config);
                      const pBadge = storyPlanningBadge(story, board.config);
                      const dBadge = storyDevelopmentBadge(story, board.config);
                      const aBadge = storyAmbiguityBadge(story, board.config);
                      const depCount = story.dependsOn?.length ?? 0;
                      const unmetDeps = depCount > 0 ? getUnmetDependencies(story, board.stories) : [];
                      return (
                      <div key={story.id} className="sf-queue-item">
                        <div className="sf-row" style={{ flex: 1, minWidth: 220 }}>
                          <span className="sf-queue-num">{idx + 1}</span>
                          <div style={{ cursor: 'pointer' }} onClick={() => setSelectedStoryId(story.id)}>
                            <div>
                              <span className="sf-id" style={{ marginRight: 6 }}>
                                {story.id}
                              </span>
                              <strong>{story.title}</strong>
                            </div>
                            <div className="sf-card-meta" style={{ marginTop: 3 }}>
                              <span className="sf-pill">{story.priority}</span>
                              <span className="sf-pill" title={mBadge.title}>
                                🤖 {mBadge.text}
                              </span>
                              <span className="sf-pill" title={tBadge.title}>
                                🧠 {tBadge.text}
                              </span>
                              <span className="sf-pill" title={pBadge.title}>
                                📋 {pBadge.text}
                              </span>
                              <span className="sf-pill" title={dBadge.title}>
                                🛠 {dBadge.text}
                              </span>
                              <span className="sf-pill" title={aBadge.title}>
                                ❓ {aBadge.text}
                              </span>
                              <span className="sf-pill info">Git: {effectiveGitStrategy(story)}</span>
                              {story.sprintId && <span className="sf-pill">{story.sprintId}</span>}
                              {depCount > 0 && (
                                <span
                                  className={`sf-pill ${unmetDeps.length > 0 ? 'warning' : 'success'}`}
                                  title={
                                    unmetDeps.length > 0
                                      ? `Unmet dependencies: ${unmetDeps.map(formatUnmetDependencyItem).join('; ')}`
                                      : `All ${depCount} Depends On user stories completed`
                                  }
                                >
                                  ⛓ Deps {depCount - unmetDeps.length}/{depCount}
                                </span>
                              )}
                              <span className="sf-pill">AC: {story.acceptanceCriteria.length}</span>
                            </div>
                          </div>
                        </div>

                        <div className="sf-row">
                          <button
                            className="sf-btn sm"
                            disabled={busy || idx === 0}
                            onClick={() => void handleMoveQueue(story.id, -1)}
                          >
                            ↑
                          </button>
                          <button
                            className="sf-btn sm"
                            disabled={busy || idx === board.queue.length - 1}
                            onClick={() => void handleMoveQueue(story.id, 1)}
                          >
                            ↓
                          </button>
                          {canMessage && (
                            <>
                              <button
                                className="sf-btn primary sm"
                                disabled={busy}
                                onClick={() => void handleExecuteStory(story, 'current_chat')}
                              >
                                ▶ Chat
                              </button>
                              <button
                                className="sf-btn sm"
                                disabled={busy}
                                onClick={() => void handleExecuteStory(story, 'background_chat')}
                              >
                                ⚡ Bg
                              </button>
                            </>
                          )}
                          <button
                            className="sf-btn ghost sm"
                            disabled={busy}
                            onClick={() =>
                              void callTool('update_story', {
                                workspacePath: board.workspacePath,
                                id: story.id,
                                status: 'ready',
                              })
                            }
                          >
                            Unqueue
                          </button>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* VIEW 4: VALIDATION & RUNS */}
            {view === 'runs' && (
              <div>
                <div className="sf-section-head">
                  <h3>Execution &amp; Validation Runs ({board.recentRuns.length})</h3>
                </div>
                {board.recentRuns.length === 0 ? (
                  <div className="sf-empty">
                    No runs recorded yet. Execute or validate a story to inspect command checks, diffs, and acceptance verdicts here.
                  </div>
                ) : (
                  <div className="sf-list">
                    {board.recentRuns.map((run) => (
                      <div key={run.id} className="sf-panel">
                        <div className="sf-card-top">
                          <div className="sf-row">
                            <span className="sf-id">{run.id}</span>
                            <button
                              className="sf-btn ghost sm"
                              onClick={() => setSelectedStoryId(run.storyId)}
                            >
                              {run.storyId}
                            </button>
                            <span className="sf-pill">{run.kind}</span>
                            <span
                              className={`sf-pill ${
                                run.status === 'passed'
                                  ? 'success'
                                  : run.status === 'failed'
                                    ? 'danger'
                                    : 'warning'
                              }`}
                            >
                              {run.status}
                            </span>
                            <span className="sf-muted">by {run.actor}</span>
                          </div>
                          <div className="sf-row">
                            {run.iteration && <span className="sf-pill">iter #{run.iteration}</span>}
                            {run.issueCount > 0 && (
                              <span className="sf-pill danger">{run.issueCount} issue(s)</span>
                            )}
                            {run.totalChecks > 0 && (
                              <span className="sf-pill">
                                Checks {run.passedChecks}/{run.totalChecks}
                              </span>
                            )}
                            {run.totalCriteria > 0 && (
                              <span className="sf-pill">
                                Criteria {run.metCriteria}/{run.totalCriteria}
                              </span>
                            )}
                            <button
                              className="sf-btn sm"
                              disabled={busy}
                              onClick={async () => {
                                if (expandedRun?.id === run.id) {
                                  setExpandedRun(null);
                                  return;
                                }
                                const detail = await callTool<{ run?: ExecutionRun }>('app_get_run_details', {
                                  workspacePath: board.workspacePath,
                                  runId: run.id,
                                });
                                if (detail?.run) setExpandedRun(detail.run);
                              }}
                            >
                              {expandedRun?.id === run.id ? 'Hide Logs' : 'Inspect Logs'}
                            </button>
                          </div>
                        </div>
                        <div style={{ marginTop: 6 }}>{run.summary}</div>
                        <div className="sf-muted" style={{ fontSize: 11, marginTop: 3 }}>
                          {new Date(run.startedAt).toLocaleString()}
                        </div>

                        {expandedRun?.id === run.id && (
                          <div style={{ marginTop: 10 }}>
                            {expandedRun.issues && expandedRun.issues.length > 0 && (
                              <div style={{ marginBottom: 8 }}>
                                <div className="sf-label">Documented Issues</div>
                                <ul className="sf-issues">
                                  {expandedRun.issues.map((issue, idx) => (
                                    <li key={idx}>{issue}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {expandedRun.criterionVerdicts.length > 0 && (
                              <div style={{ marginBottom: 8 }}>
                                <div className="sf-label">Acceptance Criteria Verdicts</div>
                                {expandedRun.criterionVerdicts.map((v) => (
                                  <div key={v.criterionId} className="sf-ac-row" style={{ marginTop: 4 }}>
                                    <span className={`sf-pill ${v.met ? 'success' : 'danger'}`}>
                                      {v.met ? 'PASS' : 'FAIL'}
                                    </span>
                                    <div>
                                      <strong>{v.criterionId}</strong>: {v.evidence}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                            {expandedRun.checks.map((chk, idx) => (
                              <div key={idx} style={{ marginBottom: 8 }}>
                                <div className="sf-row">
                                  <span className={`sf-pill ${chk.passed ? 'success' : 'danger'}`}>
                                    {chk.passed ? 'PASS' : `EXIT ${chk.exitCode}`}
                                  </span>
                                  <code>{chk.command}</code>
                                  <span className="sf-muted">({chk.durationMs}ms)</span>
                                </div>
                                <pre className="sf-code">{chk.output}</pre>
                              </div>
                            ))}
                            {expandedRun.diffSummary && (
                              <div>
                                <div className="sf-label">Git Diff Summary</div>
                                <pre className="sf-code">{expandedRun.diffSummary}</pre>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </main>
        </>
      )}

      {/* Story Detail Drawer */}
      {selectedStory && (
        <StoryDrawer
          key={`${board.workspacePath ?? ''}:${selectedStory.id}`}
          board={board}
          story={selectedStory}
          canMessage={canMessage}
          canUpdateContext={canUpdateContext}
          busy={busy}
          onClose={() => setSelectedStoryId(null)}
          onSelectStory={(storyId) => setSelectedStoryId(storyId)}
          onSave={async (patch) => {
            const res = await callTool('update_story', { workspacePath: board.workspacePath, ...patch });
            if (res) {
              showToast(`Saved ${selectedStory.id}.`);
              return true;
            }
            return false;
          }}
          onDelete={async (id) => {
            await callTool('delete_story', { workspacePath: board.workspacePath, id });
            setSelectedStoryId(null);
            showToast(`Deleted ${id}.`);
          }}
          onQueue={async (id) => {
            await callTool('queue_story', { workspacePath: board.workspacePath, storyId: id });
            showToast(`Queued ${id}.`);
          }}
          onPrepareGit={async (story, strategy) => {
            const unmet = getUnmetDependencies(story, board.stories);
            if (unmet.length > 0) {
              showDependencyBlockedAlert(story, unmet);
              return;
            }
            const res = await callTool<{ gitResult?: { ok: boolean; message: string } }>('prepare_story_git', {
              workspacePath: board.workspacePath,
              storyId: story.id,
              strategyOverride: strategy,
            });
            if (res?.gitResult) showToast(res.gitResult.message);
          }}
          onRunChecks={async (id) => {
            const res = await callTool<{ allPassed?: boolean; checks?: unknown[] }>('run_validation_checks', {
              workspacePath: board.workspacePath,
              storyId: id,
            });
            if (res) {
              showToast(
                (res.checks?.length ?? 0) === 0
                  ? 'No validation commands configured yet (set in Project Settings).'
                  : res.allPassed
                    ? `All ${res.checks?.length} check(s) passed!`
                    : 'One or more validation checks failed — see Validation & Runs tab.'
              );
            }
          }}
          onRefineWithAi={async (story) => {
            await dispatchMessage(buildRefineStoryPrompt(board, story), 'current');
          }}
          onExecuteStory={handleExecuteStory}
          onValidateWithAi={async (story) => {
            await dispatchMessage(buildValidateStoryPrompt(board, story), 'current');
          }}
          onAttachContext={handleAttachStoryContext}
          onOpenFile={handleOpenFile}
          onAddArtifactFiles={async (storyId, files) => {
            let added = 0;
            for (const file of files) {
              try {
                const contentBase64 = await readFileAsBase64(file);
                const res = await callTool('add_story_artifact', {
                  workspacePath: board.workspacePath,
                  storyId,
                  name: file.name,
                  fileName: file.name,
                  contentBase64,
                });
                if (res) added += 1;
              } catch (err) {
                showToast(`Attach failed (${file.name}): ${err instanceof Error ? err.message : String(err)}`);
              }
            }
            if (added > 0) {
              showToast(`Attached ${added} artifact${added === 1 ? '' : 's'} to ${storyId}.`);
            }
          }}
          onRemoveArtifact={async (storyId, artifactId) => {
            const res = await callTool('remove_story_artifact', {
              workspacePath: board.workspacePath,
              storyId,
              artifactId,
            });
            if (res) {
              showToast(`Removed artifact ${artifactId} from ${storyId}.`);
            }
          }}
          onGenerateArtifact={async (savePatch, option: GeneratableArtifactType) => {
            const saved = await callTool<{ story?: Story; board?: BoardState }>('update_story', {
              workspacePath: board.workspacePath,
              ...savePatch,
            });
            if (!saved) return;
            const latestStory = saved.story ?? selectedStory;
            const latestBoard = saved.board ?? board;
            const prompt = buildGenerateArtifactPrompt(latestBoard, latestStory, option);
            await dispatchMessage(prompt, 'current');
          }}
        />
      )}

      {/* Modals */}
      {(modal === 'repos' || modal === 'repos_add') && (
        <ManageReposModal
          workspaces={board.workspaces}
          activeWorkspacePath={board.workspacePath}
          initialMode={modal === 'repos_add' ? 'add' : 'list'}
          busy={busy}
          onClose={() => setModal(null)}
          onSelectRepo={handleSelectRepo}
          onAddRepo={async (args) => {
            const res = await callTool('init_or_select_workspace', args);
            if (res) {
              resetRepoScopedUi();
              showToast(`Added & initialized .backlog/ in ${args.workspacePath}`);
              return true;
            }
            return false;
          }}
          onEditRepo={async (args) => {
            const res = await callTool('app_update_workspace', args);
            if (res) {
              showToast(`Updated repository "${args.name}".`);
              return true;
            }
            return false;
          }}
          onRemoveRepo={async (workspacePath) => {
            const res = await callTool('app_remove_workspace', { workspacePath });
            if (res) {
              showToast('Removed repository from SprintForge.');
              return true;
            }
            return false;
          }}
          onOpenSettings={async (workspacePath) => {
            if (!board.workspacePath || board.workspacePath.toLowerCase() !== workspacePath.toLowerCase()) {
              resetRepoScopedUi();
              const res = await callTool<{ board?: BoardState }>('get_board_state', { workspacePath });
              if (!res?.board?.config) return;
            }
            setModal('settings');
          }}
        />
      )}

      {modal === 'workspace' && (
        <WorkspaceModal
          initialPath={board.workspacePath}
          onClose={() => setModal(null)}
          onSubmit={async (args) => {
            const res = await callTool('init_or_select_workspace', args);
            if (res) {
              resetRepoScopedUi();
              setModal(null);
              showToast(`Initialized .backlog/ in ${args.workspacePath}`);
            }
          }}
        />
      )}

      {modal === 'settings' && board.config && (
        <SettingsModal
          key={board.workspacePath}
          config={board.config}
          onClose={() => setModal(null)}
          onSave={async (patch) => {
            const res = await callTool('update_project_config', {
              workspacePath: board.workspacePath,
              ...patch,
            });
            if (res) {
              setModal(null);
              showToast('Saved project settings.');
            }
          }}
        />
      )}

      {modal === 'epic' && (
        <CreateEpicModal
          onClose={() => setModal(null)}
          onCreate={async (args) => {
            const res = await callTool('create_epic', { workspacePath: board.workspacePath, ...args });
            if (res) {
              setModal(null);
              showToast(`Created epic "${args.title}".`);
            }
          }}
        />
      )}

      {modal === 'sprint' && (
        <CreateSprintModal
          onClose={() => setModal(null)}
          onCreate={async (args) => {
            const res = await callTool('create_sprint', { workspacePath: board.workspacePath, ...args });
            if (res) {
              setModal(null);
              showToast(`Created sprint "${args.name}".`);
            }
          }}
        />
      )}

      {modal === 'story' && (
        <CreateStoryModal
          epics={board.epics}
          sprints={board.sprints}
          stories={board.stories}
          repoConfig={board.config}
          defaultEpicId={filterEpicId || undefined}
          defaultSprintId={filterSprintId || undefined}
          onClose={() => setModal(null)}
          onCreate={async (args) => {
            const res = await callTool('create_story', { workspacePath: board.workspacePath, ...args });
            if (res) {
              setModal(null);
              showToast(`Created story "${args.title}".`);
            }
          }}
        />
      )}

      {editingEpic && (
        <EditEpicModal
          key={`${board.workspacePath ?? ''}:${editingEpic.id}`}
          epic={editingEpic}
          workspacePath={board.workspacePath}
          busy={busy}
          onClose={() => setEditingEpicId(null)}
          onSave={async (patch) => {
            const res = await callTool('update_epic', { workspacePath: board.workspacePath, ...patch });
            if (res) {
              setEditingEpicId(null);
              showToast(`Saved ${patch.id}.`);
            }
          }}
          onOpenFile={handleOpenFile}
          onAddArtifactFiles={handleAddEpicArtifactFiles}
          onRemoveArtifact={handleRemoveEpicArtifact}
        />
      )}

      {generateStoriesEpic && (
        <GenerateEpicStoriesModal
          key={`${board.workspacePath ?? ''}:${generateStoriesEpic.id}`}
          epic={generateStoriesEpic}
          sprints={board.sprints}
          repoConfig={board.config}
          busy={busy}
          onClose={() => setGenerateStoriesEpicId(null)}
          onGenerate={async (options) => {
            const prompt = buildGenerateEpicStoriesPrompt(board, generateStoriesEpic, options);
            await dispatchMessage(prompt, options.dispatchTarget === 'background_chat' ? 'new' : 'current');
            setGenerateStoriesEpicId(null);
          }}
        />
      )}

      {persistentAlert && (
        <div className="sf-alert-toast" role="alert" aria-live="assertive">
          <div className="sf-alert-toast-head">
            <strong className="sf-alert-toast-title">⛔ {persistentAlert.title}</strong>
            <button
              type="button"
              className="sf-btn ghost sm"
              aria-label="Dismiss alert"
              onClick={() => setPersistentAlert(null)}
            >
              ✕
            </button>
          </div>
          <div className="sf-alert-toast-body">{persistentAlert.message}</div>
          {persistentAlert.details.length > 0 && (
            <ul className="sf-alert-toast-list">
              {persistentAlert.details.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          )}
          <div className="sf-alert-toast-foot">
            <button
              type="button"
              className="sf-btn danger sm"
              onClick={() => setPersistentAlert(null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {toast && <div className="sf-toast">{toast}</div>}
    </div>
  );
};
