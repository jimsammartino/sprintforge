import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { GitInfo, GitStrategy, GitWorktreeInfo, ValidationCheckResult } from './types.js';

function runGit(args: string[], cwd: string): { ok: boolean; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    return { ok: true, stdout: stdout.trim(), stderr: '' };
  } catch (err: unknown) {
    const e = err as { stdout?: string | Buffer; stderr?: string | Buffer; message?: string };
    return {
      ok: false,
      stdout: String(e.stdout ?? '').trim(),
      stderr: String(e.stderr ?? e.message ?? '').trim(),
    };
  }
}

export function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 42) || 'story'
  );
}

export function storyBranchName(storyId: string, storyTitle: string): string {
  return `story/${storyId.toLowerCase()}-${slugify(storyTitle)}`;
}

export function inspectGit(workspacePath: string): GitInfo {
  if (!workspacePath || !fs.existsSync(workspacePath)) {
    return { isGitRepo: false, dirtyCount: 0, worktrees: [], error: 'Workspace path does not exist' };
  }
  const inside = runGit(['rev-parse', '--is-inside-work-tree'], workspacePath);
  if (!inside.ok || inside.stdout !== 'true') {
    return { isGitRepo: false, dirtyCount: 0, worktrees: [] };
  }

  const branchRes = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], workspacePath);
  const headRes = runGit(['rev-parse', '--short', 'HEAD'], workspacePath);
  const statusRes = runGit(['status', '--porcelain'], workspacePath);
  const dirtyLines = statusRes.ok && statusRes.stdout ? statusRes.stdout.split(/\r?\n/).filter(Boolean) : [];

  const wtRes = runGit(['worktree', 'list', '--porcelain'], workspacePath);
  const worktrees: GitWorktreeInfo[] = [];
  if (wtRes.ok && wtRes.stdout) {
    let current: GitWorktreeInfo | null = null;
    for (const rawLine of wtRes.stdout.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) {
        if (current) {
          worktrees.push(current);
          current = null;
        }
        continue;
      }
      if (line.startsWith('worktree ')) {
        if (current) worktrees.push(current);
        current = { path: line.slice('worktree '.length).trim() };
      } else if (current && line.startsWith('HEAD ')) {
        current.head = line.slice('HEAD '.length).trim().slice(0, 8);
      } else if (current && line.startsWith('branch ')) {
        current.branch = line.slice('branch '.length).trim().replace(/^refs\/heads\//, '');
      }
    }
    if (current) worktrees.push(current);
  }

  return {
    isGitRepo: true,
    branch: branchRes.ok ? branchRes.stdout : undefined,
    headCommit: headRes.ok ? headRes.stdout : undefined,
    dirtyCount: dirtyLines.length,
    worktrees,
  };
}

export interface PrepareGitResult {
  ok: boolean;
  strategy: GitStrategy;
  branch?: string;
  worktreePath: string;
  created: boolean;
  message: string;
}

