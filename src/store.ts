import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import {
  canProcessStory,
  detectDependencyCycle,
  formatUnmetDependenciesMessage,
  normalizeDependsOn,
} from './dependencies.js';
import { inspectGit } from './git.js';
import {
  isRepoModelSetting,
  isRepoThinkingLevel,
  isStoryModelSetting,
  isStoryThinkingLevel,
  resolveStoryModelConfig,
} from './models.js';
import {
  DEFAULT_REPO_AMBIGUITY_STRATEGY,
  DEFAULT_REPO_DEVELOPMENT_STRATEGY,
  DEFAULT_REPO_PLANNING_STRATEGY,
  DEFAULT_STORY_AMBIGUITY_STRATEGY,
  DEFAULT_STORY_DEVELOPMENT_STRATEGY,
  DEFAULT_STORY_PLANNING_STRATEGY,
  isAmbiguityStrategy,
  isDevelopmentStrategy,
  isPlanningStrategy,
  isStoryAmbiguityStrategy,
  isStoryDevelopmentStrategy,
  isStoryPlanningStrategy,
  resolveStoryPipelineStrategies,
} from './strategies.js';
import type {
  AcceptanceCriterion,
  AmbiguityStrategy,
  ArtifactKind,
  BoardState,
  CriterionVerdict,
  DailyProgressReport,
  DailyProgressStoryEntry,
  DevelopmentStrategy,
  Epic,
  EpicStatus,
  ExecutionMode,
  ExecutionRun,
  ExecutionRunKind,
  GitStrategy,
  PipelineStage,
  PlanningStrategy,
  Priority,
  ProjectConfig,
  RepoModelSetting,
  RepoThinkingLevel,
  ResolvedStoryModelConfig,
  ResolvedStoryPipelineStrategies,
  RunSummary,
  Sprint,
  SprintStatus,
  Story,
  StoryAmbiguityStrategy,
  StoryArtifact,
  StoryDecision,
  StoryDecisionInput,
  StoryDecisionSource,
  StoryDevelopmentStrategy,
  StoryModelSetting,
  StoryPlanningStrategy,
  StoryStatus,
  StoryThinkingLevel,
  UnmetDependency,
  ValidationCheckResult,
  WorkspaceEntry,
  WorkspaceRegistry,
} from './types.js';

const BACKLOG_DIR = '.backlog';

function nowIso(): string {
  return new Date().toISOString();
}

function padId(prefix: string, num: number): string {
  return `${prefix}-${String(num).padStart(3, '0')}`;
}

function normalizePath(p: string): string {
  return path.resolve(p);
}

function normalizeRecipients(input?: string[]): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

function sanitizeFilename(name: string): string {
  const base = path.basename(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return base || 'artifact.txt';
}

function parseArtifacts(raw: unknown, fallbackTimestamp: string): StoryArtifact[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((a) => a && typeof a === 'object')
    .map((a, idx) => {
      const obj = a as Record<string, unknown>;
      const fp = String(obj.filePath ?? '');
      return {
        id: String(obj.id ?? `ART-${idx + 1}`),
        name: String(obj.name ?? (fp ? path.basename(fp) : `Artifact ${idx + 1}`)),
        filePath: fp,
        kind: obj.kind ? (String(obj.kind) as ArtifactKind) : undefined,
        generated: obj.generated !== undefined ? Boolean(obj.generated) : undefined,
        addedAt: String(obj.addedAt ?? fallbackTimestamp),
      };
    })
    .filter((a) => Boolean(a.filePath));
}

function normalizeDecisionKey(question: string, decision: string): string {
  return `${question.trim().toLowerCase()}\u0000${decision.trim().toLowerCase()}`;
}

function validateDecisionInputs(inputs: StoryDecisionInput[]): void {
  for (const item of inputs) {
    const q = String(item?.question ?? '').trim();
    const d = String(item?.decision ?? '').trim();
    if (!q) {
      throw new Error('Decision question must not be empty.');
    }
    if (!d) {
      throw new Error('Decision text must not be empty.');
    }
  }
}

function sanitizeDecisionForYaml(d: StoryDecision): StoryDecision {
  const out: StoryDecision = {
    id: d.id,
    question: d.question,
    decision: d.decision,
    source: d.source,
    decidedAt: d.decidedAt,
  };
  if (d.actor && d.actor.trim()) out.actor = d.actor.trim();
  if (d.stage && d.stage.trim()) out.stage = d.stage.trim();
  if (d.rationale && d.rationale.trim()) out.rationale = d.rationale.trim();
  return out;
}

function parseDecisionsMade(raw: unknown, fallbackTimestamp: string): StoryDecision[] {
  if (!Array.isArray(raw)) return [];
  const parsed: StoryDecision[] = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const question = String(obj.question ?? '').trim();
    const decision = String(obj.decision ?? '').trim();
    if (!question || !decision) return;
    const actor = obj.actor !== undefined && obj.actor !== null ? String(obj.actor).trim() : '';
    const stage = obj.stage !== undefined && obj.stage !== null ? String(obj.stage).trim() : '';
    const rationale = obj.rationale !== undefined && obj.rationale !== null ? String(obj.rationale).trim() : '';
    const rawDecidedAt =
      obj.decidedAt instanceof Date
        ? obj.decidedAt.toISOString()
        : obj.decidedAt !== undefined && obj.decidedAt !== null
          ? String(obj.decidedAt).trim()
          : '';
    const decidedAt = rawDecidedAt || fallbackTimestamp;
    const source: StoryDecisionSource = obj.source === 'joint' ? 'joint' : 'unilateral';
    const rawId = obj.id !== undefined && obj.id !== null ? String(obj.id).trim() : '';
    const id = rawId || `DEC-${idx + 1}`;
    const entry: StoryDecision = {
      id,
      question,
      decision,
      source,
      decidedAt,
    };
    if (actor) entry.actor = actor;
    if (stage) entry.stage = stage;
    if (rationale) entry.rationale = rationale;
    parsed.push(entry);
  });
  return parsed;
}

type ArtifactAttachInput = {
  name?: string;
  fileName?: string;
  sourcePath?: string;
  contentText?: string;
  contentBase64?: string;
  kind?: ArtifactKind;
  generated?: boolean;
  copyToBacklog?: boolean;
};

function formatDateInTimeZone(date: Date, timeZone?: string): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    ...(timeZone ? { timeZone } : {}),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

