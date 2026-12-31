import React, { useRef, useState } from 'react';
import { formatArtifactKindLabel, resolveArtifactPath } from '../artifacts';
import { DependsOnSection } from './DependsOnSection';
import {
  REPO_MODEL_OPTIONS,
  REPO_THINKING_OPTIONS,
  STORY_MODEL_OPTIONS,
  STORY_THINKING_OPTIONS,
  formatModelLabel,
  formatThinkingLabel,
} from '../../../src/models';
import {
  DEFAULT_REPO_AMBIGUITY_STRATEGY,
  DEFAULT_REPO_DEVELOPMENT_STRATEGY,
  DEFAULT_REPO_PLANNING_STRATEGY,
  REPO_AMBIGUITY_STRATEGY_OPTIONS,
  REPO_DEVELOPMENT_STRATEGY_OPTIONS,
  REPO_PLANNING_STRATEGY_OPTIONS,
  STORY_AMBIGUITY_STRATEGY_OPTIONS,
  STORY_DEVELOPMENT_STRATEGY_OPTIONS,
  STORY_PLANNING_STRATEGY_OPTIONS,
  formatAmbiguityStrategyLabel,
  formatDevelopmentStrategyLabel,
  formatPlanningStrategyLabel,
} from '../../../src/strategies';
import type {
  AmbiguityStrategy,
  DevelopmentStrategy,
  Epic,
  EpicStatus,
  ExecutionMode,
  GitStrategy,
  PlanningStrategy,
  Priority,
  ProjectConfig,
  RepoModelSetting,
  RepoThinkingLevel,
  Sprint,
  Story,
  StoryAmbiguityStrategy,
  StoryDevelopmentStrategy,
  StoryModelSetting,
  StoryPlanningStrategy,
  StoryStatus,
  StoryThinkingLevel,
  WorkspaceEntry,
} from '../../../src/types';