export function prepareStoryGit(
  workspacePath: string,
  storyId: string,
  storyTitle: string,
  strategy: GitStrategy,
  baseBranch?: string
): PrepareGitResult {
  const info = inspectGit(workspacePath);
  if (!info.isGitRepo) {
    return {
      ok: strategy === 'current_branch',
      strategy,
      worktreePath: workspacePath,
      created: false,
      message:
        strategy === 'current_branch'
          ? 'Workspace is not a Git repository; working directly in workspace directory.'
          : 'Workspace is not a Git repository; cannot create feature branch or worktree.',
    };
  }

  if (strategy === 'current_branch') {
    return {
      ok: true,
      strategy,
      branch: info.branch,
      worktreePath: workspacePath,
      created: false,
      message: `Using current branch "${info.branch ?? 'HEAD'}" in ${workspacePath}.`,
    };
  }

  const branchName = storyBranchName(storyId, storyTitle);
  const branchExists = runGit(['show-ref', '--verify', '--quiet', `refs/heads/${branchName}`], workspacePath).ok;

  if (strategy === 'feature_branch') {
    if (info.branch === branchName) {
      return {
        ok: true,
        strategy,
        branch: branchName,
        worktreePath: workspacePath,
        created: false,
        message: `Already on feature branch "${branchName}".`,
      };
    }

    if (branchExists) {
      const checkout = runGit(['checkout', branchName], workspacePath);
      if (!checkout.ok) {
        return {
          ok: false,
          strategy,
          branch: info.branch,
          worktreePath: workspacePath,
          created: false,
          message: `Failed to checkout existing branch "${branchName}": ${checkout.stderr}`,
        };
      }
      return {
        ok: true,
        strategy,
        branch: branchName,
        worktreePath: workspacePath,
        created: false,
        message: `Checked out existing feature branch "${branchName}".`,
      };
    }

    const args = baseBranch ? ['checkout', '-b', branchName, baseBranch] : ['checkout', '-b', branchName];
    const createdRes = runGit(args, workspacePath);
    if (!createdRes.ok) {
      return {
        ok: false,
        strategy,
        branch: info.branch,
        worktreePath: workspacePath,
        created: false,
        message: `Failed to create feature branch "${branchName}": ${createdRes.stderr}`,
      };
    }
    return {
      ok: true,
      strategy,
      branch: branchName,
      worktreePath: workspacePath,
      created: true,
      message: `Created and checked out feature branch "${branchName}".`,
    };
  }

  // git_worktree
  const repoName = path.basename(path.resolve(workspacePath));
  const worktreesRoot = path.join(path.dirname(path.resolve(workspacePath)), `${repoName}-worktrees`);
  const worktreePath = path.join(worktreesRoot, storyId.toLowerCase());

  const existingWt = info.worktrees.find(
    (w) => path.resolve(w.path).toLowerCase() === path.resolve(worktreePath).toLowerCase() || w.branch === branchName
  );
  if (existingWt && fs.existsSync(existingWt.path)) {
    return {
      ok: true,
      strategy,
      branch: existingWt.branch ?? branchName,
      worktreePath: existingWt.path,
      created: false,
      message: `Reusing existing worktree at ${existingWt.path} on branch "${existingWt.branch ?? branchName}".`,
    };
  }

  fs.mkdirSync(worktreesRoot, { recursive: true });
  const args = branchExists
    ? ['worktree', 'add', worktreePath, branchName]
    : baseBranch
      ? ['worktree', 'add', '-b', branchName, worktreePath, baseBranch]
      : ['worktree', 'add', '-b', branchName, worktreePath];

  const wtRes = runGit(args, workspacePath);
  if (!wtRes.ok) {
    return {
      ok: false,
      strategy,
      branch: info.branch,
      worktreePath: workspacePath,
      created: false,
      message: `Failed to create git worktree at ${worktreePath}: ${wtRes.stderr}`,
    };
  }

  return {
    ok: true,
    strategy,
    branch: branchName,
    worktreePath,
    created: true,
    message: `Created isolated git worktree at ${worktreePath} on branch "${branchName}".`,
  };
}

export function computeNextVersion(
  workspacePath: string,
  tagPrefix = 'v',
  bump: 'patch' | 'minor' | 'major' = 'patch'
): { version: string; tag: string; previousTag?: string } {
  const tagsRes = runGit(['tag', '--list', `${tagPrefix}*`, '--sort=-v:refname'], workspacePath);
  const semverRe = new RegExp(`^${tagPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d+)\\.(\\d+)\\.(\\d+)$`);

  let major = 0;
  let minor = 1;
  let patch = 0;
  let previousTag: string | undefined;

  if (tagsRes.ok && tagsRes.stdout) {
    for (const raw of tagsRes.stdout.split(/\r?\n/)) {
      const m = raw.trim().match(semverRe);
      if (m) {
        previousTag = raw.trim();
        major = Number.parseInt(m[1], 10);
        minor = Number.parseInt(m[2], 10);
        patch = Number.parseInt(m[3], 10);
        if (bump === 'major') {
          major += 1;
          minor = 0;
          patch = 0;
        } else if (bump === 'minor') {
          minor += 1;
          patch = 0;
        } else {
          patch += 1;
        }
        break;
      }
    }
  }

  const version = `${major}.${minor}.${patch}`;
  return { version, tag: `${tagPrefix}${version}`, previousTag };
}

export interface ReleaseGitOptions {
  workspacePath: string;
  featureCwd: string;
  featureBranch: string;
  baseBranch: string;
  commitMessage: string;
  version?: string;
  tagPrefix?: string;
  bump?: 'patch' | 'minor' | 'major';
  push?: boolean;
  deployCommand?: string;
}