function getYesterdayDateString(now = new Date(), timeZone?: string): string {
  const today = formatDateInTimeZone(now, timeZone);
  const [y, m, d] = today.split('-').map((n) => Number.parseInt(n, 10));
  const yesterdayUtc = new Date(Date.UTC(y, m - 1, d - 1));
  const yy = String(yesterdayUtc.getUTCFullYear()).padStart(4, '0');
  const mm = String(yesterdayUtc.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(yesterdayUtc.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildDailyProgressHtml(
  projectName: string,
  date: string,
  stories: DailyProgressStoryEntry[]
): string {
  const rowsHtml = stories
    .map(
      (s, idx) => `
      <tr style="background-color:${idx % 2 === 0 ? '#ffffff' : '#f8fafc'};">
        <td style="padding:10px 12px;border:1px solid #d0d7de;font-weight:600;color:#1f2328;">${escapeHtml(s.title)} <span style="color:#656d76;font-weight:400;font-size:12px;">(${escapeHtml(s.id)})</span></td>
        <td style="padding:10px 12px;border:1px solid #d0d7de;color:#1f2328;">${escapeHtml(s.epic)}</td>
        <td style="padding:10px 12px;border:1px solid #d0d7de;color:#1f2328;">${escapeHtml(s.sprint)}</td>
        <td style="padding:10px 12px;border:1px solid #d0d7de;text-transform:capitalize;color:#1f2328;">${escapeHtml(s.priority)}</td>
        <td style="padding:10px 12px;border:1px solid #d0d7de;text-transform:capitalize;color:#1a7f37;font-weight:600;">${escapeHtml(s.status)}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html>
<body style="margin:0;padding:20px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f2328;background-color:#ffffff;">
  <h2 style="margin:0 0 6px 0;font-size:20px;color:#1f2328;">Daily Sprint Progress — ${escapeHtml(projectName)}</h2>
  <p style="margin:0 0 16px 0;font-size:14px;color:#656d76;">User Stories completed on <strong>${escapeHtml(date)}</strong> (${stories.length} total)</p>
  <table style="border-collapse:collapse;width:100%;max-width:860px;font-size:14px;border:1px solid #d0d7de;">
    <thead>
      <tr style="background-color:#f0f3f6;">
        <th style="text-align:left;padding:10px 12px;border:1px solid #d0d7de;color:#1f2328;">User Story</th>
        <th style="text-align:left;padding:10px 12px;border:1px solid #d0d7de;color:#1f2328;">Epic</th>
        <th style="text-align:left;padding:10px 12px;border:1px solid #d0d7de;color:#1f2328;">Sprint</th>
        <th style="text-align:left;padding:10px 12px;border:1px solid #d0d7de;color:#1f2328;">Priority</th>
        <th style="text-align:left;padding:10px 12px;border:1px solid #d0d7de;color:#1f2328;">Status</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}
    </tbody>
  </table>
  <p style="margin:16px 0 0 0;font-size:12px;color:#656d76;">Generated automatically by SprintForge.</p>
</body>
</html>
`;
}

function buildDailyProgressMarkdown(stories: DailyProgressStoryEntry[]): string {
  if (stories.length === 0) return '(No user stories completed)';
  const esc = (s: string) => s.replace(/\|/g, '\\|');
  const lines = [
    '| User Story | Epic | Sprint | Priority | Status |',
    '| --- | --- | --- | --- | --- |',
    ...stories.map(
      (s) => `| ${esc(s.title)} (${esc(s.id)}) | ${esc(s.epic)} | ${esc(s.sprint)} | ${esc(s.priority)} | ${esc(s.status)} |`
    ),
  ];
  return lines.join('\n');
}

function parseMarkdownFrontmatter<T extends Record<string, unknown>>(
  raw: string
): { data: T; body: string } {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { data: {} as T, body: raw.trim() };
  }
  const parsed = (yaml.load(match[1]) as T | undefined) ?? ({} as T);
  return { data: parsed, body: match[2].trim() };
}

function serializeMarkdownFrontmatter(data: Record<string, unknown>, body: string): string {
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) {
      cleaned[k] = v;
    }
  }
  const frontmatter = yaml.dump(cleaned, {
    lineWidth: 120,
    noRefs: true,
    sortKeys: false,
  });
  const trimmedBody = body.trim();
  return `---\n${frontmatter}---\n\n${trimmedBody ? `${trimmedBody}\n` : ''}`;
}

export class BacklogStore {
  private readonly dataDir: string;
  private readonly registryPath: string;

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir);
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.registryPath = path.join(this.dataDir, 'registry.json');
  }

  // ------ Workspace Registry ------

  readRegistry(): WorkspaceRegistry {
    if (!fs.existsSync(this.registryPath)) {
      return { workspaces: [] };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.registryPath, 'utf8')) as WorkspaceRegistry;
      return {
        activeWorkspace: parsed.activeWorkspace,
        workspaces: Array.isArray(parsed.workspaces) ? parsed.workspaces : [],
      };
    } catch {
      return { workspaces: [] };
    }
  }

  private writeRegistry(registry: WorkspaceRegistry): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.writeFileSync(this.registryPath, JSON.stringify(registry, null, 2) + '\n', 'utf8');
  }

  resolveWorkspace(explicitPath?: string): string | undefined {
    if (explicitPath && explicitPath.trim()) {
      return normalizePath(explicitPath.trim());
    }
    const reg = this.readRegistry();
    return reg.activeWorkspace;
  }

  registerWorkspace(workspacePath: string, setActive = true, customName?: string): WorkspaceEntry {
    const resolved = normalizePath(workspacePath);
    const reg = this.readRegistry();
    const existingIdx = reg.workspaces.findIndex((w) => w.path.toLowerCase() === resolved.toLowerCase());
    let resolvedName = customName?.trim();
    if (!resolvedName && this.isInitialized(resolved)) {
      try {
        resolvedName = this.readConfig(resolved).projectName;
      } catch {
        // Fall back to existing name or folder basename
      }
    }
    if (!resolvedName && existingIdx >= 0) {
      resolvedName = reg.workspaces[existingIdx].name;
    }
    const entry: WorkspaceEntry = {
      path: resolved,
      name: resolvedName || path.basename(resolved) || resolved,
      lastOpenedAt: nowIso(),
    };
    if (existingIdx >= 0) {
      reg.workspaces[existingIdx] = entry;
    } else {
      reg.workspaces = [...reg.workspaces, entry].slice(-50);
    }
    if (setActive) {
      reg.activeWorkspace = resolved;
    }
    this.writeRegistry(reg);
    return entry;
  }

  updateWorkspaceEntry(
    originalPath: string,
    updates: {
      path?: string;
      name?: string;
      initIfMissing?: boolean;
      model?: RepoModelSetting;
      thinkingLevel?: RepoThinkingLevel;
      planningStrategy?: PlanningStrategy;
      developmentStrategy?: DevelopmentStrategy;
      ambiguityStrategy?: AmbiguityStrategy;
    }
  ): WorkspaceEntry {
    const origResolved = normalizePath(originalPath);
    const nextResolved = updates.path && updates.path.trim() ? normalizePath(updates.path.trim()) : origResolved;
    const reg = this.readRegistry();
    const idx = reg.workspaces.findIndex((w) => w.path.toLowerCase() === origResolved.toLowerCase());
    if (idx < 0) {
      throw new Error(`Repository is not registered in SprintForge: ${origResolved}`);
    }

    const pathChanged = nextResolved.toLowerCase() !== origResolved.toLowerCase();
    if (pathChanged) {
      if (!fs.existsSync(nextResolved)) {
        throw new Error(`Repository directory does not exist: ${nextResolved}`);
      }
      const duplicate = reg.workspaces.some(
        (w, i) => i !== idx && w.path.toLowerCase() === nextResolved.toLowerCase()
      );
      if (duplicate) {
        throw new Error(`Repository is already registered: ${nextResolved}`);
      }
    }

    const trimmedName = updates.name?.trim();
    let finalName = trimmedName || reg.workspaces[idx].name || path.basename(nextResolved) || nextResolved;

    if (fs.existsSync(nextResolved)) {
      if (this.isInitialized(nextResolved)) {
        const hasConfigUpdates =
          Boolean(trimmedName) ||
          updates.model !== undefined ||
          updates.thinkingLevel !== undefined ||
          updates.planningStrategy !== undefined ||
          updates.developmentStrategy !== undefined ||
          updates.ambiguityStrategy !== undefined;
        if (hasConfigUpdates) {
          const cfg = this.readConfig(nextResolved);
          if (trimmedName) {
            cfg.projectName = trimmedName;
          } else if (pathChanged) {
            finalName = cfg.projectName || finalName;
          }
          if (updates.model !== undefined) {
            cfg.model = updates.model;
          }
          if (updates.thinkingLevel !== undefined) {
            cfg.thinkingLevel = updates.thinkingLevel;
          }
          if (updates.planningStrategy !== undefined) {
            cfg.planningStrategy = updates.planningStrategy;
          }
          if (updates.developmentStrategy !== undefined) {
            cfg.developmentStrategy = updates.developmentStrategy;
          }
          if (updates.ambiguityStrategy !== undefined) {
            cfg.ambiguityStrategy = updates.ambiguityStrategy;
          }
          this.writeConfig(nextResolved, cfg);
        } else if (pathChanged) {
          try {
            finalName = this.readConfig(nextResolved).projectName || finalName;
          } catch {
            // Keep existing display name
          }
        }
      } else if (updates.initIfMissing) {
        const cfg = this.ensureBacklogInitialized(nextResolved, {
          projectName: trimmedName || undefined,
          model: updates.model,
          thinkingLevel: updates.thinkingLevel,
          planningStrategy: updates.planningStrategy,
          developmentStrategy: updates.developmentStrategy,
          ambiguityStrategy: updates.ambiguityStrategy,
        });
        finalName = cfg.projectName;
      }
    }

    const updated: WorkspaceEntry = {
      path: nextResolved,
      name: finalName,
      lastOpenedAt: nowIso(),
    };
    reg.workspaces[idx] = updated;

    if (reg.activeWorkspace && reg.activeWorkspace.toLowerCase() === origResolved.toLowerCase()) {
      reg.activeWorkspace = nextResolved;
    }

    this.writeRegistry(reg);
    return updated;
  }

  listEnrichedWorkspaces(): WorkspaceEntry[] {
    const reg = this.readRegistry();
    return reg.workspaces.map((w) => {
      const exists = fs.existsSync(w.path);
      const initialized = exists && this.isInitialized(w.path);
      let name = w.name;
      let model: RepoModelSetting = 'conversation_default';
      let thinkingLevel: RepoThinkingLevel = 'conversation_default';
      let planningStrategy: PlanningStrategy = DEFAULT_REPO_PLANNING_STRATEGY;
      let developmentStrategy: DevelopmentStrategy = DEFAULT_REPO_DEVELOPMENT_STRATEGY;
      let ambiguityStrategy: AmbiguityStrategy = DEFAULT_REPO_AMBIGUITY_STRATEGY;
      if (initialized) {
        try {
          const cfg = this.readConfig(w.path);
          if (cfg.projectName) name = cfg.projectName;
          model = cfg.model;
          thinkingLevel = cfg.thinkingLevel;
          planningStrategy = cfg.planningStrategy;
          developmentStrategy = cfg.developmentStrategy;
          ambiguityStrategy = cfg.ambiguityStrategy;
        } catch {
          // Keep registry display name and defaults
        }
      }
      return {
        ...w,
        name: name || path.basename(w.path) || w.path,
        exists,
        initialized,
        model,
        thinkingLevel,
        planningStrategy,
        developmentStrategy,
        ambiguityStrategy,
      };
    });
  }

  removeWorkspaceFromRegistry(workspacePath: string): WorkspaceRegistry {
    const resolved = normalizePath(workspacePath);
    const reg = this.readRegistry();
    reg.workspaces = reg.workspaces.filter((w) => w.path.toLowerCase() !== resolved.toLowerCase());
    if (reg.activeWorkspace && reg.activeWorkspace.toLowerCase() === resolved.toLowerCase()) {
      reg.activeWorkspace = reg.workspaces[0]?.path;
    }
    this.writeRegistry(reg);
    return reg;
  }

  // ------ Backlog Paths & Config ------

  private backlogRoot(workspacePath: string): string {
    return path.join(normalizePath(workspacePath), BACKLOG_DIR);
  }

  private configPath(workspacePath: string): string {
    return path.join(this.backlogRoot(workspacePath), 'config.json');
  }

  private epicsDir(workspacePath: string): string {
    return path.join(this.backlogRoot(workspacePath), 'epics');
  }

  private sprintsDir(workspacePath: string): string {
    return path.join(this.backlogRoot(workspacePath), 'sprints');
  }

  private storiesDir(workspacePath: string): string {
    return path.join(this.backlogRoot(workspacePath), 'stories');
  }

  private plansDir(workspacePath: string): string {
    return path.join(this.backlogRoot(workspacePath), 'plans');
  }

  private artifactsDir(workspacePath: string, entityId?: string): string {
    const base = path.join(this.backlogRoot(workspacePath), 'artifacts');
    return entityId ? path.join(base, entityId) : base;
  }

  private attachArtifactToEntity(
    resolvedWs: string,
    entityId: string,
    existingArtifacts: StoryArtifact[],
    input: ArtifactAttachInput
  ): { artifact: StoryArtifact; resolvedPath: string; artifacts: StoryArtifact[] } {
    const entityArtDir = this.artifactsDir(resolvedWs, entityId);

    const uniqueDestPath = (desiredName: string): string => {
      fs.mkdirSync(entityArtDir, { recursive: true });
      const clean = sanitizeFilename(desiredName);
      const ext = path.extname(clean);
      const stem = ext ? clean.slice(0, -ext.length) : clean;
      let candidate = path.join(entityArtDir, clean);
      let suffix = 2;
      while (fs.existsSync(candidate)) {
        candidate = path.join(entityArtDir, `${stem}-${suffix}${ext}`);
        suffix += 1;
      }
      return candidate;
    };

    let finalAbsPath: string;
    let displayName = input.name?.trim();

    if (input.contentBase64 !== undefined) {
      const targetName = input.fileName || input.name || 'artifact.bin';
      finalAbsPath = uniqueDestPath(targetName);
      fs.writeFileSync(finalAbsPath, Buffer.from(input.contentBase64, 'base64'));
      displayName = displayName || path.basename(targetName);
    } else if (input.contentText !== undefined) {
      const targetName = input.fileName || input.name || 'artifact.md';
      finalAbsPath = uniqueDestPath(targetName);
      fs.writeFileSync(finalAbsPath, input.contentText, 'utf8');
      displayName = displayName || path.basename(targetName);
    } else if (input.sourcePath && input.sourcePath.trim()) {
      const srcAbs = path.isAbsolute(input.sourcePath.trim())
        ? path.resolve(input.sourcePath.trim())
        : path.resolve(resolvedWs, input.sourcePath.trim());
      if (!fs.existsSync(srcAbs)) {
        throw new Error(`Artifact source file not found: ${srcAbs}`);
      }
      const relToWs = path.relative(resolvedWs, srcAbs);
      const isInsideWs = !relToWs.startsWith('..') && !path.isAbsolute(relToWs);
      const shouldCopy = input.copyToBacklog ?? !isInsideWs;
      if (shouldCopy) {
        finalAbsPath = uniqueDestPath(input.fileName || path.basename(srcAbs));
        fs.copyFileSync(srcAbs, finalAbsPath);
      } else {
        finalAbsPath = srcAbs;
      }
      displayName = displayName || path.basename(srcAbs);
    } else {
      throw new Error('Provide one of sourcePath, contentText, or contentBase64 when adding an artifact.');
    }

    const rel = path.relative(resolvedWs, finalAbsPath);
    const storedFilePath =
      !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.replace(/\\/g, '/') : finalAbsPath;

    // Avoid duplicate entry if exact same filePath is already attached
    const existingMatch = existingArtifacts.find(
      (a) => a.filePath.toLowerCase() === storedFilePath.toLowerCase()
    );
    if (existingMatch) {
      const updatedArtifact: StoryArtifact = {
        ...existingMatch,
        name: displayName || existingMatch.name,
        kind: input.kind ?? existingMatch.kind,
        generated: input.generated ?? existingMatch.generated,
        addedAt: nowIso(),
      };
      return {
        artifact: updatedArtifact,
        resolvedPath: finalAbsPath,
        artifacts: existingArtifacts.map((a) => (a.id === existingMatch.id ? updatedArtifact : a)),
      };
    }

    const maxNum = existingArtifacts.reduce((acc, a) => {
      const m = a.id.match(/^ART-(\d+)$/);
      return m ? Math.max(acc, Number.parseInt(m[1], 10)) : acc;
    }, 0);

    const artifact: StoryArtifact = {
      id: `ART-${maxNum + 1}`,
      name: displayName || path.basename(finalAbsPath),
      filePath: storedFilePath,
      kind: input.kind,
      generated: input.generated,
      addedAt: nowIso(),
    };

    return {
      artifact,
      resolvedPath: finalAbsPath,
      artifacts: [...existingArtifacts, artifact],
    };
  }

  private detachArtifactFromEntity(
    resolvedWs: string,
    entityId: string,
    existingArtifacts: StoryArtifact[],
    artifactId: string,
    deleteFile: boolean
  ): { removed: StoryArtifact; artifacts: StoryArtifact[]; cleanupManagedFile: () => void } {
    const target = existingArtifacts.find((a) => a.id === artifactId);
    if (!target) {
      throw new Error(`Artifact not found on ${entityId}: ${artifactId}`);
    }

    const artifacts = existingArtifacts.filter((a) => a.id !== artifactId);

    const cleanupManagedFile = (): void => {
      if (!deleteFile) return;
      const absPath = path.isAbsolute(target.filePath)
        ? path.resolve(target.filePath)
        : path.resolve(resolvedWs, target.filePath);
      const entityArtDir = path.resolve(this.artifactsDir(resolvedWs, entityId));
      const rel = path.relative(entityArtDir, absPath);
      const isManagedFile = !rel.startsWith('..') && !path.isAbsolute(rel);
      if (isManagedFile && fs.existsSync(absPath)) {
        try {
          fs.unlinkSync(absPath);
        } catch {
          // ignore file unlink failure
        }
      }
    };

    return { removed: target, artifacts, cleanupManagedFile };
  }

  private runsDir(workspacePath: string): string {
    return path.join(this.backlogRoot(workspacePath), 'runs');
  }

  private reportsDir(): string {
    return path.join(this.dataDir, 'reports');
  }

  isInitialized(workspacePath: string): boolean {
    return fs.existsSync(this.configPath(workspacePath));
  }

  private ensureBacklogInitialized(
    workspacePath: string,
    opts?: {
      projectName?: string;
      gitStrategy?: GitStrategy;
      defaultBaseBranch?: string;
      model?: RepoModelSetting;
      thinkingLevel?: RepoThinkingLevel;
      planningStrategy?: PlanningStrategy;
      developmentStrategy?: DevelopmentStrategy;
      ambiguityStrategy?: AmbiguityStrategy;
      buildCommand?: string;
      testCommand?: string;
      deployCommand?: string;
      versionFile?: string;
      tagPrefix?: string;
      maxReviewIterations?: number;
      dailyProgressReportRecipients?: string[];
    }
  ): ProjectConfig {
    const resolved = normalizePath(workspacePath);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Workspace directory does not exist: ${resolved}`);
    }

    fs.mkdirSync(this.epicsDir(resolved), { recursive: true });
    fs.mkdirSync(this.sprintsDir(resolved), { recursive: true });
    fs.mkdirSync(this.storiesDir(resolved), { recursive: true });
    fs.mkdirSync(this.plansDir(resolved), { recursive: true });
    fs.mkdirSync(this.runsDir(resolved), { recursive: true });

    let config: ProjectConfig;
    if (this.isInitialized(resolved)) {
      config = this.readConfig(resolved);
      if (opts?.projectName !== undefined) config.projectName = opts.projectName;
      if (opts?.gitStrategy !== undefined) config.gitStrategy = opts.gitStrategy;
      if (opts?.defaultBaseBranch !== undefined) config.defaultBaseBranch = opts.defaultBaseBranch || undefined;
      if (opts?.model !== undefined) config.model = opts.model;
      if (opts?.thinkingLevel !== undefined) config.thinkingLevel = opts.thinkingLevel;
      if (opts?.planningStrategy !== undefined) config.planningStrategy = opts.planningStrategy;
      if (opts?.developmentStrategy !== undefined) config.developmentStrategy = opts.developmentStrategy;
      if (opts?.ambiguityStrategy !== undefined) config.ambiguityStrategy = opts.ambiguityStrategy;
      if (opts?.buildCommand !== undefined) config.buildCommand = opts.buildCommand;
      if (opts?.testCommand !== undefined) config.testCommand = opts.testCommand;
      if (opts?.deployCommand !== undefined) config.deployCommand = opts.deployCommand;
      if (opts?.versionFile !== undefined) config.versionFile = opts.versionFile || undefined;
      if (opts?.tagPrefix !== undefined) config.tagPrefix = opts.tagPrefix;
      if (opts?.maxReviewIterations !== undefined) config.maxReviewIterations = opts.maxReviewIterations;
      if (opts?.dailyProgressReportRecipients !== undefined) {
        config.dailyProgressReportRecipients = normalizeRecipients(opts.dailyProgressReportRecipients);
      }
    } else {
      const gitInfo = inspectGit(resolved);
      config = {
        version: 1,
        projectName: opts?.projectName || path.basename(resolved),
        gitStrategy: opts?.gitStrategy || 'feature_branch',
        defaultBaseBranch: opts?.defaultBaseBranch || gitInfo.branch || 'main',
        model: opts?.model ?? 'conversation_default',
        thinkingLevel: opts?.thinkingLevel ?? 'conversation_default',
        planningStrategy: opts?.planningStrategy ?? DEFAULT_REPO_PLANNING_STRATEGY,
        developmentStrategy: opts?.developmentStrategy ?? DEFAULT_REPO_DEVELOPMENT_STRATEGY,
        ambiguityStrategy: opts?.ambiguityStrategy ?? DEFAULT_REPO_AMBIGUITY_STRATEGY,
        buildCommand: opts?.buildCommand ?? '',
        testCommand: opts?.testCommand ?? '',
        deployCommand: opts?.deployCommand ?? '',
        versionFile: opts?.versionFile || undefined,
        tagPrefix: opts?.tagPrefix ?? 'v',
        maxReviewIterations: opts?.maxReviewIterations ?? 3,
        dailyProgressReportRecipients: normalizeRecipients(opts?.dailyProgressReportRecipients),
        nextIds: { epic: 1, sprint: 1, story: 1, run: 1 },
      };
    }

    this.writeConfig(resolved, config);
    return config;
  }

  initWorkspace(
    workspacePath: string,
    opts?: {
      projectName?: string;
      gitStrategy?: GitStrategy;
      defaultBaseBranch?: string;
      model?: RepoModelSetting;
      thinkingLevel?: RepoThinkingLevel;
      planningStrategy?: PlanningStrategy;
      developmentStrategy?: DevelopmentStrategy;
      ambiguityStrategy?: AmbiguityStrategy;
      buildCommand?: string;
      testCommand?: string;
      deployCommand?: string;
      versionFile?: string;
      tagPrefix?: string;
      maxReviewIterations?: number;
      dailyProgressReportRecipients?: string[];
    }
  ): ProjectConfig {
    const resolved = normalizePath(workspacePath);
    const config = this.ensureBacklogInitialized(resolved, opts);
    this.registerWorkspace(resolved, true, config.projectName);
    return config;
  }

  readConfig(workspacePath: string): ProjectConfig {
    const cfgPath = this.configPath(workspacePath);
    if (!fs.existsSync(cfgPath)) {
      throw new Error(`Backlog not initialized in ${workspacePath}. Run init_or_select_workspace first.`);
    }
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<ProjectConfig>;
    return {
      version: raw.version ?? 1,
      projectName: raw.projectName || path.basename(normalizePath(workspacePath)),
      gitStrategy: raw.gitStrategy || 'feature_branch',
      defaultBaseBranch: raw.defaultBaseBranch,
      model: isRepoModelSetting(raw.model) ? raw.model : 'conversation_default',
      thinkingLevel: isRepoThinkingLevel(raw.thinkingLevel) ? raw.thinkingLevel : 'conversation_default',
      planningStrategy: isPlanningStrategy(raw.planningStrategy)
        ? raw.planningStrategy
        : DEFAULT_REPO_PLANNING_STRATEGY,
      developmentStrategy: isDevelopmentStrategy(raw.developmentStrategy)
        ? raw.developmentStrategy
        : DEFAULT_REPO_DEVELOPMENT_STRATEGY,
      ambiguityStrategy: isAmbiguityStrategy(raw.ambiguityStrategy)
        ? raw.ambiguityStrategy
        : DEFAULT_REPO_AMBIGUITY_STRATEGY,
      buildCommand: raw.buildCommand ?? '',
      testCommand: raw.testCommand ?? '',
      deployCommand: raw.deployCommand ?? '',
      versionFile: raw.versionFile,
      tagPrefix: raw.tagPrefix ?? 'v',
      maxReviewIterations: raw.maxReviewIterations ?? 3,
      dailyProgressReportRecipients: normalizeRecipients(raw.dailyProgressReportRecipients),
      nextIds: {
        epic: raw.nextIds?.epic ?? 1,
        sprint: raw.nextIds?.sprint ?? 1,
        story: raw.nextIds?.story ?? 1,
        run: raw.nextIds?.run ?? 1,
      },
    };
  }

  writeConfig(workspacePath: string, config: ProjectConfig): void {
    fs.mkdirSync(this.backlogRoot(workspacePath), { recursive: true });
    fs.writeFileSync(this.configPath(workspacePath), JSON.stringify(config, null, 2) + '\n', 'utf8');
  }

  updateConfig(
    workspacePath: string,
    patch: Partial<
      Pick<
        ProjectConfig,
        | 'projectName'
        | 'gitStrategy'
        | 'defaultBaseBranch'
        | 'model'
        | 'thinkingLevel'
        | 'planningStrategy'
        | 'developmentStrategy'
        | 'ambiguityStrategy'
        | 'buildCommand'
        | 'testCommand'
        | 'deployCommand'
        | 'versionFile'
        | 'tagPrefix'
        | 'maxReviewIterations'
        | 'dailyProgressReportRecipients'
      >
    >
  ): ProjectConfig {
    const cfg = this.readConfig(workspacePath);
    if (patch.projectName !== undefined) cfg.projectName = patch.projectName;
    if (patch.gitStrategy !== undefined) cfg.gitStrategy = patch.gitStrategy;
    if (patch.defaultBaseBranch !== undefined) cfg.defaultBaseBranch = patch.defaultBaseBranch || undefined;
    if (patch.model !== undefined) cfg.model = patch.model;
    if (patch.thinkingLevel !== undefined) cfg.thinkingLevel = patch.thinkingLevel;
    if (patch.planningStrategy !== undefined) cfg.planningStrategy = patch.planningStrategy;
    if (patch.developmentStrategy !== undefined) cfg.developmentStrategy = patch.developmentStrategy;
    if (patch.ambiguityStrategy !== undefined) cfg.ambiguityStrategy = patch.ambiguityStrategy;
    if (patch.buildCommand !== undefined) cfg.buildCommand = patch.buildCommand;
    if (patch.testCommand !== undefined) cfg.testCommand = patch.testCommand;
    if (patch.deployCommand !== undefined) cfg.deployCommand = patch.deployCommand;
    if (patch.versionFile !== undefined) cfg.versionFile = patch.versionFile || undefined;
    if (patch.tagPrefix !== undefined) cfg.tagPrefix = patch.tagPrefix;
    if (patch.maxReviewIterations !== undefined) cfg.maxReviewIterations = patch.maxReviewIterations;
    if (patch.dailyProgressReportRecipients !== undefined) {
      cfg.dailyProgressReportRecipients = normalizeRecipients(patch.dailyProgressReportRecipients);
    }
    this.writeConfig(workspacePath, cfg);
    if (patch.projectName !== undefined) {
      const resolved = normalizePath(workspacePath);
      const reg = this.readRegistry();
      const existing = reg.workspaces.find((w) => w.path.toLowerCase() === resolved.toLowerCase());
      if (existing) {
        existing.name = cfg.projectName;
        this.writeRegistry(reg);
      }
    }
    return cfg;
  }

  // ------ Epics ------

  listEpics(workspacePath: string): Epic[] {
    const dir = this.epicsDir(workspacePath);
    if (!fs.existsSync(dir)) return [];
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
    return files.map((file) => {
      const fullPath = path.join(dir, file);
      const { data, body } = parseMarkdownFrontmatter<Record<string, unknown>>(fs.readFileSync(fullPath, 'utf8'));
      const updatedAt = String(data.updatedAt ?? nowIso());
      return {
        id: String(data.id ?? path.basename(file, '.md')),
        title: String(data.title ?? 'Untitled Epic'),
        status: (data.status as EpicStatus) ?? 'planning',
        priority: (data.priority as Priority) ?? 'medium',
        description: body,
        goals: Array.isArray(data.goals) ? data.goals.map(String) : [],
        artifacts: parseArtifacts(data.artifacts, updatedAt),
        createdAt: String(data.createdAt ?? nowIso()),
        updatedAt,
        filePath: fullPath,
      };
    });
  }

  getEpic(workspacePath: string, id: string): Epic {
    const found = this.listEpics(workspacePath).find((e) => e.id === id);
    if (!found) throw new Error(`Epic not found: ${id}`);
    return found;
  }

  createEpic(
    workspacePath: string,
    input: {
      title: string;
      description?: string;
      status?: EpicStatus;
      priority?: Priority;
      goals?: string[];
      artifacts?: StoryArtifact[];
    }
  ): Epic {
    const cfg = this.readConfig(workspacePath);
    const id = padId('EPIC', cfg.nextIds.epic++);
    this.writeConfig(workspacePath, cfg);

    const ts = nowIso();
    const epic: Epic = {
      id,
      title: input.title.trim(),
      status: input.status ?? 'planning',
      priority: input.priority ?? 'medium',
      description: input.description?.trim() ?? '',
      goals: input.goals ?? [],
      artifacts: input.artifacts ?? [],
      createdAt: ts,
      updatedAt: ts,
    };
    return this.saveEpic(workspacePath, epic);
  }

  updateEpic(
    workspacePath: string,
    id: string,
    patch: Partial<Pick<Epic, 'title' | 'description' | 'status' | 'priority' | 'goals' | 'artifacts'>>
  ): Epic {
    const existing = this.getEpic(workspacePath, id);
    const updated: Epic = {
      ...existing,
      title: patch.title !== undefined ? patch.title.trim() : existing.title,
      description: patch.description !== undefined ? patch.description.trim() : existing.description,
      status: patch.status ?? existing.status,
      priority: patch.priority ?? existing.priority,
      goals: patch.goals ?? existing.goals,
      artifacts: patch.artifacts ?? existing.artifacts,
      updatedAt: nowIso(),
    };
    return this.saveEpic(workspacePath, updated);
  }

  deleteEpic(workspacePath: string, id: string): void {
    const filePath = path.join(this.epicsDir(workspacePath), `${id}.md`);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    const artDir = this.artifactsDir(workspacePath, id);
    if (fs.existsSync(artDir)) fs.rmSync(artDir, { recursive: true, force: true });
    for (const story of this.listStories(workspacePath)) {
      if (story.epicId === id) {
        this.saveStory(workspacePath, { ...story, epicId: undefined, updatedAt: nowIso() });
      }
    }
  }

  addEpicArtifact(
    workspacePath: string,
    epicId: string,
    input: ArtifactAttachInput
  ): { artifact: StoryArtifact; resolvedPath: string; epic: Epic } {
    const resolvedWs = normalizePath(workspacePath);
    const epic = this.getEpic(resolvedWs, epicId);
    const { artifact, resolvedPath, artifacts } = this.attachArtifactToEntity(
      resolvedWs,
      epic.id,
      epic.artifacts,
      input
    );
    const updatedEpic = this.updateEpic(resolvedWs, epic.id, { artifacts });
    return { artifact, resolvedPath, epic: updatedEpic };
  }

  removeEpicArtifact(
    workspacePath: string,
    epicId: string,
    artifactId: string,
    deleteFile = true
  ): { removed: StoryArtifact; epic: Epic } {
    const resolvedWs = normalizePath(workspacePath);
    const epic = this.getEpic(resolvedWs, epicId);
    const { removed, artifacts, cleanupManagedFile } = this.detachArtifactFromEntity(
      resolvedWs,
      epic.id,
      epic.artifacts,
      artifactId,
      deleteFile
    );
    const updatedEpic = this.updateEpic(resolvedWs, epic.id, { artifacts });
    cleanupManagedFile();
    return { removed, epic: updatedEpic };
  }

  private saveEpic(workspacePath: string, epic: Epic): Epic {
    fs.mkdirSync(this.epicsDir(workspacePath), { recursive: true });
    const filePath = path.join(this.epicsDir(workspacePath), `${epic.id}.md`);
    const content = serializeMarkdownFrontmatter(
      {
        id: epic.id,
        title: epic.title,
        status: epic.status,
        priority: epic.priority,
        goals: epic.goals,
        artifacts: epic.artifacts.length > 0 ? epic.artifacts : undefined,
        createdAt: epic.createdAt,
        updatedAt: epic.updatedAt,
      },
      epic.description
    );
    fs.writeFileSync(filePath, content, 'utf8');
    return { ...epic, filePath };
  }

  // ------ Sprints ------

  listSprints(workspacePath: string): Sprint[] {
    const dir = this.sprintsDir(workspacePath);
    if (!fs.existsSync(dir)) return [];
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
    return files.map((file) => {
      const fullPath = path.join(dir, file);
      const { data, body } = parseMarkdownFrontmatter<Record<string, unknown>>(fs.readFileSync(fullPath, 'utf8'));
      return {
        id: String(data.id ?? path.basename(file, '.md')),
        name: String(data.name ?? 'Untitled Sprint'),
        goal: String(data.goal ?? ''),
        status: (data.status as SprintStatus) ?? 'planning',
        gitStrategy: data.gitStrategy ? (String(data.gitStrategy) as GitStrategy) : undefined,
        startDate: data.startDate ? String(data.startDate) : undefined,
        endDate: data.endDate ? String(data.endDate) : undefined,
        notes: body,
        createdAt: String(data.createdAt ?? nowIso()),
        updatedAt: String(data.updatedAt ?? nowIso()),
        filePath: fullPath,
      };
    });
  }

  createSprint(
    workspacePath: string,
    input: {
      name: string;
      goal?: string;
      status?: SprintStatus;
      gitStrategy?: GitStrategy;
      startDate?: string;
      endDate?: string;
      notes?: string;
    }
  ): Sprint {
    const cfg = this.readConfig(workspacePath);
    const id = padId('SPRINT', cfg.nextIds.sprint++);
    this.writeConfig(workspacePath, cfg);

    const ts = nowIso();
    const sprint: Sprint = {
      id,
      name: input.name.trim(),
      goal: input.goal?.trim() ?? '',
      status: input.status ?? 'planning',
      gitStrategy: input.gitStrategy,
      startDate: input.startDate,
      endDate: input.endDate,
      notes: input.notes?.trim() ?? '',
      createdAt: ts,
      updatedAt: ts,
    };
    return this.saveSprint(workspacePath, sprint);
  }

  updateSprint(
    workspacePath: string,
    id: string,
    patch: Partial<Pick<Sprint, 'name' | 'goal' | 'status' | 'gitStrategy' | 'startDate' | 'endDate' | 'notes'>> & {
      clearGitStrategy?: boolean;
    }
  ): Sprint {
    const existing = this.listSprints(workspacePath).find((s) => s.id === id);
    if (!existing) throw new Error(`Sprint not found: ${id}`);
    const updated: Sprint = {
      ...existing,
      name: patch.name !== undefined ? patch.name.trim() : existing.name,
      goal: patch.goal !== undefined ? patch.goal.trim() : existing.goal,
      status: patch.status ?? existing.status,
      gitStrategy: patch.clearGitStrategy ? undefined : (patch.gitStrategy ?? existing.gitStrategy),
      startDate: patch.startDate !== undefined ? patch.startDate || undefined : existing.startDate,
      endDate: patch.endDate !== undefined ? patch.endDate || undefined : existing.endDate,
      notes: patch.notes !== undefined ? patch.notes.trim() : existing.notes,
      updatedAt: nowIso(),
    };
    return this.saveSprint(workspacePath, updated);
  }

  deleteSprint(workspacePath: string, id: string): void {
    const filePath = path.join(this.sprintsDir(workspacePath), `${id}.md`);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    for (const story of this.listStories(workspacePath)) {
      if (story.sprintId === id) {
        this.saveStory(workspacePath, { ...story, sprintId: undefined, updatedAt: nowIso() });
      }
    }
  }

  private saveSprint(workspacePath: string, sprint: Sprint): Sprint {
    fs.mkdirSync(this.sprintsDir(workspacePath), { recursive: true });
    const filePath = path.join(this.sprintsDir(workspacePath), `${sprint.id}.md`);
    const content = serializeMarkdownFrontmatter(
      {
        id: sprint.id,
        name: sprint.name,
        goal: sprint.goal,
        status: sprint.status,
        gitStrategy: sprint.gitStrategy,
        startDate: sprint.startDate,
        endDate: sprint.endDate,
        createdAt: sprint.createdAt,
        updatedAt: sprint.updatedAt,
      },
      sprint.notes
    );
    fs.writeFileSync(filePath, content, 'utf8');
    return { ...sprint, filePath };
  }

  // ------ Stories & Execution Plans ------

  listStories(workspacePath: string): Story[] {
    const dir = this.storiesDir(workspacePath);
    if (!fs.existsSync(dir)) return [];
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
    return files.map((file) => {
      const fullPath = path.join(dir, file);
      const { data, body } = parseMarkdownFrontmatter<Record<string, unknown>>(fs.readFileSync(fullPath, 'utf8'));
      const criteriaRaw = Array.isArray(data.acceptanceCriteria) ? data.acceptanceCriteria : [];
      const acceptanceCriteria: AcceptanceCriterion[] = criteriaRaw.map((c, idx) => {
        if (typeof c === 'string') {
          return { id: `AC-${idx + 1}`, text: c, met: false };
        }
        const obj = c as Record<string, unknown>;
        return {
          id: String(obj.id ?? `AC-${idx + 1}`),
          text: String(obj.text ?? ''),
          met: Boolean(obj.met),
          evidence: obj.evidence ? String(obj.evidence) : undefined,
        };
      });
      const fallbackTs =
        data.updatedAt instanceof Date ? data.updatedAt.toISOString() : String(data.updatedAt ?? nowIso());
      const artifacts = parseArtifacts(data.artifacts, fallbackTs);
      const decisionsMade = parseDecisionsMade(data.decisionsMade, fallbackTs);
      return {
        id: String(data.id ?? path.basename(file, '.md')),
        title: String(data.title ?? 'Untitled Story'),
        description: body,
        epicId: data.epicId ? String(data.epicId) : undefined,
        sprintId: data.sprintId ? String(data.sprintId) : undefined,
        status: (data.status as StoryStatus) ?? 'draft',
        pipelineStage: data.pipelineStage ? (String(data.pipelineStage) as PipelineStage) : undefined,
        priority: (data.priority as Priority) ?? 'medium',
        model: isStoryModelSetting(data.model) ? data.model : 'repo_default',
        thinkingLevel: isStoryThinkingLevel(data.thinkingLevel) ? data.thinkingLevel : 'repo_default',
        planningStrategy: isStoryPlanningStrategy(data.planningStrategy)
          ? data.planningStrategy
          : DEFAULT_STORY_PLANNING_STRATEGY,
        developmentStrategy: isStoryDevelopmentStrategy(data.developmentStrategy)
          ? data.developmentStrategy
          : DEFAULT_STORY_DEVELOPMENT_STRATEGY,
        ambiguityStrategy: isStoryAmbiguityStrategy(data.ambiguityStrategy)
          ? data.ambiguityStrategy
          : DEFAULT_STORY_AMBIGUITY_STRATEGY,
        points: typeof data.points === 'number' ? data.points : undefined,
        queueOrder: typeof data.queueOrder === 'number' ? data.queueOrder : undefined,
        labels: Array.isArray(data.labels) ? data.labels.map(String) : [],
        dependsOn: normalizeDependsOn(data.dependsOn),
        acceptanceCriteria,
        validationCommands: Array.isArray(data.validationCommands) ? data.validationCommands.map(String) : [],
        artifacts,
        decisionsMade,
        planFilePath: data.planFilePath ? String(data.planFilePath) : undefined,
        gitBranch: data.gitBranch ? String(data.gitBranch) : undefined,
        worktreePath: data.worktreePath ? String(data.worktreePath) : undefined,
        executionMode: data.executionMode ? (String(data.executionMode) as ExecutionMode) : undefined,
        conversationId: data.conversationId ? String(data.conversationId) : undefined,
        blockerReason: data.blockerReason ? String(data.blockerReason) : undefined,
        lastRunId: data.lastRunId ? String(data.lastRunId) : undefined,
        lastValidationStatus: data.lastValidationStatus
          ? (String(data.lastValidationStatus) as Story['lastValidationStatus'])
          : undefined,
        releaseVersion: data.releaseVersion ? String(data.releaseVersion) : undefined,
        releaseTag: data.releaseTag ? String(data.releaseTag) : undefined,
        releaseCommit: data.releaseCommit ? String(data.releaseCommit) : undefined,
        deploymentStatus: data.deploymentStatus
          ? (String(data.deploymentStatus) as Story['deploymentStatus'])
          : undefined,
        completedAt: data.completedAt ? String(data.completedAt) : undefined,
        createdAt: String(data.createdAt ?? nowIso()),
        updatedAt: String(data.updatedAt ?? nowIso()),
        filePath: fullPath,
      };
    });
  }

  getStory(workspacePath: string, id: string): Story {
    const found = this.listStories(workspacePath).find((s) => s.id === id);
    if (!found) throw new Error(`Story not found: ${id}`);
    return found;
  }

  getEffectiveGitStrategy(workspacePath: string, story: Story): GitStrategy {
    const cfg = this.readConfig(workspacePath);
    if (story.sprintId) {
      const sprint = this.listSprints(workspacePath).find((s) => s.id === story.sprintId);
      if (sprint?.gitStrategy) return sprint.gitStrategy;
    }
    return cfg.gitStrategy;
  }

  getEffectiveModelConfig(workspacePath: string, story: Story): ResolvedStoryModelConfig {
    const cfg = this.readConfig(workspacePath);
    return resolveStoryModelConfig(story, cfg);
  }

  getEffectivePipelineStrategies(workspacePath: string, story: Story): ResolvedStoryPipelineStrategies {
    const cfg = this.readConfig(workspacePath);
    return resolveStoryPipelineStrategies(story, cfg);
  }

  saveStoryPlan(
    workspacePath: string,
    storyId: string,
    planMarkdown: string,
    pipelineStage?: PipelineStage
  ): { planFilePath: string; story: Story } {
    const story = this.getStory(workspacePath, storyId);
    const resolvedStage: PipelineStage =
      pipelineStage ??
      (this.getEffectivePipelineStrategies(workspacePath, story).runPlanVerifier
        ? 'verifying_plan'
        : 'developing');
    fs.mkdirSync(this.plansDir(workspacePath), { recursive: true });
    const planFilePath = path.join(this.plansDir(workspacePath), `${story.id}-plan.md`);
    fs.writeFileSync(planFilePath, planMarkdown.trim() + '\n', 'utf8');
    const updatedStory = this.updateStory(workspacePath, story.id, {
      planFilePath,
      pipelineStage: resolvedStage,
    });
    return { planFilePath, story: updatedStory };
  }

  getStoryPlan(workspacePath: string, storyId: string): { planFilePath?: string; content?: string } {
    const story = this.getStory(workspacePath, storyId);
    const candidate = story.planFilePath ?? path.join(this.plansDir(workspacePath), `${story.id}-plan.md`);
    if (!fs.existsSync(candidate)) {
      return {};
    }
    return { planFilePath: candidate, content: fs.readFileSync(candidate, 'utf8') };
  }

  private validateDependsOn(workspacePath: string, storyId: string, rawDependsOn?: string[]): string[] {
    const dependsOn = normalizeDependsOn(rawDependsOn);
    if (dependsOn.length === 0) return [];

    const allStories = this.listStories(workspacePath);
    const existingIds = new Set(allStories.map((s) => s.id));

    if (dependsOn.includes(storyId)) {
      throw new Error(`Story ${storyId} cannot depend on itself.`);
    }
    for (const depId of dependsOn) {
      if (!existingIds.has(depId)) {
        throw new Error(`Unknown Depends On story ID: ${depId}`);
      }
    }

    const cycle = detectDependencyCycle(storyId, dependsOn, allStories);
    if (cycle) {
      throw new Error(`Circular dependency detected: ${cycle.join(' -> ')}`);
    }

    return dependsOn;
  }

  checkStoryDependencies(
    workspacePath: string,
    storyId: string
  ): { story: Story; ok: boolean; unmet: UnmetDependency[]; message: string } {
    const allStories = this.listStories(workspacePath);
    const story = this.getStory(workspacePath, storyId);
    const { ok, unmet } = canProcessStory(story, allStories);
    return {
      story,
      ok,
      unmet,
      message: ok ? '' : formatUnmetDependenciesMessage(story, unmet),
    };
  }

  getNextRunnableQueuedStory(
    workspacePath: string,
    sprintId?: string
  ): {
    story: Story | null;
    skipped: Array<{ story: Story; unmet: UnmetDependency[] }>;
    totalQueued: number;
  } {
    const allStories = this.listStories(workspacePath);
    const queue = this.getQueue(workspacePath).filter((s) => (!sprintId ? true : s.sprintId === sprintId));
    const skipped: Array<{ story: Story; unmet: UnmetDependency[] }> = [];
    let runnableStory: Story | null = null;

    for (const candidate of queue) {
      const check = canProcessStory(candidate, allStories);
      if (check.ok) {
        runnableStory = candidate;
        break;
      }
      skipped.push({ story: candidate, unmet: check.unmet });
    }

    return { story: runnableStory, skipped, totalQueued: queue.length };
  }

  createStory(
    workspacePath: string,
    input: {
      title: string;
      description?: string;
      epicId?: string;
      sprintId?: string;
      status?: StoryStatus;
      priority?: Priority;
      model?: StoryModelSetting;
      thinkingLevel?: StoryThinkingLevel;
      planningStrategy?: StoryPlanningStrategy;
      developmentStrategy?: StoryDevelopmentStrategy;
      ambiguityStrategy?: StoryAmbiguityStrategy;
      points?: number;
      labels?: string[];
      dependsOn?: string[];
      acceptanceCriteria?: Array<string | { id?: string; text: string; met?: boolean; evidence?: string }>;
      validationCommands?: string[];
      artifacts?: StoryArtifact[];
    }
  ): Story {
    const cfg = this.readConfig(workspacePath);
    const id = padId('STORY', cfg.nextIds.story);
    const dependsOn = this.validateDependsOn(workspacePath, id, input.dependsOn);
    cfg.nextIds.story += 1;
    this.writeConfig(workspacePath, cfg);

    const status: StoryStatus = input.status ?? 'draft';
    const criteria: AcceptanceCriterion[] = (input.acceptanceCriteria ?? []).map((item, idx) => {
      if (typeof item === 'string') {
        return { id: `AC-${idx + 1}`, text: item.trim(), met: false };
      }
      return {
        id: item.id?.trim() || `AC-${idx + 1}`,
        text: item.text.trim(),
        met: Boolean(item.met),
        evidence: item.evidence,
      };
    });

    const ts = nowIso();
    let queueOrder: number | undefined;
    if (status === 'queued') {
      const currentQueue = this.getQueue(workspacePath);
      queueOrder = currentQueue.length + 1;
    }

    const story: Story = {
      id,
      title: input.title.trim(),
      description: input.description?.trim() ?? '',
      epicId: input.epicId || undefined,
      sprintId: input.sprintId || undefined,
      status,
      pipelineStage: 'idle',
      priority: input.priority ?? 'medium',
      model: input.model ?? 'repo_default',
      thinkingLevel: input.thinkingLevel ?? 'repo_default',
      planningStrategy: input.planningStrategy ?? DEFAULT_STORY_PLANNING_STRATEGY,
      developmentStrategy: input.developmentStrategy ?? DEFAULT_STORY_DEVELOPMENT_STRATEGY,
      ambiguityStrategy: input.ambiguityStrategy ?? DEFAULT_STORY_AMBIGUITY_STRATEGY,
      points: input.points,
      queueOrder,
      labels: input.labels ?? [],
      dependsOn,
      acceptanceCriteria: criteria,
      validationCommands: input.validationCommands ?? [],
      artifacts: input.artifacts ?? [],
      decisionsMade: [],
      completedAt: status === 'done' ? ts : undefined,
      createdAt: ts,
      updatedAt: ts,
    };
    return this.saveStory(workspacePath, story);
  }

  updateStory(
    workspacePath: string,
    id: string,
    patch: {
      title?: string;
      description?: string;
      epicId?: string | null;
      sprintId?: string | null;
      status?: StoryStatus;
      pipelineStage?: PipelineStage | null;
      priority?: Priority;
      model?: StoryModelSetting;
      thinkingLevel?: StoryThinkingLevel;
      planningStrategy?: StoryPlanningStrategy;
      developmentStrategy?: StoryDevelopmentStrategy;
      ambiguityStrategy?: StoryAmbiguityStrategy;
      points?: number | null;
      labels?: string[];
      dependsOn?: string[];
      acceptanceCriteria?: Array<string | { id?: string; text: string; met?: boolean; evidence?: string }>;
      validationCommands?: string[];
      artifacts?: StoryArtifact[];
      planFilePath?: string | null;
      gitBranch?: string | null;
      worktreePath?: string | null;
      executionMode?: ExecutionMode | null;
      conversationId?: string | null;
      blockerReason?: string | null;
      lastRunId?: string | null;
      lastValidationStatus?: Story['lastValidationStatus'] | null;
      releaseVersion?: string | null;
      releaseTag?: string | null;
      releaseCommit?: string | null;
      deploymentStatus?: Story['deploymentStatus'] | null;
      completedAt?: string | null;
    }
  ): Story {
    const existing = this.getStory(workspacePath, id);
    const dependsOn =
      patch.dependsOn !== undefined
        ? this.validateDependsOn(workspacePath, existing.id, patch.dependsOn)
        : existing.dependsOn;
    const nextStatus = patch.status ?? existing.status;

    let queueOrder = existing.queueOrder;
    if (nextStatus === 'queued' && existing.status !== 'queued') {
      const currentQueue = this.getQueue(workspacePath);
      queueOrder = currentQueue.length + 1;
    } else if (nextStatus !== 'queued' && existing.status === 'queued') {
      queueOrder = undefined;
    }

    let acceptanceCriteria = existing.acceptanceCriteria;
    if (patch.acceptanceCriteria !== undefined) {
      acceptanceCriteria = patch.acceptanceCriteria.map((item, idx) => {
        if (typeof item === 'string') {
          return { id: `AC-${idx + 1}`, text: item.trim(), met: false };
        }
        return {
          id: item.id?.trim() || `AC-${idx + 1}`,
          text: item.text.trim(),
          met: Boolean(item.met),
          evidence: item.evidence,
        };
      });
    }

    const ts = nowIso();
    let completedAt = existing.completedAt;
    if (patch.completedAt !== undefined) {
      completedAt = patch.completedAt === null ? undefined : patch.completedAt;
    } else if (nextStatus === 'done' && existing.status !== 'done') {
      completedAt = ts;
    } else if (nextStatus !== 'done' && existing.status === 'done') {
      completedAt = undefined;
    }

    const updated: Story = {
      ...existing,
      title: patch.title !== undefined ? patch.title.trim() : existing.title,
      description: patch.description !== undefined ? patch.description.trim() : existing.description,
      epicId: patch.epicId === null ? undefined : (patch.epicId ?? existing.epicId),
      sprintId: patch.sprintId === null ? undefined : (patch.sprintId ?? existing.sprintId),
      status: nextStatus,
      pipelineStage: patch.pipelineStage === null ? undefined : (patch.pipelineStage ?? existing.pipelineStage),
      priority: patch.priority ?? existing.priority,
      model: patch.model ?? existing.model,
      thinkingLevel: patch.thinkingLevel ?? existing.thinkingLevel,
      planningStrategy: patch.planningStrategy ?? existing.planningStrategy,
      developmentStrategy: patch.developmentStrategy ?? existing.developmentStrategy,
      ambiguityStrategy: patch.ambiguityStrategy ?? existing.ambiguityStrategy,
      points: patch.points === null ? undefined : (patch.points ?? existing.points),
      queueOrder,
      labels: patch.labels ?? existing.labels,
      dependsOn,
      acceptanceCriteria,
      validationCommands: patch.validationCommands ?? existing.validationCommands,
      artifacts: patch.artifacts ?? existing.artifacts,
      planFilePath: patch.planFilePath === null ? undefined : (patch.planFilePath ?? existing.planFilePath),
      gitBranch: patch.gitBranch === null ? undefined : (patch.gitBranch ?? existing.gitBranch),
      worktreePath: patch.worktreePath === null ? undefined : (patch.worktreePath ?? existing.worktreePath),
      executionMode: patch.executionMode === null ? undefined : (patch.executionMode ?? existing.executionMode),
      conversationId: patch.conversationId === null ? undefined : (patch.conversationId ?? existing.conversationId),
      blockerReason: patch.blockerReason === null ? undefined : (patch.blockerReason ?? existing.blockerReason),
      lastRunId: patch.lastRunId === null ? undefined : (patch.lastRunId ?? existing.lastRunId),
      lastValidationStatus:
        patch.lastValidationStatus === null ? undefined : (patch.lastValidationStatus ?? existing.lastValidationStatus),
      releaseVersion: patch.releaseVersion === null ? undefined : (patch.releaseVersion ?? existing.releaseVersion),
      releaseTag: patch.releaseTag === null ? undefined : (patch.releaseTag ?? existing.releaseTag),
      releaseCommit: patch.releaseCommit === null ? undefined : (patch.releaseCommit ?? existing.releaseCommit),
      deploymentStatus:
        patch.deploymentStatus === null ? undefined : (patch.deploymentStatus ?? existing.deploymentStatus),
      completedAt,
      updatedAt: ts,
    };

    const saved = this.saveStory(workspacePath, updated);
    if (existing.status === 'queued' && nextStatus !== 'queued') {
      this.normalizeQueueOrder(workspacePath);
    }
    return saved;
  }

  deleteStory(workspacePath: string, id: string): void {
    const filePath = path.join(this.storiesDir(workspacePath), `${id}.md`);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    const planPath = path.join(this.plansDir(workspacePath), `${id}-plan.md`);
    if (fs.existsSync(planPath)) fs.unlinkSync(planPath);
    const artDir = this.artifactsDir(workspacePath, id);
    if (fs.existsSync(artDir)) fs.rmSync(artDir, { recursive: true, force: true });
    for (const story of this.listStories(workspacePath)) {
      if (story.dependsOn.includes(id)) {
        this.saveStory(workspacePath, {
          ...story,
          dependsOn: story.dependsOn.filter((depId) => depId !== id),
          updatedAt: nowIso(),
        });
      }
    }
    this.normalizeQueueOrder(workspacePath);
  }

  addStoryArtifact(
    workspacePath: string,
    storyId: string,
    input: ArtifactAttachInput
  ): { artifact: StoryArtifact; resolvedPath: string; story: Story } {
    const resolvedWs = normalizePath(workspacePath);
    const story = this.getStory(resolvedWs, storyId);
    const { artifact, resolvedPath, artifacts } = this.attachArtifactToEntity(
      resolvedWs,
      story.id,
      story.artifacts,
      input
    );
    const updatedStory = this.updateStory(resolvedWs, story.id, { artifacts });
    return { artifact, resolvedPath, story: updatedStory };
  }

  removeStoryArtifact(
    workspacePath: string,
    storyId: string,
    artifactId: string,
    deleteFile = true
  ): { removed: StoryArtifact; story: Story } {
    const resolvedWs = normalizePath(workspacePath);
    const story = this.getStory(resolvedWs, storyId);
    const { removed, artifacts, cleanupManagedFile } = this.detachArtifactFromEntity(
      resolvedWs,
      story.id,
      story.artifacts,
      artifactId,
      deleteFile
    );
    const updatedStory = this.updateStory(resolvedWs, story.id, { artifacts });
    cleanupManagedFile();
    return { removed, story: updatedStory };
  }

  addStoryDecisions(
    workspacePath: string,
    storyId: string,
    inputs: StoryDecisionInput[]
  ): { added: StoryDecision[]; deduplicated: StoryDecision[]; story: Story } {
    validateDecisionInputs(inputs);
    const story = this.getStory(workspacePath, storyId);
    if (inputs.length === 0) {
      return { added: [], deduplicated: [], story };
    }

    const existingByKey = new Map<string, StoryDecision>();
    for (const d of story.decisionsMade) {
      existingByKey.set(normalizeDecisionKey(d.question, d.decision), d);
    }

    let nextNum =
      story.decisionsMade.reduce((acc, d) => {
        const m = d.id.match(/^DEC-(\d+)$/);
        return m ? Math.max(acc, Number.parseInt(m[1], 10)) : acc;
      }, 0) + 1;

    const added: StoryDecision[] = [];
    const deduplicated: StoryDecision[] = [];

    for (const item of inputs) {
      const question = String(item.question ?? '').trim();
      const decision = String(item.decision ?? '').trim();
      const key = normalizeDecisionKey(question, decision);
      const existingMatch = existingByKey.get(key);
      if (existingMatch) {
        deduplicated.push(existingMatch);
        continue;
      }

      const actor = item.actor !== undefined && item.actor !== null ? String(item.actor).trim() : '';
      const stage = item.stage !== undefined && item.stage !== null ? String(item.stage).trim() : '';
      const rationale = item.rationale !== undefined && item.rationale !== null ? String(item.rationale).trim() : '';
      const rawDecidedAt = item.decidedAt !== undefined && item.decidedAt !== null ? String(item.decidedAt).trim() : '';

      const created: StoryDecision = {
        id: `DEC-${nextNum++}`,
        question,
        decision,
        source: item.source === 'joint' ? 'joint' : 'unilateral',
        decidedAt: rawDecidedAt || nowIso(),
      };
      if (actor) created.actor = actor;
      if (stage) created.stage = stage;
      if (rationale) created.rationale = rationale;

      existingByKey.set(key, created);
      added.push(created);
    }

    if (added.length === 0) {
      return { added: [], deduplicated, story };
    }

    const updated: Story = {
      ...story,
      decisionsMade: [...story.decisionsMade, ...added],
      updatedAt: nowIso(),
    };
    const saved = this.saveStory(workspacePath, updated);
    return { added, deduplicated, story: saved };
  }

  addStoryDecision(
    workspacePath: string,
    storyId: string,
    input: StoryDecisionInput
  ): { decision: StoryDecision; deduplicated: boolean; story: Story } {
    const { added, deduplicated, story } = this.addStoryDecisions(workspacePath, storyId, [input]);
    if (added.length > 0) {
      return { decision: added[0], deduplicated: false, story };
    }
    return { decision: deduplicated[0], deduplicated: true, story };
  }

  private saveStory(workspacePath: string, story: Story): Story {
    fs.mkdirSync(this.storiesDir(workspacePath), { recursive: true });
    const filePath = path.join(this.storiesDir(workspacePath), `${story.id}.md`);
    const content = serializeMarkdownFrontmatter(
      {
        id: story.id,
        title: story.title,
        epicId: story.epicId,
        sprintId: story.sprintId,
        status: story.status,
        pipelineStage: story.pipelineStage,
        priority: story.priority,
        model: story.model,
        thinkingLevel: story.thinkingLevel,
        planningStrategy: story.planningStrategy,
        developmentStrategy: story.developmentStrategy,
        ambiguityStrategy: story.ambiguityStrategy,
        points: story.points,
        queueOrder: story.queueOrder,
        labels: story.labels,
        dependsOn: story.dependsOn.length > 0 ? story.dependsOn : undefined,
        acceptanceCriteria: story.acceptanceCriteria,
        validationCommands: story.validationCommands,
        artifacts: story.artifacts.length > 0 ? story.artifacts : undefined,
        decisionsMade:
          story.decisionsMade.length > 0 ? story.decisionsMade.map(sanitizeDecisionForYaml) : undefined,
        planFilePath: story.planFilePath,
        gitBranch: story.gitBranch,
        worktreePath: story.worktreePath,
        executionMode: story.executionMode,
        conversationId: story.conversationId,
        blockerReason: story.blockerReason,
        lastRunId: story.lastRunId,
        lastValidationStatus: story.lastValidationStatus,
        releaseVersion: story.releaseVersion,
        releaseTag: story.releaseTag,
        releaseCommit: story.releaseCommit,
        deploymentStatus: story.deploymentStatus,
        completedAt: story.completedAt,
        createdAt: story.createdAt,
        updatedAt: story.updatedAt,
      },
      story.description
    );
    fs.writeFileSync(filePath, content, 'utf8');
    return { ...story, filePath };
  }

  // ------ Daily Progress Report ------

  getDailyProgressReport(
    workspacePath: string,
    opts?: { date?: string; timeZone?: string; writeHtmlFile?: boolean }
  ): DailyProgressReport {
    const resolvedWs = normalizePath(workspacePath);
    const config = this.readConfig(resolvedWs);
    const targetDate = opts?.date?.trim() || getYesterdayDateString(new Date(), opts?.timeZone);
    const epicsById = new Map(this.listEpics(resolvedWs).map((e) => [e.id, e]));
    const sprintsById = new Map(this.listSprints(resolvedWs).map((s) => [s.id, s]));

    const stories: DailyProgressStoryEntry[] = this.listStories(resolvedWs)
      .filter((s) => s.status === 'done')
      .filter((s) => {
        const doneTs = s.completedAt ?? s.updatedAt;
        const parsed = new Date(doneTs);
        if (Number.isNaN(parsed.getTime())) return false;
        return formatDateInTimeZone(parsed, opts?.timeZone) === targetDate;
      })
      .map((s) => {
        const epic = s.epicId ? epicsById.get(s.epicId) : undefined;
        const sprint = s.sprintId ? sprintsById.get(s.sprintId) : undefined;
        return {
          id: s.id,
          title: s.title,
          epic: epic ? `${epic.id}: ${epic.title}` : (s.epicId ?? '—'),
          sprint: sprint ? `${sprint.id}: ${sprint.name}` : (s.sprintId ?? '—'),
          priority: s.priority,
          status: s.status,
          completedAt: s.completedAt ?? s.updatedAt,
        };
      });

    const recipients = normalizeRecipients(config.dailyProgressReportRecipients);
    const subject = `Daily Sprint Progress (${targetDate})`;
    const shouldSend = recipients.length > 0 && stories.length > 0;
    const htmlBody = buildDailyProgressHtml(config.projectName, targetDate, stories);
    const markdownTable = buildDailyProgressMarkdown(stories);

    let htmlFilePath: string | undefined;
    if (opts?.writeHtmlFile && shouldSend) {
      const dir = this.reportsDir();
      fs.mkdirSync(dir, { recursive: true });
      const slug = config.projectName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'project';
      htmlFilePath = path.join(dir, `daily-progress-${slug}-${targetDate}.html`);
      fs.writeFileSync(htmlFilePath, htmlBody, 'utf8');
    }

    return {
      workspacePath: resolvedWs,
      projectName: config.projectName,
      date: targetDate,
      recipients,
      subject,
      stories,
      shouldSend,
      htmlBody,
      markdownTable,
      htmlFilePath,
    };
  }

  getDailyProgressReportsAllWorkspaces(opts?: {
    date?: string;
    timeZone?: string;
    writeHtmlFile?: boolean;
  }): DailyProgressReport[] {
    const reg = this.readRegistry();
    const seen = new Set<string>();
    const paths: string[] = [];
    if (reg.activeWorkspace) {
      paths.push(reg.activeWorkspace);
    }
    for (const w of reg.workspaces) {
      paths.push(w.path);
    }

    const reports: DailyProgressReport[] = [];
    for (const p of paths) {
      const resolved = normalizePath(p);
      const key = resolved.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      if (!fs.existsSync(resolved) || !this.isInitialized(resolved)) continue;
      reports.push(this.getDailyProgressReport(resolved, opts));
    }
    return reports;
  }

  // ------ Execution Queue ------

  getQueue(workspacePath: string): Story[] {
    return this.listStories(workspacePath)
      .filter((s) => s.status === 'queued')
      .sort((a, b) => (a.queueOrder ?? 9999) - (b.queueOrder ?? 9999) || a.id.localeCompare(b.id));
  }

  queueStory(workspacePath: string, storyId: string, position?: number): Story[] {
    const story = this.getStory(workspacePath, storyId);
    const current = this.getQueue(workspacePath).filter((s) => s.id !== storyId);
    const insertIdx =
      position !== undefined ? Math.max(0, Math.min(current.length, position - 1)) : current.length;
    current.splice(insertIdx, 0, { ...story, status: 'queued' });
    return this.writeQueueOrder(workspacePath, current);
  }

  reorderQueue(workspacePath: string, orderedStoryIds: string[]): Story[] {
    const queued = this.getQueue(workspacePath);
    const byId = new Map(queued.map((s) => [s.id, s]));
    const ordered: Story[] = [];
    for (const id of orderedStoryIds) {
      const item = byId.get(id);
      if (item) {
        ordered.push(item);
        byId.delete(id);
      }
    }
    for (const remaining of byId.values()) {
      ordered.push(remaining);
    }
    return this.writeQueueOrder(workspacePath, ordered);
  }

  private normalizeQueueOrder(workspacePath: string): Story[] {
    return this.writeQueueOrder(workspacePath, this.getQueue(workspacePath));
  }

  private writeQueueOrder(workspacePath: string, ordered: Story[]): Story[] {
    const ts = nowIso();
    return ordered.map((story, idx) =>
      this.saveStory(workspacePath, {
        ...story,
        status: 'queued',
        queueOrder: idx + 1,
        updatedAt: ts,
      })
    );
  }

  // ------ Runs & Validation Logs ------

  listRuns(workspacePath: string): ExecutionRun[] {
    const dir = this.runsDir(workspacePath);
    if (!fs.existsSync(dir)) return [];
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().reverse();
    const runs: ExecutionRun[] = [];
    for (const file of files) {
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as ExecutionRun;
        runs.push(parsed);
      } catch {
        // skip corrupted run file
      }
    }
    return runs;
  }

  getRun(workspacePath: string, runId: string): ExecutionRun {
    const filePath = path.join(this.runsDir(workspacePath), `${runId}.json`);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Run not found: ${runId}`);
    }
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as ExecutionRun;
  }

  recordRun(
    workspacePath: string,
    input: {
      storyId: string;
      kind: ExecutionRunKind;
      status: ExecutionRun['status'];
      actor?: string;
      iteration?: number;
      executionMode?: ExecutionMode;
      conversationId?: string;
      gitBranch?: string;
      worktreePath?: string;
      diffSummary?: string;
      summary: string;
      issues?: string[];
      checks?: ValidationCheckResult[];
      criterionVerdicts?: CriterionVerdict[];
      nextStoryStatus?: StoryStatus;
      nextPipelineStage?: PipelineStage;
      blockerReason?: string;
      decisions?: StoryDecisionInput[];
    }
  ): {
    run: ExecutionRun;
    story: Story;
    addedDecisions: StoryDecision[];
    deduplicatedDecisions: StoryDecision[];
  } {
    const story = this.getStory(workspacePath, input.storyId);
    if (input.decisions && input.decisions.length > 0) {
      validateDecisionInputs(input.decisions);
    }
    const cfg = this.readConfig(workspacePath);
    const id = padId('RUN', cfg.nextIds.run++);
    this.writeConfig(workspacePath, cfg);

    const ts = nowIso();
    const run: ExecutionRun = {
      id,
      storyId: input.storyId,
      kind: input.kind,
      status: input.status,
      actor: input.actor || 'antigravity',
      iteration: input.iteration,
      executionMode: input.executionMode ?? story.executionMode,
      conversationId: input.conversationId ?? story.conversationId,
      gitBranch: input.gitBranch ?? story.gitBranch,
      worktreePath: input.worktreePath ?? story.worktreePath,
      diffSummary: input.diffSummary,
      summary: input.summary,
      issues: input.issues && input.issues.length > 0 ? input.issues : undefined,
      checks: input.checks ?? [],
      criterionVerdicts: input.criterionVerdicts ?? [],
      startedAt: ts,
      finishedAt: ts,
    };

    fs.mkdirSync(this.runsDir(workspacePath), { recursive: true });
    fs.writeFileSync(path.join(this.runsDir(workspacePath), `${id}.json`), JSON.stringify(run, null, 2) + '\n', 'utf8');

    let updatedCriteria = story.acceptanceCriteria;
    if (run.criterionVerdicts.length > 0) {
      const verdictMap = new Map(run.criterionVerdicts.map((v) => [v.criterionId, v]));
      updatedCriteria = story.acceptanceCriteria.map((ac) => {
        const verdict = verdictMap.get(ac.id);
        if (!verdict) return ac;
        return { ...ac, met: verdict.met, evidence: verdict.evidence };
      });
    }

    let lastValidationStatus = story.lastValidationStatus;
    if (run.kind === 'validate' || run.kind === 'verify_code' || run.kind === 'build') {
      lastValidationStatus = run.status === 'passed' ? 'passed' : run.status === 'failed' ? 'failed' : 'pending';
    } else if (run.checks.length > 0) {
      const allPassed = run.checks.every((c) => c.passed);
      lastValidationStatus = allPassed ? 'passed' : 'failed';
    }

    const updatedStory = this.updateStory(workspacePath, story.id, {
      status: input.nextStoryStatus ?? story.status,
      pipelineStage: input.nextPipelineStage ?? story.pipelineStage,
      acceptanceCriteria: updatedCriteria,
      gitBranch: run.gitBranch,
      worktreePath: run.worktreePath,
      executionMode: run.executionMode,
      conversationId: run.conversationId,
      lastRunId: run.id,
      lastValidationStatus,
      blockerReason: input.blockerReason !== undefined ? input.blockerReason : story.blockerReason,
    });

    if (input.decisions && input.decisions.length > 0) {
      const { added, deduplicated, story: storyWithDecisions } = this.addStoryDecisions(
        workspacePath,
        story.id,
        input.decisions
      );
      return {
        run,
        story: storyWithDecisions,
        addedDecisions: added,
        deduplicatedDecisions: deduplicated,
      };
    }

    return { run, story: updatedStory, addedDecisions: [], deduplicatedDecisions: [] };
  }

  // ------ Full Board Snapshot ------

  getBoardState(explicitWorkspace?: string): BoardState {
    const workspaces = this.listEnrichedWorkspaces();
    const workspacePath = this.resolveWorkspace(explicitWorkspace);
    if (!workspacePath || !fs.existsSync(workspacePath)) {
      return {
        workspacePath,
        initialized: false,
        epics: [],
        sprints: [],
        stories: [],
        queue: [],
        recentRuns: [],
        workspaces,
      };
    }

    const initialized = this.isInitialized(workspacePath);
    const git = inspectGit(workspacePath);
    if (!initialized) {
      return {
        workspacePath,
        initialized: false,
        git,
        epics: [],
        sprints: [],
        stories: [],
        queue: [],
        recentRuns: [],
        workspaces,
      };
    }

    const config = this.readConfig(workspacePath);
    const epics = this.listEpics(workspacePath);
    const sprints = this.listSprints(workspacePath);
    const stories = this.listStories(workspacePath);
    const queue = stories
      .filter((s) => s.status === 'queued')
      .sort((a, b) => (a.queueOrder ?? 9999) - (b.queueOrder ?? 9999) || a.id.localeCompare(b.id));

    const recentRuns: RunSummary[] = this.listRuns(workspacePath)
      .slice(0, 50)
      .map((r) => ({
        id: r.id,
        storyId: r.storyId,
        kind: r.kind,
        status: r.status,
        actor: r.actor,
        iteration: r.iteration,
        summary: r.summary,
        issueCount: r.issues?.length ?? 0,
        passedChecks: r.checks.filter((c) => c.passed).length,
        totalChecks: r.checks.length,
        metCriteria: r.criterionVerdicts.filter((v) => v.met).length,
        totalCriteria: r.criterionVerdicts.length,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
      }));

    return {
      workspacePath,
      initialized: true,
      config,
      git,
      epics,
      sprints,
      stories,
      queue,
      recentRuns,
      workspaces,
    };
  }
}