export const ManageReposModal: React.FC<{
  workspaces: WorkspaceEntry[];
  activeWorkspacePath?: string;
  initialMode?: 'list' | 'add';
  busy?: boolean;
  onClose: () => void;
  onSelectRepo: (workspacePath: string) => Promise<void>;
  onAddRepo: (args: {
    workspacePath: string;
    projectName?: string;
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
  }) => Promise<boolean>;
  onEditRepo: (args: {
    originalPath: string;
    workspacePath: string;
    name: string;
    initIfMissing: boolean;
    model?: RepoModelSetting;
    thinkingLevel?: RepoThinkingLevel;
    planningStrategy?: PlanningStrategy;
    developmentStrategy?: DevelopmentStrategy;
    ambiguityStrategy?: AmbiguityStrategy;
  }) => Promise<boolean>;
  onRemoveRepo: (workspacePath: string) => Promise<boolean>;
  onOpenSettings: (workspacePath: string) => Promise<void>;
}> = ({
  workspaces,
  activeWorkspacePath,
  initialMode = 'list',
  busy = false,
  onClose,
  onSelectRepo,
  onAddRepo,
  onEditRepo,
  onRemoveRepo,
  onOpenSettings,
}) => {
  const [mode, setMode] = useState<'list' | 'add' | 'edit'>(initialMode);
  const [confirmRemovePath, setConfirmRemovePath] = useState<string | null>(null);

  // Add Repo form state
  const [addPath, setAddPath] = useState('');
  const [addProjectName, setAddProjectName] = useState('');
  const [addGitStrategy, setAddGitStrategy] = useState<GitStrategy>('feature_branch');
  const [addBaseBranch, setAddBaseBranch] = useState('');
  const [addModel, setAddModel] = useState<RepoModelSetting>('conversation_default');
  const [addThinkingLevel, setAddThinkingLevel] = useState<RepoThinkingLevel>('conversation_default');
  const [addPlanningStrategy, setAddPlanningStrategy] = useState<PlanningStrategy>(DEFAULT_REPO_PLANNING_STRATEGY);
  const [addDevelopmentStrategy, setAddDevelopmentStrategy] = useState<DevelopmentStrategy>(
    DEFAULT_REPO_DEVELOPMENT_STRATEGY
  );
  const [addAmbiguityStrategy, setAddAmbiguityStrategy] = useState<AmbiguityStrategy>(
    DEFAULT_REPO_AMBIGUITY_STRATEGY
  );
  const [addBuildCommand, setAddBuildCommand] = useState('');
  const [addTestCommand, setAddTestCommand] = useState('');
  const [addDeployCommand, setAddDeployCommand] = useState('');

  // Edit Repo form state
  const [editingRepo, setEditingRepo] = useState<WorkspaceEntry | null>(null);
  const [editName, setEditName] = useState('');
  const [editPath, setEditPath] = useState('');
  const [editInitIfMissing, setEditInitIfMissing] = useState(true);
  const [editModel, setEditModel] = useState<RepoModelSetting>('conversation_default');
  const [editThinkingLevel, setEditThinkingLevel] = useState<RepoThinkingLevel>('conversation_default');
  const [editPlanningStrategy, setEditPlanningStrategy] = useState<PlanningStrategy>(DEFAULT_REPO_PLANNING_STRATEGY);
  const [editDevelopmentStrategy, setEditDevelopmentStrategy] = useState<DevelopmentStrategy>(
    DEFAULT_REPO_DEVELOPMENT_STRATEGY
  );
  const [editAmbiguityStrategy, setEditAmbiguityStrategy] = useState<AmbiguityStrategy>(
    DEFAULT_REPO_AMBIGUITY_STRATEGY
  );

  const isSamePath = (a?: string, b?: string) =>
    Boolean(a && b && a.toLowerCase() === b.toLowerCase());

  const openAddForm = () => {
    setConfirmRemovePath(null);
    setAddPath('');
    setAddProjectName('');
    setAddGitStrategy('feature_branch');
    setAddBaseBranch('');
    setAddModel('conversation_default');
    setAddThinkingLevel('conversation_default');
    setAddPlanningStrategy(DEFAULT_REPO_PLANNING_STRATEGY);
    setAddDevelopmentStrategy(DEFAULT_REPO_DEVELOPMENT_STRATEGY);
    setAddAmbiguityStrategy(DEFAULT_REPO_AMBIGUITY_STRATEGY);
    setAddBuildCommand('');
    setAddTestCommand('');
    setAddDeployCommand('');
    setMode('add');
  };

  const openEditForm = (repo: WorkspaceEntry) => {
    setConfirmRemovePath(null);
    setEditingRepo(repo);
    setEditName(repo.name);
    setEditPath(repo.path);
    setEditInitIfMissing(true);
    setEditModel(repo.model ?? 'conversation_default');
    setEditThinkingLevel(repo.thinkingLevel ?? 'conversation_default');
    setEditPlanningStrategy(repo.planningStrategy ?? DEFAULT_REPO_PLANNING_STRATEGY);
    setEditDevelopmentStrategy(repo.developmentStrategy ?? DEFAULT_REPO_DEVELOPMENT_STRATEGY);
    setEditAmbiguityStrategy(repo.ambiguityStrategy ?? DEFAULT_REPO_AMBIGUITY_STRATEGY);
    setMode('edit');
  };

  return (
    <div className="sf-backdrop center" onClick={onClose}>
      <div className="sf-modal wide" onClick={(e) => e.stopPropagation()}>
        {mode === 'list' && (
          <>
            <div className="sf-modal-head">
              <div className="sf-row">
                <strong>Manage Repositories</strong>
                <span className="sf-count">{workspaces.length}</span>
              </div>
              <div className="sf-row">
                <button className="sf-btn primary sm" disabled={busy} onClick={openAddForm}>
                  + Add Repo
                </button>
                <button className="sf-btn ghost sm" onClick={onClose}>
                  ✕
                </button>
              </div>
            </div>
            <div className="sf-modal-body">
              {workspaces.length === 0 ? (
                <div className="sf-empty">
                  <p style={{ margin: '0 0 10px' }}>No repositories added to SprintForge yet.</p>
                  <button className="sf-btn primary sm" disabled={busy} onClick={openAddForm}>
                    + Add Your First Repo
                  </button>
                </div>
              ) : (
                <div className="sf-repo-list">
                  {workspaces.map((repo) => {
                    const active = isSamePath(repo.path, activeWorkspacePath);
                    const missing = repo.exists === false;
                    const confirming = isSamePath(confirmRemovePath ?? undefined, repo.path);
                    return (
                      <div key={repo.path} className={`sf-repo-item ${active ? 'active' : ''}`}>
                        <div className="sf-repo-item-head">
                          <div className="sf-repo-info">
                            <div className="sf-repo-name-row">
                              <span className="sf-repo-name">{repo.name}</span>
                              {active && <span className="sf-pill info">Active</span>}
                              {missing ? (
                                <span className="sf-pill danger">Path missing</span>
                              ) : repo.initialized === false ? (
                                <span className="sf-pill warning">Not initialized</span>
                              ) : (
                                <span className="sf-pill success">.backlog ready</span>
                              )}
                            </div>
                            <span className="sf-repo-path">{repo.path}</span>
                          </div>
                          <div className="sf-repo-actions">
                            {!active && !missing && (
                              <button
                                className="sf-btn sm"
                                disabled={busy}
                                onClick={async () => {
                                  await onSelectRepo(repo.path);
                                  onClose();
                                }}
                              >
                                Switch
                              </button>
                            )}
                            {repo.initialized && (
                              <button
                                className="sf-btn sm"
                                disabled={busy}
                                title="Open full project settings (.backlog/config.json)"
                                onClick={() => void onOpenSettings(repo.path)}
                              >
                                ⚙ Settings
                              </button>
                            )}
                            <button className="sf-btn sm" disabled={busy} onClick={() => openEditForm(repo)}>
                              Edit
                            </button>
                            <button
                              className="sf-btn danger sm"
                              disabled={busy}
                              onClick={() => setConfirmRemovePath(confirming ? null : repo.path)}
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                        {confirming && (
                          <div className="sf-repo-confirm">
                            <span>Remove &ldquo;{repo.name}&rdquo; from SprintForge? (.backlog/ files stay on disk.)</span>
                            <div className="sf-row">
                              <button
                                className="sf-btn sm"
                                disabled={busy}
                                onClick={() => setConfirmRemovePath(null)}
                              >
                                Cancel
                              </button>
                              <button
                                className="sf-btn danger sm"
                                disabled={busy}
                                onClick={async () => {
                                  const ok = await onRemoveRepo(repo.path);
                                  if (ok) setConfirmRemovePath(null);
                                }}
                              >
                                Confirm Remove
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="sf-modal-foot">
              <span className="sf-muted">Removing a repo only unregisters it; .backlog/ files remain untouched.</span>
              <button className="sf-btn sm" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        )}

        {mode === 'add' && (
          <>
            <div className="sf-modal-head">
              <div className="sf-row">
                {workspaces.length > 0 && (
                  <button className="sf-btn ghost sm" disabled={busy} onClick={() => setMode('list')}>
                    ← Back
                  </button>
                )}
                <strong>Add Repository (.backlog/)</strong>
              </div>
              <button className="sf-btn ghost sm" onClick={onClose}>
                ✕
              </button>
            </div>
            <div className="sf-modal-body">
              <div className="sf-field">
                <label className="sf-label">Repository Path</label>
                <input
                  className="sf-input"
                  value={addPath}
                  onChange={(e) => setAddPath(e.target.value)}
                  placeholder="e.g. C:\Users\you\source\repos\my-project"
                />
              </div>
              <div className="sf-field">
                <label className="sf-label">Project / Display Name (optional)</label>
                <input
                  className="sf-input"
                  value={addProjectName}
                  onChange={(e) => setAddProjectName(e.target.value)}
                  placeholder="Defaults to folder name"
                />
              </div>
              <div className="sf-grid-2">
                <div className="sf-field">
                  <label className="sf-label">Default Git Branching Strategy</label>
                  <select
                    className="sf-select"
                    value={addGitStrategy}
                    onChange={(e) => setAddGitStrategy(e.target.value as GitStrategy)}
                  >
                    <option value="feature_branch">Feature branch (story/&lt;id&gt;-&lt;slug&gt;)</option>
                    <option value="git_worktree">Isolated Git worktree (best for background runs)</option>
                    <option value="current_branch">Current branch (work in place)</option>
                  </select>
                </div>
                <div className="sf-field">
                  <label className="sf-label">Base Branch (optional)</label>
                  <input
                    className="sf-input"
                    value={addBaseBranch}
                    onChange={(e) => setAddBaseBranch(e.target.value)}
                    placeholder="Defaults to current branch or main"
                  />
                </div>
              </div>
              <div className="sf-field">
                <label className="sf-label">Model</label>
                <select
                  className="sf-select"
                  value={addModel}
                  onChange={(e) => setAddModel(e.target.value as RepoModelSetting)}
                >
                  {REPO_MODEL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sf-field">
                <label className="sf-label">Thinking Level</label>
                <select
                  className="sf-select"
                  value={addThinkingLevel}
                  onChange={(e) => setAddThinkingLevel(e.target.value as RepoThinkingLevel)}
                >
                  {REPO_THINKING_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sf-field">
                <label className="sf-label">Planning Strategy</label>
                <select
                  className="sf-select"
                  value={addPlanningStrategy}
                  onChange={(e) => setAddPlanningStrategy(e.target.value as PlanningStrategy)}
                >
                  {REPO_PLANNING_STRATEGY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sf-field">
                <label className="sf-label">Development Strategy</label>
                <select
                  className="sf-select"
                  value={addDevelopmentStrategy}
                  onChange={(e) => setAddDevelopmentStrategy(e.target.value as DevelopmentStrategy)}
                >
                  {REPO_DEVELOPMENT_STRATEGY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sf-field">
                <label className="sf-label">Ambiguity Strategy</label>
                <select
                  className="sf-select"
                  value={addAmbiguityStrategy}
                  onChange={(e) => setAddAmbiguityStrategy(e.target.value as AmbiguityStrategy)}
                >
                  {REPO_AMBIGUITY_STRATEGY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sf-field">
                <label className="sf-label">Default Build Command (optional)</label>
                <input
                  className="sf-input"
                  value={addBuildCommand}
                  onChange={(e) => setAddBuildCommand(e.target.value)}
                  placeholder="e.g. npm run build  or  dotnet build"
                />
              </div>
              <div className="sf-field">
                <label className="sf-label">Default Test Command (optional)</label>
                <input
                  className="sf-input"
                  value={addTestCommand}
                  onChange={(e) => setAddTestCommand(e.target.value)}
                  placeholder="e.g. npm test  or  dotnet test"
                />
              </div>
              <div className="sf-field">
                <label className="sf-label">Default Deploy Command (optional)</label>
                <input
                  className="sf-input"
                  value={addDeployCommand}
                  onChange={(e) => setAddDeployCommand(e.target.value)}
                  placeholder="e.g. npm run deploy  or  Follow DEPLOY.md"
                />
              </div>
            </div>
            <div className="sf-modal-foot">
              <span className="sf-muted">Initializes Git-tracked .backlog/ files if not already present.</span>
              <div className="sf-row">
                <button
                  className="sf-btn sm"
                  disabled={busy}
                  onClick={() => (workspaces.length > 0 ? setMode('list') : onClose())}
                >
                  Cancel
                </button>
                <button
                  className="sf-btn primary sm"
                  disabled={busy || !addPath.trim()}
                  onClick={async () => {
                    const ok = await onAddRepo({
                      workspacePath: addPath.trim(),
                      projectName: addProjectName.trim() || undefined,
                      gitStrategy: addGitStrategy,
                      defaultBaseBranch: addBaseBranch.trim() || undefined,
                      model: addModel,
                      thinkingLevel: addThinkingLevel,
                      planningStrategy: addPlanningStrategy,
                      developmentStrategy: addDevelopmentStrategy,
                      ambiguityStrategy: addAmbiguityStrategy,
                      buildCommand: addBuildCommand.trim(),
                      testCommand: addTestCommand.trim(),
                      deployCommand: addDeployCommand.trim(),
                    });
                    if (ok) {
                      onClose();
                    }
                  }}
                >
                  Add &amp; Initialize Repo
                </button>
              </div>
            </div>
          </>
        )}

        {mode === 'edit' && editingRepo && (
          <>
            <div className="sf-modal-head">
              <div className="sf-row">
                <button className="sf-btn ghost sm" disabled={busy} onClick={() => setMode('list')}>
                  ← Back
                </button>
                <strong>Edit Repository</strong>
              </div>
              <button className="sf-btn ghost sm" onClick={onClose}>
                ✕
              </button>
            </div>
            <div className="sf-modal-body">
              <div className="sf-field">
                <label className="sf-label">Display Name (Project Name)</label>
                <input
                  className="sf-input"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Project display name"
                />
              </div>
              <div className="sf-field">
                <label className="sf-label">Repository Path</label>
                <input
                  className="sf-input"
                  value={editPath}
                  onChange={(e) => setEditPath(e.target.value)}
                  placeholder="e.g. C:\Users\you\source\repos\my-project"
                />
              </div>
              <div className="sf-field">
                <label className="sf-checkbox-row">
                  <input
                    type="checkbox"
                    checked={editInitIfMissing}
                    onChange={(e) => setEditInitIfMissing(e.target.checked)}
                  />
                  <span>Initialize .backlog/ files automatically if missing at this path</span>
                </label>
              </div>
              <div className="sf-field">
                <label className="sf-label">Model</label>
                <select
                  className="sf-select"
                  disabled={!editingRepo.initialized && !editInitIfMissing}
                  value={editModel}
                  onChange={(e) => setEditModel(e.target.value as RepoModelSetting)}
                >
                  {REPO_MODEL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sf-field">
                <label className="sf-label">Thinking Level</label>
                <select
                  className="sf-select"
                  disabled={!editingRepo.initialized && !editInitIfMissing}
                  value={editThinkingLevel}
                  onChange={(e) => setEditThinkingLevel(e.target.value as RepoThinkingLevel)}
                >
                  {REPO_THINKING_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sf-field">
                <label className="sf-label">Planning Strategy</label>
                <select
                  className="sf-select"
                  disabled={!editingRepo.initialized && !editInitIfMissing}
                  value={editPlanningStrategy}
                  onChange={(e) => setEditPlanningStrategy(e.target.value as PlanningStrategy)}
                >
                  {REPO_PLANNING_STRATEGY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sf-field">
                <label className="sf-label">Development Strategy</label>
                <select
                  className="sf-select"
                  disabled={!editingRepo.initialized && !editInitIfMissing}
                  value={editDevelopmentStrategy}
                  onChange={(e) => setEditDevelopmentStrategy(e.target.value as DevelopmentStrategy)}
                >
                  {REPO_DEVELOPMENT_STRATEGY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sf-field">
                <label className="sf-label">Ambiguity Strategy</label>
                <select
                  className="sf-select"
                  disabled={!editingRepo.initialized && !editInitIfMissing}
                  value={editAmbiguityStrategy}
                  onChange={(e) => setEditAmbiguityStrategy(e.target.value as AmbiguityStrategy)}
                >
                  {REPO_AMBIGUITY_STRATEGY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                {!editingRepo.initialized && !editInitIfMissing && (
                  <div className="sf-field-hint">
                    Enable .backlog/ initialization above to persist Repo-wide Model, Thinking Level, Planning Strategy, Development Strategy, and Ambiguity Strategy settings.
                  </div>
                )}
              </div>
              {editingRepo.initialized && (
                <div className="sf-settings-callout">
                  <span className="sf-muted">
                    Want to edit Git strategy, base branch, build/test/deploy commands, or report recipients?
                  </span>
                  <button
                    className="sf-btn sm"
                    disabled={busy}
                    onClick={() => void onOpenSettings(editingRepo.path)}
                  >
                    ⚙ Full Project Settings
                  </button>
                </div>
              )}
            </div>
            <div className="sf-modal-foot">
              <span className="sf-muted">Updates registry entry and syncs .backlog/config.json projectName.</span>
              <div className="sf-row">
                <button className="sf-btn sm" disabled={busy} onClick={() => setMode('list')}>
                  Cancel
                </button>
                <button
                  className="sf-btn primary sm"
                  disabled={busy || !editName.trim() || !editPath.trim()}
                  onClick={async () => {
                    const canPersistConfig = Boolean(editingRepo.initialized || editInitIfMissing);
                    const ok = await onEditRepo({
                      originalPath: editingRepo.path,
                      workspacePath: editPath.trim(),
                      name: editName.trim(),
                      initIfMissing: editInitIfMissing,
                      ...(canPersistConfig
                        ? {
                            model: editModel,
                            thinkingLevel: editThinkingLevel,
                            planningStrategy: editPlanningStrategy,
                            developmentStrategy: editDevelopmentStrategy,
                            ambiguityStrategy: editAmbiguityStrategy,
                          }
                        : {}),
                    });
                    if (ok) {
                      setEditingRepo(null);
                      setMode('list');
                    }
                  }}
                >
                  Save Changes
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export const WorkspaceModal: React.FC<{
  initialPath?: string;
  onClose: () => void;
  onSubmit: (args: {
    workspacePath: string;
    projectName?: string;
    gitStrategy: GitStrategy;
    model: RepoModelSetting;
    thinkingLevel: RepoThinkingLevel;
    planningStrategy: PlanningStrategy;
    developmentStrategy: DevelopmentStrategy;
    ambiguityStrategy: AmbiguityStrategy;
    buildCommand: string;
    testCommand: string;
  }) => Promise<void>;
}> = ({ initialPath, onClose, onSubmit }) => {
  const [workspacePath, setWorkspacePath] = useState(initialPath ?? '');
  const [projectName, setProjectName] = useState('');
  const [gitStrategy, setGitStrategy] = useState<GitStrategy>('feature_branch');
  const [model, setModel] = useState<RepoModelSetting>('conversation_default');
  const [thinkingLevel, setThinkingLevel] = useState<RepoThinkingLevel>('conversation_default');
  const [planningStrategy, setPlanningStrategy] = useState<PlanningStrategy>(DEFAULT_REPO_PLANNING_STRATEGY);
  const [developmentStrategy, setDevelopmentStrategy] = useState<DevelopmentStrategy>(
    DEFAULT_REPO_DEVELOPMENT_STRATEGY
  );
  const [ambiguityStrategy, setAmbiguityStrategy] = useState<AmbiguityStrategy>(
    DEFAULT_REPO_AMBIGUITY_STRATEGY
  );
  const [buildCommand, setBuildCommand] = useState('');
  const [testCommand, setTestCommand] = useState('');

  return (
    <div className="sf-backdrop center" onClick={onClose}>
      <div className="sf-modal" onClick={(e) => e.stopPropagation()}>
        <div className="sf-modal-head">
          <strong>Open / Initialize Repository (.backlog/)</strong>
          <button className="sf-btn ghost sm" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="sf-modal-body">
          <div className="sf-field">
            <label className="sf-label">Repository Path</label>
            <input
              className="sf-input"
              value={workspacePath}
              onChange={(e) => setWorkspacePath(e.target.value)}
              placeholder="e.g. C:\Users\you\source\repos\my-project"
            />
          </div>
          <div className="sf-field">
            <label className="sf-label">Project Name (optional)</label>
            <input
              className="sf-input"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder="Defaults to folder name"
            />
          </div>
          <div className="sf-field">
            <label className="sf-label">Default Git Branching Strategy</label>
            <select
              className="sf-select"
              value={gitStrategy}
              onChange={(e) => setGitStrategy(e.target.value as GitStrategy)}
            >
              <option value="current_branch">Current branch (work in place)</option>
              <option value="feature_branch">Feature branch (story/&lt;id&gt;-&lt;slug&gt;)</option>
              <option value="git_worktree">Isolated Git worktree (best for background runs)</option>
            </select>
          </div>
          <div className="sf-field">
            <label className="sf-label">Model</label>
            <select
              className="sf-select"
              value={model}
              onChange={(e) => setModel(e.target.value as RepoModelSetting)}
            >
              {REPO_MODEL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="sf-field">
            <label className="sf-label">Thinking Level</label>
            <select
              className="sf-select"
              value={thinkingLevel}
              onChange={(e) => setThinkingLevel(e.target.value as RepoThinkingLevel)}
            >
              {REPO_THINKING_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="sf-field">
            <label className="sf-label">Planning Strategy</label>
            <select
              className="sf-select"
              value={planningStrategy}
              onChange={(e) => setPlanningStrategy(e.target.value as PlanningStrategy)}
            >
              {REPO_PLANNING_STRATEGY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="sf-field">
            <label className="sf-label">Development Strategy</label>
            <select
              className="sf-select"
              value={developmentStrategy}
              onChange={(e) => setDevelopmentStrategy(e.target.value as DevelopmentStrategy)}
            >
              {REPO_DEVELOPMENT_STRATEGY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="sf-field">
            <label className="sf-label">Ambiguity Strategy</label>
            <select
              className="sf-select"
              value={ambiguityStrategy}
              onChange={(e) => setAmbiguityStrategy(e.target.value as AmbiguityStrategy)}
            >
              {REPO_AMBIGUITY_STRATEGY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="sf-field">
            <label className="sf-label">Default Build Command (optional)</label>
            <input
              className="sf-input"
              value={buildCommand}
              onChange={(e) => setBuildCommand(e.target.value)}
              placeholder="e.g. npm run build  or  dotnet build"
            />
          </div>
          <div className="sf-field">
            <label className="sf-label">Default Test Command (optional)</label>
            <input
              className="sf-input"
              value={testCommand}
              onChange={(e) => setTestCommand(e.target.value)}
              placeholder="e.g. npm test  or  dotnet test"
            />
          </div>
        </div>
        <div className="sf-modal-foot">
          <span className="sf-muted">Creates/reads Git-tracked .backlog/ files.</span>
          <div className="sf-row">
            <button className="sf-btn sm" onClick={onClose}>
              Cancel
            </button>
            <button
              className="sf-btn primary sm"
              disabled={!workspacePath.trim()}
              onClick={() =>
                onSubmit({
                  workspacePath: workspacePath.trim(),
                  projectName: projectName.trim() || undefined,
                  gitStrategy,
                  model,
                  thinkingLevel,
                  planningStrategy,
                  developmentStrategy,
                  ambiguityStrategy,
                  buildCommand: buildCommand.trim(),
                  testCommand: testCommand.trim(),
                })
              }
            >
              Open &amp; Init
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const SettingsModal: React.FC<{
  config: ProjectConfig;
  onClose: () => void;
  onSave: (patch: {
    projectName: string;
    gitStrategy: GitStrategy;
    defaultBaseBranch: string;
    model: RepoModelSetting;
    thinkingLevel: RepoThinkingLevel;
    planningStrategy: PlanningStrategy;
    developmentStrategy: DevelopmentStrategy;
    ambiguityStrategy: AmbiguityStrategy;
    buildCommand: string;
    testCommand: string;
    deployCommand: string;
    versionFile: string;
    tagPrefix: string;
    maxReviewIterations: number;
    dailyProgressReportRecipients: string[];
  }) => Promise<void>;
}> = ({ config, onClose, onSave }) => {
  const [projectName, setProjectName] = useState(config.projectName);
  const [gitStrategy, setGitStrategy] = useState<GitStrategy>(config.gitStrategy);
  const [defaultBaseBranch, setDefaultBaseBranch] = useState(config.defaultBaseBranch ?? 'main');
  const [model, setModel] = useState<RepoModelSetting>(config.model ?? 'conversation_default');
  const [thinkingLevel, setThinkingLevel] = useState<RepoThinkingLevel>(
    config.thinkingLevel ?? 'conversation_default'
  );
  const [planningStrategy, setPlanningStrategy] = useState<PlanningStrategy>(
    config.planningStrategy ?? DEFAULT_REPO_PLANNING_STRATEGY
  );
  const [developmentStrategy, setDevelopmentStrategy] = useState<DevelopmentStrategy>(
    config.developmentStrategy ?? DEFAULT_REPO_DEVELOPMENT_STRATEGY
  );
  const [ambiguityStrategy, setAmbiguityStrategy] = useState<AmbiguityStrategy>(
    config.ambiguityStrategy ?? DEFAULT_REPO_AMBIGUITY_STRATEGY
  );
  const [buildCommand, setBuildCommand] = useState(config.buildCommand);
  const [testCommand, setTestCommand] = useState(config.testCommand);
  const [deployCommand, setDeployCommand] = useState(config.deployCommand ?? '');
  const [versionFile, setVersionFile] = useState(config.versionFile ?? '');
  const [tagPrefix, setTagPrefix] = useState(config.tagPrefix ?? 'v');
  const [maxReviewIterations, setMaxReviewIterations] = useState(String(config.maxReviewIterations ?? 3));
  const [dailyRecipientsText, setDailyRecipientsText] = useState(
    (config.dailyProgressReportRecipients ?? []).join('\n')
  );

  return (
    <div className="sf-backdrop center" onClick={onClose}>
      <div className="sf-modal" onClick={(e) => e.stopPropagation()}>
        <div className="sf-modal-head">
          <strong>Project &amp; Pipeline Settings (.backlog/config.json)</strong>
          <button className="sf-btn ghost sm" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="sf-modal-body">
          <div className="sf-field">
            <label className="sf-label">Project Name</label>
            <input className="sf-input" value={projectName} onChange={(e) => setProjectName(e.target.value)} />
          </div>
          <div className="sf-grid-2">
            <div className="sf-field">
              <label className="sf-label">Git Strategy</label>
              <select
                className="sf-select"
                value={gitStrategy}
                onChange={(e) => setGitStrategy(e.target.value as GitStrategy)}
              >
                <option value="feature_branch">feature_branch — story/&lt;id&gt;-&lt;slug&gt;</option>
                <option value="git_worktree">git_worktree — Isolated worktree</option>
                <option value="current_branch">current_branch (upgraded to feature branch in queue)</option>
              </select>
            </div>
            <div className="sf-field">
              <label className="sf-label">Base Branch (Merge Target)</label>
              <input
                className="sf-input"
                value={defaultBaseBranch}
                onChange={(e) => setDefaultBaseBranch(e.target.value)}
                placeholder="main"
              />
            </div>
          </div>
          <div className="sf-field">
            <label className="sf-label">Model</label>
            <select
              className="sf-select"
              value={model}
              onChange={(e) => setModel(e.target.value as RepoModelSetting)}
            >
              {REPO_MODEL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="sf-field">
            <label className="sf-label">Thinking Level</label>
            <select
              className="sf-select"
              value={thinkingLevel}
              onChange={(e) => setThinkingLevel(e.target.value as RepoThinkingLevel)}
            >
              {REPO_THINKING_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="sf-field">
            <label className="sf-label">Planning Strategy</label>
            <select
              className="sf-select"
              value={planningStrategy}
              onChange={(e) => setPlanningStrategy(e.target.value as PlanningStrategy)}
            >
              {REPO_PLANNING_STRATEGY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="sf-field">
            <label className="sf-label">Development Strategy</label>
            <select
              className="sf-select"
              value={developmentStrategy}
              onChange={(e) => setDevelopmentStrategy(e.target.value as DevelopmentStrategy)}
            >
              {REPO_DEVELOPMENT_STRATEGY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="sf-field">
            <label className="sf-label">Ambiguity Strategy</label>
            <select
              className="sf-select"
              value={ambiguityStrategy}
              onChange={(e) => setAmbiguityStrategy(e.target.value as AmbiguityStrategy)}
            >
              {REPO_AMBIGUITY_STRATEGY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="sf-field">
            <label className="sf-label">Build Command (Build Agent)</label>
            <input
              className="sf-input"
              value={buildCommand}
              onChange={(e) => setBuildCommand(e.target.value)}
              placeholder="e.g. dotnet build  or  npm run build"
            />
          </div>
          <div className="sf-field">
            <label className="sf-label">Test Command (Build Agent)</label>
            <input
              className="sf-input"
              value={testCommand}
              onChange={(e) => setTestCommand(e.target.value)}
              placeholder="e.g. dotnet test  or  npm test"
            />
          </div>
          <div className="sf-field">
            <label className="sf-label">Deploy Command or Runbook Directive (Release Agent)</label>
            <input
              className="sf-input"
              value={deployCommand}
              onChange={(e) => setDeployCommand(e.target.value)}
              placeholder="e.g. Follow DEPLOY.md (Windows + Oracle lobby)  or  npm run deploy"
            />
          </div>
          <div className="sf-grid-2">
            <div className="sf-field">
              <label className="sf-label">Version File (optional)</label>
              <input
                className="sf-input"
                value={versionFile}
                onChange={(e) => setVersionFile(e.target.value)}
                placeholder="e.g. VERSION.txt or package.json"
              />
            </div>
            <div className="sf-field">
              <label className="sf-label">Tag Prefix &amp; Max Retries</label>
              <div className="sf-row">
                <input
                  className="sf-input"
                  style={{ width: 70 }}
                  value={tagPrefix}
                  onChange={(e) => setTagPrefix(e.target.value)}
                  placeholder="v"
                />
                <input
                  className="sf-input"
                  style={{ width: 80 }}
                  type="number"
                  min={1}
                  max={10}
                  value={maxReviewIterations}
                  onChange={(e) => setMaxReviewIterations(e.target.value)}
                />
              </div>
            </div>
          </div>
          <div className="sf-field">
            <label className="sf-label">Daily Progress Report Recipients (one per line)</label>
            <textarea
              className="sf-textarea"
              rows={3}
              value={dailyRecipientsText}
              onChange={(e) => setDailyRecipientsText(e.target.value)}
              placeholder="alice@example.com&#10;bob@example.com"
            />
          </div>
        </div>
        <div className="sf-modal-foot">
          <div />
          <div className="sf-row">
            <button className="sf-btn sm" onClick={onClose}>
              Cancel
            </button>
            <button
              className="sf-btn primary sm"
              onClick={() =>
                onSave({
                  projectName: projectName.trim() || config.projectName,
                  gitStrategy,
                  defaultBaseBranch: defaultBaseBranch.trim() || 'main',
                  model,
                  thinkingLevel,
                  planningStrategy,
                  developmentStrategy,
                  ambiguityStrategy,
                  buildCommand: buildCommand.trim(),
                  testCommand: testCommand.trim(),
                  deployCommand: deployCommand.trim(),
                  versionFile: versionFile.trim(),
                  tagPrefix: tagPrefix.trim() || 'v',
                  maxReviewIterations: Math.max(1, Math.min(10, Number.parseInt(maxReviewIterations, 10) || 3)),
                  dailyProgressReportRecipients: dailyRecipientsText
                    .split(/\r?\n/)
                    .map((l) => l.trim())
                    .filter(Boolean),
                })
              }
            >
              Save Settings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const CreateEpicModal: React.FC<{
  onClose: () => void;
  onCreate: (args: { title: string; description: string; priority: Priority; goals: string[] }) => Promise<void>;
}> = ({ onClose, onCreate }) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [goalsText, setGoalsText] = useState('');

  return (
    <div className="sf-backdrop center" onClick={onClose}>
      <div className="sf-modal" onClick={(e) => e.stopPropagation()}>
        <div className="sf-modal-head">
          <strong>New Epic</strong>
          <button className="sf-btn ghost sm" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="sf-modal-body">
          <div className="sf-field">
            <label className="sf-label">Epic Title</label>
            <input
              className="sf-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Multiplayer Lobby & Matchmaking"
            />
          </div>
          <div className="sf-field">
            <label className="sf-label">Priority</label>
            <select className="sf-select" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              <option value="low">low</option>
              <option value="medium">medium</option>
              <option value="high">high</option>
              <option value="critical">critical</option>
            </select>
          </div>
          <div className="sf-field">
            <label className="sf-label">Description</label>
            <textarea
              className="sf-textarea"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="High-level vision, user value, and constraints..."
            />
          </div>
          <div className="sf-field">
            <label className="sf-label">Goals (one per line)</label>
            <textarea
              className="sf-textarea"
              rows={3}
              value={goalsText}
              onChange={(e) => setGoalsText(e.target.value)}
              placeholder="Goal 1&#10;Goal 2"
            />
          </div>
        </div>
        <div className="sf-modal-foot">
          <div />
          <div className="sf-row">
            <button className="sf-btn sm" onClick={onClose}>
              Cancel
            </button>
            <button
              className="sf-btn primary sm"
              disabled={!title.trim()}
              onClick={() =>
                onCreate({
                  title: title.trim(),
                  description: description.trim(),
                  priority,
                  goals: goalsText
                    .split(/\r?\n/)
                    .map((g) => g.trim())
                    .filter(Boolean),
                })
              }
            >
              Create Epic
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const CreateSprintModal: React.FC<{
  onClose: () => void;
  onCreate: (args: {
    name: string;
    goal: string;
    gitStrategy?: GitStrategy;
    startDate?: string;
    endDate?: string;
  }) => Promise<void>;
}> = ({ onClose, onCreate }) => {
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [gitStrategy, setGitStrategy] = useState<string>('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  return (
    <div className="sf-backdrop center" onClick={onClose}>
      <div className="sf-modal" onClick={(e) => e.stopPropagation()}>
        <div className="sf-modal-head">
          <strong>New Sprint</strong>
          <button className="sf-btn ghost sm" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="sf-modal-body">
          <div className="sf-field">
            <label className="sf-label">Sprint Name</label>
            <input
              className="sf-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Sprint 1 — Core Mechanics"
            />
          </div>
          <div className="sf-field">
            <label className="sf-label">Sprint Goal</label>
            <textarea
              className="sf-textarea"
              rows={2}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="What should be shippable and validated at sprint end?"
            />
          </div>
          <div className="sf-field">
            <label className="sf-label">Git Strategy Override (optional)</label>
            <select className="sf-select" value={gitStrategy} onChange={(e) => setGitStrategy(e.target.value)}>
              <option value="">Inherit from Project Settings</option>
              <option value="current_branch">current_branch</option>
              <option value="feature_branch">feature_branch</option>
              <option value="git_worktree">git_worktree</option>
            </select>
          </div>
          <div className="sf-grid-2">
            <div className="sf-field">
              <label className="sf-label">Start Date</label>
              <input className="sf-input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div className="sf-field">
              <label className="sf-label">End Date</label>
              <input className="sf-input" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>
        </div>
        <div className="sf-modal-foot">
          <div />
          <div className="sf-row">
            <button className="sf-btn sm" onClick={onClose}>
              Cancel
            </button>
            <button
              className="sf-btn primary sm"
              disabled={!name.trim()}
              onClick={() =>
                onCreate({
                  name: name.trim(),
                  goal: goal.trim(),
                  gitStrategy: gitStrategy ? (gitStrategy as GitStrategy) : undefined,
                  startDate: startDate || undefined,
                  endDate: endDate || undefined,
                })
              }
            >
              Create Sprint
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const CreateStoryModal: React.FC<{
  epics: Epic[];
  sprints: Sprint[];
  stories: Story[];
  repoConfig?: ProjectConfig;
  defaultEpicId?: string;
  defaultSprintId?: string;
  onClose: () => void;
  onCreate: (args: {
    title: string;
    description: string;
    epicId?: string;
    sprintId?: string;
    status: StoryStatus;
    priority: Priority;
    model: StoryModelSetting;
    thinkingLevel: StoryThinkingLevel;
    planningStrategy: StoryPlanningStrategy;
    developmentStrategy: StoryDevelopmentStrategy;
    ambiguityStrategy: StoryAmbiguityStrategy;
    dependsOn?: string[];
    acceptanceCriteria: string[];
  }) => Promise<void>;
}> = ({ epics, sprints, stories, repoConfig, defaultEpicId, defaultSprintId, onClose, onCreate }) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [epicId, setEpicId] = useState(defaultEpicId ?? '');
  const [sprintId, setSprintId] = useState(defaultSprintId ?? '');
  const [status, setStatus] = useState<StoryStatus>('draft');
  const [priority, setPriority] = useState<Priority>('medium');
  const [model, setModel] = useState<StoryModelSetting>('repo_default');
  const [thinkingLevel, setThinkingLevel] = useState<StoryThinkingLevel>('repo_default');
  const [planningStrategy, setPlanningStrategy] = useState<StoryPlanningStrategy>('repo_default');
  const [developmentStrategy, setDevelopmentStrategy] = useState<StoryDevelopmentStrategy>('repo_default');
  const [ambiguityStrategy, setAmbiguityStrategy] = useState<StoryAmbiguityStrategy>('repo_default');
  const [criteriaText, setCriteriaText] = useState('');
  const [dependsOn, setDependsOn] = useState<string[]>([]);

  return (
    <div className="sf-backdrop center" onClick={onClose}>
      <div className="sf-modal" onClick={(e) => e.stopPropagation()}>
        <div className="sf-modal-head">
          <strong>New User Story</strong>
          <button className="sf-btn ghost sm" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="sf-modal-body">
          <div className="sf-field">
            <label className="sf-label">Story Title</label>
            <input
              className="sf-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Add keyboard shortcut for toggling HUD"
            />
          </div>
          <div className="sf-grid-2">
            <div className="sf-field">
              <label className="sf-label">Epic</label>
              <select className="sf-select" value={epicId} onChange={(e) => setEpicId(e.target.value)}>
                <option value="">(None)</option>
                {epics.map((ep) => (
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
                {sprints.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.id}: {sp.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="sf-grid-2">
            <div className="sf-field">
              <label className="sf-label">Initial Status</label>
              <select className="sf-select" value={status} onChange={(e) => setStatus(e.target.value as StoryStatus)}>
                <option value="draft">draft</option>
                <option value="ready">ready</option>
                <option value="queued">queued</option>
              </select>
            </div>
            <div className="sf-field">
              <label className="sf-label">Priority</label>
              <select className="sf-select" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                <option value="low">low</option>
                <option value="medium">medium</option>
                <option value="high">high</option>
                <option value="critical">critical</option>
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
            {model === 'repo_default' && repoConfig && (
              <div className="sf-field-hint">Repo default: {formatModelLabel(repoConfig.model)}</div>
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
            {thinkingLevel === 'repo_default' && repoConfig && (
              <div className="sf-field-hint">Repo default: {formatThinkingLabel(repoConfig.thinkingLevel)}</div>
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
            {planningStrategy === 'repo_default' && repoConfig && (
              <div className="sf-field-hint">
                Repo default: {formatPlanningStrategyLabel(repoConfig.planningStrategy)}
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
            {developmentStrategy === 'repo_default' && repoConfig && (
              <div className="sf-field-hint">
                Repo default: {formatDevelopmentStrategyLabel(repoConfig.developmentStrategy)}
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
            {ambiguityStrategy === 'repo_default' && repoConfig && (
              <div className="sf-field-hint">
                Repo default: {formatAmbiguityStrategyLabel(repoConfig.ambiguityStrategy)}
              </div>
            )}
          </div>
          <div className="sf-field">
            <label className="sf-label">Description</label>
            <textarea
              className="sf-textarea"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="User story context and implementation scope..."
            />
          </div>
          <div className="sf-field">
            <label className="sf-label">Acceptance Criteria (one per line)</label>
            <textarea
              className="sf-textarea"
              rows={3}
              value={criteriaText}
              onChange={(e) => setCriteriaText(e.target.value)}
              placeholder="Criterion 1&#10;Criterion 2"
            />
          </div>
          <DependsOnSection
            dependsOn={dependsOn}
            allStories={stories}
            onAdd={(depId) => setDependsOn((prev) => (prev.includes(depId) ? prev : [...prev, depId]))}
            onRemove={(depId) => setDependsOn((prev) => prev.filter((id) => id !== depId))}
          />
        </div>
        <div className="sf-modal-foot">
          <div />
          <div className="sf-row">
            <button className="sf-btn sm" onClick={onClose}>
              Cancel
            </button>
            <button
              className="sf-btn primary sm"
              disabled={!title.trim()}
              onClick={() =>
                onCreate({
                  title: title.trim(),
                  description: description.trim(),
                  epicId: epicId || undefined,
                  sprintId: sprintId || undefined,
                  status,
                  priority,
                  model,
                  thinkingLevel,
                  planningStrategy,
                  developmentStrategy,
                  ambiguityStrategy,
                  dependsOn: dependsOn.length > 0 ? dependsOn : undefined,
                  acceptanceCriteria: criteriaText
                    .split(/\r?\n/)
                    .map((l) => l.trim())
                    .filter(Boolean),
                })
              }
            >
              Create Story
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const EditEpicModal: React.FC<{
  epic: Epic;
  workspacePath?: string;
  busy?: boolean;
  onClose: () => void;
  onSave: (patch: {
    id: string;
    title: string;
    status: EpicStatus;
    priority: Priority;
    description: string;
    goals: string[];
  }) => Promise<void>;
  onOpenFile: (filePath: string) => Promise<void>;
  onAddArtifactFiles: (epicId: string, files: File[]) => Promise<void>;
  onRemoveArtifact: (epicId: string, artifactId: string) => Promise<void>;
}> = ({
  epic,
  workspacePath,
  busy = false,
  onClose,
  onSave,
  onOpenFile,
  onAddArtifactFiles,
  onRemoveArtifact,
}) => {
  const [title, setTitle] = useState(epic.title);
  const [status, setStatus] = useState<EpicStatus>(epic.status);
  const [priority, setPriority] = useState<Priority>(epic.priority);
  const [description, setDescription] = useState(epic.description);
  const [goalsText, setGoalsText] = useState(epic.goals.join('\n'));
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const artifacts = epic.artifacts ?? [];

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;
    await onAddArtifactFiles(epic.id, files);
  };

  return (
    <div className="sf-backdrop center" onClick={onClose}>
      <div className="sf-modal wide" onClick={(e) => e.stopPropagation()}>
        <div className="sf-modal-head">
          <strong>Edit Epic — {epic.id}</strong>
          <button className="sf-btn ghost sm" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="sf-modal-body">
          <div className="sf-field">
            <label className="sf-label">Epic Title</label>
            <input
              className="sf-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Epic title"
            />
          </div>
          <div className="sf-grid-2">
            <div className="sf-field">
              <label className="sf-label">Status</label>
              <select
                className="sf-select"
                value={status}
                onChange={(e) => setStatus(e.target.value as EpicStatus)}
              >
                <option value="planning">planning</option>
                <option value="active">active</option>
                <option value="completed">completed</option>
                <option value="archived">archived</option>
              </select>
            </div>
            <div className="sf-field">
              <label className="sf-label">Priority</label>
              <select
                className="sf-select"
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
              >
                <option value="low">low</option>
                <option value="medium">medium</option>
                <option value="high">high</option>
                <option value="critical">critical</option>
              </select>
            </div>
          </div>
          <div className="sf-field">
            <label className="sf-label">Description</label>
            <textarea
              className="sf-textarea"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="High-level vision, user value, and constraints..."
            />
          </div>
          <div className="sf-field">
            <label className="sf-label">Goals (one per line)</label>
            <textarea
              className="sf-textarea"
              rows={3}
              value={goalsText}
              onChange={(e) => setGoalsText(e.target.value)}
              placeholder="Goal 1&#10;Goal 2"
            />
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
                  + Attach File
                </button>
              </div>
            </div>
            {artifacts.length === 0 ? (
              <div
                className="sf-muted"
                style={{
                  fontSize: 11.5,
                  padding: '6px 8px',
                  border: '1px dashed var(--sf-border-2)',
                  borderRadius: 6,
                }}
              >
                No reference artifacts attached yet. Attach specs, wireframes, diagrams, or notes.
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
                          onClick={() => void onOpenFile(resolveArtifactPath(workspacePath, art.filePath))}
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
                      onClick={() => void onRemoveArtifact(epic.id, art.id)}
                    >
                      Remove
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
        <div className="sf-modal-foot">
          <div />
          <div className="sf-row">
            <button className="sf-btn sm" disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button
              className="sf-btn primary sm"
              disabled={busy || !title.trim()}
              onClick={() =>
                void onSave({
                  id: epic.id,
                  title: title.trim(),
                  status,
                  priority,
                  description: description.trim(),
                  goals: goalsText
                    .split(/\r?\n/)
                    .map((g) => g.trim())
                    .filter(Boolean),
                })
              }
            >
              Save Changes
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const GenerateEpicStoriesModal: React.FC<{
  epic: Epic;
  sprints: Sprint[];
  repoConfig?: ProjectConfig;
  busy?: boolean;
  onClose: () => void;
  onGenerate: (options: {
    initialStatus: 'draft' | 'ready';
    sprintId?: string;
    dispatchTarget: ExecutionMode;
    runSelfAudit: boolean;
  }) => Promise<void>;
}> = ({ epic, sprints, repoConfig, busy = false, onClose, onGenerate }) => {
  const [initialStatus, setInitialStatus] = useState<'draft' | 'ready'>('draft');
  const [sprintId, setSprintId] = useState('');
  const [dispatchTarget, setDispatchTarget] = useState<ExecutionMode>('current_chat');
  const [runSelfAudit, setRunSelfAudit] = useState(true);
  const artifacts = epic.artifacts ?? [];

  return (
    <div className="sf-backdrop center" onClick={onClose}>
      <div className="sf-modal" onClick={(e) => e.stopPropagation()}>
        <div className="sf-modal-head">
          <strong>Generate Stories — {epic.id}</strong>
          <button className="sf-btn ghost sm" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="sf-modal-body">
          <div className="sf-epic-summary-box">
            <div style={{ fontWeight: 600, marginBottom: 4 }}>{epic.title}</div>
            <div className="sf-muted" style={{ fontSize: 11.5 }}>
              Goals: {epic.goals.length} • Attached Artifacts: {artifacts.length}
            </div>
            {artifacts.length > 0 && (
              <div className="sf-muted" style={{ fontSize: 11, marginTop: 4 }}>
                {artifacts.map((a) => `📎 ${a.name}`).join('  •  ')}
              </div>
            )}
          </div>

          <div className="sf-field">
            <label className="sf-label">Initial Story Status</label>
            <select
              className="sf-select"
              value={initialStatus}
              onChange={(e) => setInitialStatus(e.target.value as 'draft' | 'ready')}
            >
              <option value="draft">draft (recommended for review)</option>
              <option value="ready">ready</option>
            </select>
          </div>

          <div className="sf-field">
            <label className="sf-label">Target Sprint</label>
            <select
              className="sf-select"
              value={sprintId}
              onChange={(e) => setSprintId(e.target.value)}
            >
              <option value="">(Backlog / None)</option>
              {sprints.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {sp.id}: {sp.name}
                </option>
              ))}
            </select>
          </div>

          <div className="sf-field">
            <label className="sf-label">Dispatch Target</label>
            <select
              className="sf-select"
              value={dispatchTarget}
              onChange={(e) => setDispatchTarget(e.target.value as ExecutionMode)}
            >
              <option value="current_chat">Current Chat</option>
              <option value="background_chat">Background Chat</option>
            </select>
          </div>

          <div className="sf-field">
            <label className="sf-checkbox-row">
              <input
                type="checkbox"
                checked={runSelfAudit}
                onChange={(e) => setRunSelfAudit(e.target.checked)}
              />
              <span>Run completeness &amp; dependency-ordering self-audit before creating stories</span>
            </label>
          </div>

          <div className="sf-field-hint">
            Uses Repo Model ({formatModelLabel(repoConfig?.model ?? 'conversation_default')}) &amp; Thinking Level (
            {formatThinkingLabel(repoConfig?.thinkingLevel ?? 'conversation_default')}). Generated User Stories are
            created for developer review and will not be auto-executed.
          </div>
        </div>
        <div className="sf-modal-foot">
          <div />
          <div className="sf-row">
            <button className="sf-btn sm" disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button
              className="sf-btn primary sm"
              disabled={busy}
              onClick={() =>
                void onGenerate({
                  initialStatus,
                  sprintId: sprintId || undefined,
                  dispatchTarget,
                  runSelfAudit,
                })
              }
            >
              ⚡ Generate Stories
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