export interface ReleaseGitResult {
  ok: boolean;
  stepFailed?: string;
  version: string;
  tag: string;
  commitSha?: string;
  mergedInto: string;
  pushed: boolean;
  deploymentStatus: 'succeeded' | 'failed' | 'skipped';
  deployCheck?: ValidationCheckResult;
  stepsLog: string[];
  error?: string;
}

export function releaseStoryGit(opts: ReleaseGitOptions): ReleaseGitResult {
  const stepsLog: string[] = [];
  const prefix = opts.tagPrefix ?? 'v';
  const nextVer = opts.version
    ? { version: opts.version.replace(/^v/, ''), tag: opts.version.startsWith(prefix) ? opts.version : `${prefix}${opts.version}` }
    : computeNextVersion(opts.workspacePath, prefix, opts.bump ?? 'patch');

  const fail = (step: string, message: string, deployCheck?: ValidationCheckResult): ReleaseGitResult => ({
    ok: false,
    stepFailed: step,
    version: nextVer.version,
    tag: nextVer.tag,
    mergedInto: opts.baseBranch,
    pushed: false,
    deploymentStatus: deployCheck ? 'failed' : 'skipped',
    deployCheck,
    stepsLog,
    error: message,
  });

  // 1. Stage & commit changes on feature branch (if any uncommitted changes exist)
  const statusRes = runGit(['status', '--porcelain'], opts.featureCwd);
  if (!statusRes.ok) {
    return fail('status', `Failed to check git status in ${opts.featureCwd}: ${statusRes.stderr}`);
  }
  if (statusRes.stdout.length > 0) {
    const addRes = runGit(['add', '-A'], opts.featureCwd);
    if (!addRes.ok) return fail('stage', `git add failed: ${addRes.stderr}`);
    const commitRes = runGit(['commit', '-m', opts.commitMessage], opts.featureCwd);
    if (!commitRes.ok) return fail('commit', `git commit failed: ${commitRes.stderr}`);
    stepsLog.push(`Committed changes on ${opts.featureBranch}: ${opts.commitMessage}`);
  } else {
    stepsLog.push(`No uncommitted changes on ${opts.featureBranch}; proceeding with existing branch commits.`);
  }

  // 2. Checkout baseBranch in primary workspace and merge featureBranch
  const infoMain = inspectGit(opts.workspacePath);
  if (!infoMain.isGitRepo) {
    return fail('inspect', `Workspace ${opts.workspacePath} is not a git repository.`);
  }

  if (infoMain.branch !== opts.baseBranch) {
    const coRes = runGit(['checkout', opts.baseBranch], opts.workspacePath);
    if (!coRes.ok) {
      return fail('checkout_base', `Failed to checkout base branch "${opts.baseBranch}": ${coRes.stderr}`);
    }
    stepsLog.push(`Checked out base branch ${opts.baseBranch}.`);
  }

  if (opts.featureBranch !== opts.baseBranch) {
    const mergeRes = runGit(
      ['merge', '--no-ff', opts.featureBranch, '-m', `Merge ${opts.featureBranch} (${nextVer.tag})`],
      opts.workspacePath
    );
    if (!mergeRes.ok) {
      return fail('merge', `Failed to merge "${opts.featureBranch}" into "${opts.baseBranch}": ${mergeRes.stderr}`);
    }
    stepsLog.push(`Merged ${opts.featureBranch} into ${opts.baseBranch}.`);
  }

  const shaRes = runGit(['rev-parse', '--short', 'HEAD'], opts.workspacePath);
  const commitSha = shaRes.ok ? shaRes.stdout : undefined;

  // 3. Tag commit with new version
  const tagRes = runGit(['tag', '-a', nextVer.tag, '-m', `Release ${nextVer.tag}: ${opts.commitMessage}`], opts.workspacePath);
  if (!tagRes.ok) {
    return fail('tag', `Failed to create tag "${nextVer.tag}": ${tagRes.stderr}`);
  }
  stepsLog.push(`Created annotated tag ${nextVer.tag} at ${commitSha ?? 'HEAD'}.`);

  // 4. Push branch & tag if remote exists and push !== false
  let pushed = false;
  if (opts.push !== false) {
    const remoteRes = runGit(['remote'], opts.workspacePath);
    const remotes = remoteRes.ok && remoteRes.stdout ? remoteRes.stdout.split(/\r?\n/).filter(Boolean) : [];
    if (remotes.length > 0) {
      const remoteName = remotes.includes('origin') ? 'origin' : remotes[0];
      const pushBranch = runGit(['push', remoteName, opts.baseBranch], opts.workspacePath);
      if (!pushBranch.ok) {
        return fail('push_branch', `Failed to push "${opts.baseBranch}" to "${remoteName}": ${pushBranch.stderr}`);
      }
      const pushTag = runGit(['push', remoteName, nextVer.tag], opts.workspacePath);
      if (!pushTag.ok) {
        return fail('push_tag', `Failed to push tag "${nextVer.tag}" to "${remoteName}": ${pushTag.stderr}`);
      }
      pushed = true;
      stepsLog.push(`Pushed ${opts.baseBranch} and tag ${nextVer.tag} to ${remoteName}.`);
    } else {
      stepsLog.push('No Git remote configured; skipped remote push.');
    }
  } else {
    stepsLog.push('Push explicitly disabled for this release run.');
  }

  // 5. Deploy new version if deployCommand is configured
  let deploymentStatus: 'succeeded' | 'failed' | 'skipped' = 'skipped';
  let deployCheck: ValidationCheckResult | undefined;
  if (opts.deployCommand && opts.deployCommand.trim()) {
    deployCheck = runShellCheck(opts.deployCommand.trim(), opts.workspacePath, 300000);
    if (!deployCheck.passed) {
      stepsLog.push(`Deploy command failed (exit ${deployCheck.exitCode}): ${opts.deployCommand}`);
      return {
        ok: false,
        stepFailed: 'deploy',
        version: nextVer.version,
        tag: nextVer.tag,
        commitSha,
        mergedInto: opts.baseBranch,
        pushed,
        deploymentStatus: 'failed',
        deployCheck,
        stepsLog,
        error: `Deployment command failed with exit code ${deployCheck.exitCode}.`,
      };
    }
    deploymentStatus = 'succeeded';
    stepsLog.push(`Deployment succeeded (${deployCheck.durationMs}ms): ${opts.deployCommand}`);
  } else {
    deploymentStatus = 'succeeded';
    stepsLog.push('No deployCommand configured; Git release/tag completed cleanly.');
  }

  return {
    ok: true,
    version: nextVer.version,
    tag: nextVer.tag,
    commitSha,
    mergedInto: opts.baseBranch,
    pushed,
    deploymentStatus,
    deployCheck,
    stepsLog,
  };
}

export function getDiffSummary(targetPath: string, baseBranch?: string): string {
  const info = inspectGit(targetPath);
  if (!info.isGitRepo) {
    return 'Not a git repository.';
  }
  const parts: string[] = [];
  const status = runGit(['status', '--short'], targetPath);
  if (status.ok && status.stdout) {
    parts.push(`Working tree:\n${status.stdout}`);
  }
  const diffTarget = baseBranch ? `${baseBranch}...HEAD` : 'HEAD';
  const diffStat = runGit(['diff', '--stat', diffTarget], targetPath);
  if (diffStat.ok && diffStat.stdout) {
    parts.push(`Diff (${diffTarget}):\n${diffStat.stdout}`);
  }
  const unstagedStat = runGit(['diff', '--stat'], targetPath);
  if (unstagedStat.ok && unstagedStat.stdout) {
    parts.push(`Unstaged diff:\n${unstagedStat.stdout}`);
  }
  return parts.length > 0 ? parts.join('\n\n') : 'Working tree clean, no diff detected.';
}

export function runShellCheck(command: string, cwd: string, timeoutMs = 120000): ValidationCheckResult {
  const start = Date.now();
  const res = spawnSync(command, {
    cwd,
    shell: true,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 1024 * 1024 * 4,
    windowsHide: true,
  });

  const durationMs = Date.now() - start;
  const combined = [res.stdout ?? '', res.stderr ?? '']
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n');

  const truncated =
    combined.length > 8000
      ? `${combined.slice(0, 3500)}\n... [truncated ${combined.length - 7000} chars] ...\n${combined.slice(-3500)}`
      : combined;

  const exitCode = typeof res.status === 'number' ? res.status : 1;
  return {
    command,
    cwd,
    exitCode,
    passed: exitCode === 0 && !res.error,
    durationMs,
    output: res.error ? `${res.error.message}\n${truncated}`.trim() : truncated || '(no output)',
  };
}
