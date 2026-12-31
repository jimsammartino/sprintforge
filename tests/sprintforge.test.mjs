import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const rootDir = path.resolve(import.meta.dirname, '..');
const serverBundle = path.join(rootDir, 'dist', 'server', 'sprintforge-server.mjs');
const uiBundle = path.join(rootDir, 'dist', 'ui', 'index.html');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function initTempGitRepoWithRemote() {
  const remoteDir = makeTempDir('sf-remote-');
  execFileSync('git', ['init', '--bare'], { cwd: remoteDir, stdio: 'ignore' });

  const repoDir = makeTempDir('sf-repo-');
  execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'dev@example.com'], { cwd: repoDir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test Dev'], { cwd: repoDir, stdio: 'ignore' });
  execFileSync('git', ['remote', 'add', 'origin', remoteDir], { cwd: repoDir, stdio: 'ignore' });
  fs.writeFileSync(path.join(repoDir, 'README.md'), '# Test Repo\n', 'utf8');
  execFileSync('git', ['add', 'README.md'], { cwd: repoDir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'Initial commit'], { cwd: repoDir, stdio: 'ignore' });
  execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: repoDir, stdio: 'ignore' });
  return { repoDir, remoteDir };
}

test('SprintForge MCP Server full pipeline E2E (UI, CRUD, queue, plans, review loops, build, release & deploy)', async () => {
  assert.ok(fs.existsSync(serverBundle), 'Server bundle must exist');
  assert.ok(fs.existsSync(uiBundle), 'UI single-file bundle must exist');

  const dataDir = makeTempDir('sf-data-');
  const { repoDir, remoteDir } = initTempGitRepoWithRemote();

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverBundle, '--data-dir', dataDir, '--html', uiBundle],
  });
  const client = new Client({ name: 'sprintforge-test', version: '0.2.0' });

  try {
    await client.connect(transport);

    // 1. Verify UI resource
    const resources = await client.listResources();
    const appRes = resources.resources.find((r) => r.uri === 'ui://sprintforge/app.html');
    assert.ok(appRes, 'ui://sprintforge/app.html resource should be registered');
    assert.equal(appRes.mimeType, 'text/html;profile=mcp-app');

    const readRes = await client.readResource({ uri: 'ui://sprintforge/app.html' });
    const html = readRes.contents[0].text;
    assert.ok(html.includes('<!doctype html>') || html.includes('<!DOCTYPE html>'));
    assert.ok(Buffer.byteLength(html, 'utf8') < 10 * 1024 * 1024);

    // 2. Verify tools & metadata
    const toolsList = await client.listTools();
    const toolNames = new Set(toolsList.tools.map((t) => t.name));
    assert.ok(toolNames.has('open_board'));
    assert.ok(toolNames.has('save_story_plan'));
    assert.ok(toolNames.has('get_story_plan'));
    assert.ok(toolNames.has('release_story_git'));
    assert.ok(toolNames.has('add_story_artifact'));
    assert.ok(toolNames.has('remove_story_artifact'));
    assert.ok(toolNames.has('get_daily_progress_report'));

    // 3. Init workspace with build, test, and deploy commands
    const initRes = await client.callTool({
      name: 'init_or_select_workspace',
      arguments: {
        workspacePath: repoDir,
        projectName: 'DemoApp',
        gitStrategy: 'feature_branch',
        defaultBaseBranch: 'main',
        buildCommand: 'node -e "console.log(\'build ok\')"',
        testCommand: 'node -e "console.log(\'tests ok\')"',
        deployCommand: 'node -e "console.log(\'deployed ok\')"',
        tagPrefix: 'v',
        maxReviewIterations: 3,
      },
    });
    assert.ok(!initRes.isError);

    // 4. Create Epic, Sprint, and two Stories
    const epicRes = await client.callTool({
      name: 'create_epic',
      arguments: { title: 'Auth System', goals: ['Support login'] },
    });
    const epicId = epicRes.structuredContent.epic.id;

    const sprintRes = await client.callTool({
      name: 'create_sprint',
      arguments: { name: 'Sprint 1', goal: 'Ship login' },
    });
    const sprintId = sprintRes.structuredContent.sprint.id;

    const story1Res = await client.callTool({
      name: 'create_story',
      arguments: {
        title: 'Add login endpoint',
        epicId,
        sprintId,
        status: 'ready',
        acceptanceCriteria: ['POST /login returns 200', 'Invalid password returns 401'],
      },
    });
    const story1Id = story1Res.structuredContent.story.id;
    assert.equal(story1Res.structuredContent.story.model, 'repo_default', 'Default model must be repo_default');
    assert.equal(
      story1Res.structuredContent.story.thinkingLevel,
      'repo_default',
      'Default thinkingLevel must be repo_default'
    );

    const story2Res = await client.callTool({
      name: 'create_story',
      arguments: {
        title: 'Broken deploy test story',
        epicId,
        sprintId,
        status: 'ready',
        thinkingLevel: 'xhigh',
        acceptanceCriteria: ['Triggers failed deploy status'],
      },
    });
    const story2Id = story2Res.structuredContent.story.id;
    assert.equal(story2Res.structuredContent.story.thinkingLevel, 'xhigh');

    const updatedThinking = await client.callTool({
      name: 'update_story',
      arguments: { id: story1Id, model: 'Gemini Neon', thinkingLevel: 'low' },
    });
    assert.equal(updatedThinking.structuredContent.story.model, 'Gemini Neon');
    assert.equal(updatedThinking.structuredContent.story.thinkingLevel, 'low');
    const updatedStory1 = await client.callTool({
      name: 'update_story',
      arguments: { id: story1Id, model: 'repo_default', thinkingLevel: 'medium' },
    });
    assert.equal(updatedStory1.structuredContent.story.model, 'repo_default');
    assert.equal(updatedStory1.structuredContent.story.thinkingLevel, 'medium');

    // 5. Queue and claim story1
    await client.callTool({ name: 'queue_story', arguments: { storyId: story1Id } });
    const claimed = await client.callTool({
      name: 'get_next_queued_story',
      arguments: { claim: true, executionMode: 'current_chat' },
    });
    assert.equal(claimed.structuredContent.story.id, story1Id);
    assert.equal(claimed.structuredContent.story.pipelineStage, 'git_branch');

    // 6. Create feature branch for story1
    const gitFeat = await client.callTool({
      name: 'prepare_story_git',
      arguments: { storyId: story1Id, requireFeatureBranch: true },
    });
    assert.equal(gitFeat.structuredContent.gitResult.ok, true);
    assert.match(gitFeat.structuredContent.gitResult.branch, /^story\/story-001-/);

    // 7. Save Planner Agent execution plan & read it back
    const planRes = await client.callTool({
      name: 'save_story_plan',
      arguments: {
        storyId: story1Id,
        planMarkdown: '# Execution Plan\n\n1. Create `login.js`\n2. Add unit test.',
      },
    });
    assert.ok(fs.existsSync(planRes.structuredContent.planFilePath));
    assert.equal(planRes.structuredContent.story.pipelineStage, 'verifying_plan');

    const readPlan = await client.callTool({ name: 'get_story_plan', arguments: { storyId: story1Id } });
    assert.ok(readPlan.structuredContent.content.includes('login.js'));

    // 8. Record Verifier Agent Plan Review iteration 1 (issues) and iteration 2 (passed)
    const planRev1 = await client.callTool({
      name: 'record_execution_run',
      arguments: {
        storyId: story1Id,
        kind: 'verify_plan',
        status: 'failed',
        actor: 'story-verifier',
        iteration: 1,
        summary: 'Missing rate-limit error handling per ARCHITECTURE.md.',
        issues: ['ARCHITECTURE.md §4: handle invalid payload errors cleanly'],
      },
    });
    assert.equal(planRev1.structuredContent.run.issues.length, 1);

    await client.callTool({
      name: 'record_execution_run',
      arguments: {
        storyId: story1Id,
        kind: 'verify_plan',
        status: 'passed',
        actor: 'story-verifier',
        iteration: 2,
        summary: 'Revised plan approved.',
        nextPipelineStage: 'developing',
      },
    });

    // 9. Simulate Developer Agent writing code on feature branch
    fs.writeFileSync(path.join(repoDir, 'login.js'), 'export const login = () => 200;\n', 'utf8');

    // 10. Simulate Build Agent running build & test checks
    const checkRes = await client.callTool({
      name: 'run_validation_checks',
      arguments: { storyId: story1Id, kind: 'build', actor: 'story-builder', iteration: 1 },
    });
    assert.equal(checkRes.structuredContent.allPassed, true);

    // 11. Simulate Release Agent committing, merging, pushing, tagging, and deploying
    const releaseRes = await client.callTool({
      name: 'release_story_git',
      arguments: { storyId: story1Id },
    });
    assert.equal(releaseRes.structuredContent.releaseResult.ok, true);
    assert.equal(releaseRes.structuredContent.releaseResult.tag, 'v0.1.0');
    assert.equal(releaseRes.structuredContent.releaseResult.pushed, true);
    assert.equal(releaseRes.structuredContent.releaseResult.deploymentStatus, 'succeeded');
    assert.equal(releaseRes.structuredContent.story.status, 'done');
    assert.equal(releaseRes.structuredContent.story.pipelineStage, 'released');

    // Verify tag exists on remote!
    const remoteTags = execFileSync('git', ['tag', '--list'], { cwd: remoteDir, encoding: 'utf8' });
    assert.ok(remoteTags.includes('v0.1.0'));

    // 12. Verify failed deployment sets story status to blocked
    await client.callTool({
      name: 'prepare_story_git',
      arguments: { storyId: story2Id, requireFeatureBranch: true },
    });
    fs.writeFileSync(path.join(repoDir, 'broken.js'), 'export const x = 1;\n', 'utf8');
    const failedRelease = await client.callTool({
      name: 'release_story_git',
      arguments: {
        storyId: story2Id,
        deployCommandOverride: 'node -e "process.exit(1)"',
      },
    });
    assert.equal(failedRelease.structuredContent.releaseResult.ok, false);
    assert.equal(failedRelease.structuredContent.releaseResult.stepFailed, 'deploy');
    assert.equal(failedRelease.structuredContent.releaseResult.tag, 'v0.1.1');
    assert.equal(failedRelease.structuredContent.story.status, 'blocked');
    assert.equal(failedRelease.structuredContent.story.pipelineStage, 'failed');
    assert.equal(failedRelease.structuredContent.story.deploymentStatus, 'failed');

    // 13. Verify Daily Progress Report Recipients & get_daily_progress_report
    const todayDate = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    // Without recipients configured -> shouldSend must be false even though story1 is done today
    const noRecipientsReport = await client.callTool({
      name: 'get_daily_progress_report',
      arguments: { date: todayDate, writeHtmlFile: true },
    });
    assert.equal(noRecipientsReport.structuredContent.reports.length, 1);
    assert.equal(noRecipientsReport.structuredContent.reports[0].shouldSend, false);
    assert.equal(noRecipientsReport.structuredContent.reports[0].stories.length, 1);

    // Configure recipients (with whitespace & duplicates)
    const cfgUpdate = await client.callTool({
      name: 'update_project_config',
      arguments: {
        dailyProgressReportRecipients: [' alice@example.com ', '', 'bob@example.com', 'ALICE@example.com'],
      },
    });
    assert.deepEqual(cfgUpdate.structuredContent.config.dailyProgressReportRecipients, [
      'alice@example.com',
      'bob@example.com',
    ]);

    // With recipients configured & no stories completed on another date -> shouldSend must be false
    const emptyDayReport = await client.callTool({
      name: 'get_daily_progress_report',
      arguments: { date: '2020-01-01', writeHtmlFile: true },
    });
    assert.equal(emptyDayReport.structuredContent.reports[0].shouldSend, false);
    assert.equal(emptyDayReport.structuredContent.reports[0].stories.length, 0);
    assert.equal(emptyDayReport.structuredContent.reports[0].htmlFilePath, undefined);

    // With recipients configured & story1 completed on todayDate -> shouldSend must be true + HTML file created
    const sendableReport = await client.callTool({
      name: 'get_daily_progress_report',
      arguments: { date: todayDate, writeHtmlFile: true },
    });
    const rep = sendableReport.structuredContent.reports[0];
    assert.equal(rep.shouldSend, true);
    assert.equal(rep.subject, `Daily Sprint Progress (${todayDate})`);
    assert.deepEqual(rep.recipients, ['alice@example.com', 'bob@example.com']);
    assert.equal(rep.stories.length, 1);
    assert.equal(rep.stories[0].title, 'Add login endpoint');
    assert.ok(rep.stories[0].epic.includes('Auth System'));
    assert.ok(rep.stories[0].sprint.includes('Sprint 1'));
    assert.equal(rep.stories[0].priority, 'medium');
    assert.equal(rep.stories[0].status, 'done');
    assert.ok(rep.htmlBody.includes('<table'));
    assert.ok(rep.htmlFilePath && fs.existsSync(rep.htmlFilePath));

    // 14. Verify Story Artifacts attach (base64 upload & generated file) and remove
    const uploadedArt = await client.callTool({
      name: 'add_story_artifact',
      arguments: {
        storyId: story1Id,
        name: 'login-spec.txt',
        fileName: 'login-spec.txt',
        contentBase64: Buffer.from('Login specification v1\n', 'utf8').toString('base64'),
        kind: 'specification',
      },
    });
    assert.equal(uploadedArt.structuredContent.artifact.id, 'ART-1');
    assert.equal(uploadedArt.structuredContent.story.artifacts.length, 1);
    assert.ok(fs.existsSync(uploadedArt.structuredContent.resolvedPath));

    const genDir = path.join(repoDir, '.backlog', 'artifacts', story1Id);
    fs.mkdirSync(genDir, { recursive: true });
    const generatedWireframe = path.join(genDir, 'story-001-ui-wireframe.html');
    fs.writeFileSync(generatedWireframe, '<html><body>Wireframe</body></html>\n', 'utf8');

    const attachedGen = await client.callTool({
      name: 'add_story_artifact',
      arguments: {
        storyId: story1Id,
        name: 'STORY-001 UI Wireframe',
        sourcePath: generatedWireframe,
        kind: 'ui_wireframe',
        generated: true,
      },
    });
    assert.equal(attachedGen.structuredContent.artifact.id, 'ART-2');
    assert.equal(attachedGen.structuredContent.artifact.generated, true);
    assert.equal(attachedGen.structuredContent.story.artifacts.length, 2);

    const removedArt = await client.callTool({
      name: 'remove_story_artifact',
      arguments: {
        storyId: story1Id,
        artifactId: 'ART-1',
      },
    });
    assert.equal(removedArt.structuredContent.story.artifacts.length, 1);
    assert.equal(fs.existsSync(uploadedArt.structuredContent.resolvedPath), false);
  } finally {
    await client.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
    const wtRoot = path.join(path.dirname(repoDir), `${path.basename(repoDir)}-worktrees`);
    fs.rmSync(wtRoot, { recursive: true, force: true });
    fs.rmSync(repoDir, { recursive: true, force: true });
    fs.rmSync(remoteDir, { recursive: true, force: true });
  }
});

test('SprintForge multi-repo support (add, switch, edit name/path, remove preserving .backlog)', async () => {
  assert.ok(fs.existsSync(serverBundle), 'Server bundle must exist');
  assert.ok(fs.existsSync(uiBundle), 'UI single-file bundle must exist');

  const uiHtml = fs.readFileSync(uiBundle, 'utf8');
  assert.ok(uiHtml.includes('Manage Repos'), 'UI bundle should include Manage Repos button');
  assert.ok(uiHtml.includes('Manage Repositories'), 'UI bundle should include Manage Repositories dialog');

  const dataDir = makeTempDir('sf-multi-data-');
  const { repoDir: repoA, remoteDir: remoteA } = initTempGitRepoWithRemote();
  const { repoDir: repoB, remoteDir: remoteB } = initTempGitRepoWithRemote();
  const { repoDir: repoC, remoteDir: remoteC } = initTempGitRepoWithRemote();

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverBundle, '--data-dir', dataDir, '--html', uiBundle],
  });
  const client = new Client({ name: 'sprintforge-multi-test', version: '0.2.0' });

  try {
    await client.connect(transport);

    // 1. Add Repo A and verify .backlog/ files are created
    const initA = await client.callTool({
      name: 'init_or_select_workspace',
      arguments: {
        workspacePath: repoA,
        projectName: 'Alpha Service',
        gitStrategy: 'feature_branch',
      },
    });
    assert.ok(!initA.isError);
    assert.ok(fs.existsSync(path.join(repoA, '.backlog', 'config.json')));
    assert.ok(fs.existsSync(path.join(repoA, '.backlog', 'epics')));
    assert.ok(fs.existsSync(path.join(repoA, '.backlog', 'sprints')));
    assert.ok(fs.existsSync(path.join(repoA, '.backlog', 'stories')));

    await client.callTool({ name: 'create_epic', arguments: { title: 'Alpha Epic' } });
    await client.callTool({ name: 'create_sprint', arguments: { name: 'Alpha Sprint 1' } });
    await client.callTool({ name: 'create_story', arguments: { title: 'Alpha Story 1', status: 'ready' } });

    // 2. Add Repo B (same initialization flow) and create separate backlog items
    const initB = await client.callTool({
      name: 'init_or_select_workspace',
      arguments: {
        workspacePath: repoB,
        projectName: 'Beta App',
        gitStrategy: 'git_worktree',
      },
    });
    assert.ok(!initB.isError);
    assert.ok(fs.existsSync(path.join(repoB, '.backlog', 'config.json')));
    assert.equal(initB.structuredContent.board.workspaces.length, 2);
    assert.deepEqual(
      initB.structuredContent.board.workspaces.map((w) => w.name),
      ['Alpha Service', 'Beta App']
    );
    assert.equal(initB.structuredContent.board.workspaces[0].initialized, true);
    assert.equal(initB.structuredContent.board.workspaces[1].exists, true);

    await client.callTool({ name: 'create_epic', arguments: { title: 'Beta Epic' } });
    await client.callTool({ name: 'create_story', arguments: { title: 'Beta Story 1', status: 'draft' } });
    await client.callTool({ name: 'create_story', arguments: { title: 'Beta Story 2', status: 'queued' } });

    // 3. Switch back to Repo A via get_board_state and verify full isolation & stable ordering
    const switchToA = await client.callTool({
      name: 'get_board_state',
      arguments: { workspacePath: repoA },
    });
    const boardA = switchToA.structuredContent.board;
    assert.equal(boardA.config.projectName, 'Alpha Service');
    assert.equal(boardA.epics.length, 1);
    assert.equal(boardA.epics[0].title, 'Alpha Epic');
    assert.equal(boardA.sprints.length, 1);
    assert.equal(boardA.stories.length, 1);
    assert.equal(boardA.stories[0].title, 'Alpha Story 1');
    assert.deepEqual(
      boardA.workspaces.map((w) => w.name),
      ['Alpha Service', 'Beta App'],
      'Switching repos should preserve stable dropdown order'
    );

    // Switch back to Repo B
    const switchToB = await client.callTool({
      name: 'get_board_state',
      arguments: { workspacePath: repoB },
    });
    const boardB = switchToB.structuredContent.board;
    assert.equal(boardB.config.projectName, 'Beta App');
    assert.equal(boardB.epics[0].title, 'Beta Epic');
    assert.equal(boardB.stories.length, 2);

    // 4. Edit Repo A display name via app_update_workspace and verify .backlog/config.json syncs
    const renamedA = await client.callTool({
      name: 'app_update_workspace',
      arguments: {
        originalPath: repoA,
        name: 'Alpha Platform',
      },
    });
    assert.ok(!renamedA.isError);
    assert.equal(renamedA.structuredContent.workspace.name, 'Alpha Platform');
    assert.equal(renamedA.structuredContent.board.workspaces[0].name, 'Alpha Platform');
    const cfgA = JSON.parse(fs.readFileSync(path.join(repoA, '.backlog', 'config.json'), 'utf8'));
    assert.equal(cfgA.projectName, 'Alpha Platform');

    // 5. Edit Repo B path -> Repo C with initIfMissing: true
    const movedB = await client.callTool({
      name: 'app_update_workspace',
      arguments: {
        originalPath: repoB,
        workspacePath: repoC,
        name: 'Gamma App',
        initIfMissing: true,
      },
    });
    assert.ok(!movedB.isError);
    assert.equal(movedB.structuredContent.board.workspacePath, path.resolve(repoC));
    assert.equal(movedB.structuredContent.board.config.projectName, 'Gamma App');
    assert.ok(fs.existsSync(path.join(repoC, '.backlog', 'config.json')));
    assert.deepEqual(
      movedB.structuredContent.board.workspaces.map((w) => w.name),
      ['Alpha Platform', 'Gamma App']
    );

    // 6. Remove active repo (Repo C) via app_remove_workspace -> falls back to Repo A & preserves .backlog/ on disk
    const removedC = await client.callTool({
      name: 'app_remove_workspace',
      arguments: { workspacePath: repoC },
    });
    assert.ok(!removedC.isError);
    assert.equal(removedC.structuredContent.board.workspaces.length, 1);
    assert.equal(removedC.structuredContent.board.workspacePath, path.resolve(repoA));
    assert.equal(removedC.structuredContent.board.config.projectName, 'Alpha Platform');
    assert.ok(
      fs.existsSync(path.join(repoC, '.backlog', 'config.json')),
      'Removing a repo from SprintForge must leave .backlog/ intact on disk'
    );
  } finally {
    await client.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
    for (const d of [repoA, remoteA, repoB, remoteB, repoC, remoteC]) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  }
});

test('SprintForge Model & Thinking Level settings (AC-1, AC-2, fallback, schema validation, backwards compatibility)', async () => {
  assert.ok(fs.existsSync(serverBundle), 'Server bundle must exist');
  assert.ok(fs.existsSync(uiBundle), 'UI single-file bundle must exist');

  // UI bundle assertions
  const uiHtml = fs.readFileSync(uiBundle, 'utf8');
  for (const expectedText of [
    '<Use Repo default>',
    '<Use Conversation default>',
    'Gemini Neon',
    'Gemini Carbon',
    'Gemini Helium',
    'Gemini Hydrogen',
  ]) {
    assert.ok(uiHtml.includes(expectedText), `UI bundle should include "${expectedText}"`);
  }

  const dataDir = makeTempDir('sf-model-data-');
  const { repoDir, remoteDir } = initTempGitRepoWithRemote();

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverBundle, '--data-dir', dataDir, '--html', uiBundle],
  });
  const client = new Client({ name: 'sprintforge-model-test', version: '0.2.0' });

  async function assertToolRejected(name, args, message) {
    let rejected = false;
    try {
      const res = await client.callTool({ name, arguments: args });
      if (res.isError) rejected = true;
    } catch {
      rejected = true;
    }
    assert.equal(rejected, true, message);
  }

  try {
    await client.connect(transport);

    // 1. AC-1: New Repos default to conversation_default for Model and Thinking Level
    const initRes = await client.callTool({
      name: 'init_or_select_workspace',
      arguments: {
        workspacePath: repoDir,
        projectName: 'ModelTestRepo',
      },
    });
    assert.ok(!initRes.isError);
    assert.equal(initRes.structuredContent.board.config.model, 'conversation_default');
    assert.equal(initRes.structuredContent.board.config.thinkingLevel, 'conversation_default');
    assert.equal(initRes.structuredContent.board.workspaces[0].model, 'conversation_default');
    assert.equal(initRes.structuredContent.board.workspaces[0].thinkingLevel, 'conversation_default');

    const diskConfig = JSON.parse(fs.readFileSync(path.join(repoDir, '.backlog', 'config.json'), 'utf8'));
    assert.equal(diskConfig.model, 'conversation_default');
    assert.equal(diskConfig.thinkingLevel, 'conversation_default');

    // 2. Dropdown/Schema exclusion rules
    await assertToolRejected(
      'update_project_config',
      { model: 'repo_default' },
      'update_project_config must reject model: repo_default'
    );
    await assertToolRejected(
      'update_project_config',
      { thinkingLevel: 'repo_default' },
      'update_project_config must reject thinkingLevel: repo_default'
    );
    await assertToolRejected(
      'create_story',
      { title: 'Invalid model story', model: 'conversation_default' },
      'create_story must reject model: conversation_default'
    );
    await assertToolRejected(
      'create_story',
      { title: 'Invalid thinking story', thinkingLevel: 'conversation_default' },
      'create_story must reject thinkingLevel: conversation_default'
    );

    // 3. AC-2: Resolution across all combinations via get_next_queued_story
    const repoSetRes = await client.callTool({
      name: 'update_project_config',
      arguments: { model: 'Gemini Helium', thinkingLevel: 'medium' },
    });
    assert.ok(!repoSetRes.isError);
    assert.equal(repoSetRes.structuredContent.config.model, 'Gemini Helium');
    assert.equal(repoSetRes.structuredContent.config.thinkingLevel, 'medium');

    // Story 1: both repo_default
    const s1 = (
      await client.callTool({
        name: 'create_story',
        arguments: { title: 'Both inherited', status: 'queued', model: 'repo_default', thinkingLevel: 'repo_default' },
      })
    ).structuredContent.story;
    // Story 2: model repo_default, thinking xhigh
    const s2 = (
      await client.callTool({
        name: 'create_story',
        arguments: { title: 'Model inherited, thinking xhigh', status: 'queued', model: 'repo_default', thinkingLevel: 'xhigh' },
      })
    ).structuredContent.story;
    // Story 3: model Gemini Carbon, thinking repo_default
    const s3 = (
      await client.callTool({
        name: 'create_story',
        arguments: { title: 'Carbon + thinking inherited', status: 'queued', model: 'Gemini Carbon', thinkingLevel: 'repo_default' },
      })
    ).structuredContent.story;
    // Story 4: model Gemini Carbon, thinking xhigh (fallback to High)
    const s4 = (
      await client.callTool({
        name: 'create_story',
        arguments: { title: 'Carbon + xhigh fallback', status: 'queued', model: 'Gemini Carbon', thinkingLevel: 'xhigh' },
      })
    ).structuredContent.story;

    // Check Story 1 at front of queue
    const peek1 = await client.callTool({ name: 'get_next_queued_story', arguments: {} });
    assert.equal(peek1.structuredContent.story.id, s1.id);
    assert.equal(peek1.structuredContent.effectiveModelConfig.effectiveModel, 'Gemini Helium');
    assert.equal(peek1.structuredContent.effectiveModelConfig.effectiveThinkingLevel, 'medium');
    assert.equal(peek1.structuredContent.effectiveModelConfig.subagentModel, 'Gemini Helium (Medium)');
    assert.equal(peek1.structuredContent.effectiveModelConfig.xhighFallbackApplied, false);

    // Move Story 2 to front
    await client.callTool({ name: 'reorder_queue', arguments: { orderedStoryIds: [s2.id, s1.id, s3.id, s4.id] } });
    const peek2 = await client.callTool({ name: 'get_next_queued_story', arguments: {} });
    assert.equal(peek2.structuredContent.story.id, s2.id);
    assert.equal(peek2.structuredContent.effectiveModelConfig.effectiveModel, 'Gemini Helium');
    assert.equal(peek2.structuredContent.effectiveModelConfig.effectiveThinkingLevel, 'xhigh');
    assert.equal(peek2.structuredContent.effectiveModelConfig.subagentModel, 'Gemini Helium (XHigh)');
    assert.equal(peek2.structuredContent.effectiveModelConfig.xhighFallbackApplied, false);

    // Move Story 3 to front
    await client.callTool({ name: 'reorder_queue', arguments: { orderedStoryIds: [s3.id, s1.id, s2.id, s4.id] } });
    const peek3 = await client.callTool({ name: 'get_next_queued_story', arguments: {} });
    assert.equal(peek3.structuredContent.story.id, s3.id);
    assert.equal(peek3.structuredContent.effectiveModelConfig.effectiveModel, 'Gemini Carbon');
    assert.equal(peek3.structuredContent.effectiveModelConfig.effectiveThinkingLevel, 'medium');
    assert.equal(peek3.structuredContent.effectiveModelConfig.subagentModel, 'Gemini Carbon (Medium)');
    assert.equal(peek3.structuredContent.effectiveModelConfig.xhighFallbackApplied, false);

    // Move Story 4 to front (Gemini Carbon + xhigh -> fallback to (High))
    await client.callTool({ name: 'reorder_queue', arguments: { orderedStoryIds: [s4.id, s1.id, s2.id, s3.id] } });
    const peek4 = await client.callTool({ name: 'get_next_queued_story', arguments: {} });
    assert.equal(peek4.structuredContent.story.id, s4.id);
    assert.equal(peek4.structuredContent.effectiveModelConfig.effectiveModel, 'Gemini Carbon');
    assert.equal(peek4.structuredContent.effectiveModelConfig.effectiveThinkingLevel, 'xhigh');
    assert.equal(peek4.structuredContent.effectiveModelConfig.xhighFallbackApplied, true);
    assert.equal(peek4.structuredContent.effectiveModelConfig.thinkingSuffix, '(High)');
    assert.equal(peek4.structuredContent.effectiveModelConfig.subagentModel, 'Gemini Carbon (High)');

    // Move Story 1 back to front and test conversation_default combinations
    await client.callTool({ name: 'reorder_queue', arguments: { orderedStoryIds: [s1.id, s2.id, s3.id, s4.id] } });

    await client.callTool({
      name: 'update_project_config',
      arguments: { model: 'conversation_default', thinkingLevel: 'high' },
    });
    const peekConvModel = await client.callTool({ name: 'get_next_queued_story', arguments: {} });
    assert.equal(peekConvModel.structuredContent.effectiveModelConfig.effectiveModel, 'conversation_default');
    assert.equal(peekConvModel.structuredContent.effectiveModelConfig.effectiveThinkingLevel, 'high');
    assert.equal(peekConvModel.structuredContent.effectiveModelConfig.thinkingSuffix, '(High)');
    assert.equal(peekConvModel.structuredContent.effectiveModelConfig.subagentModel, undefined);

    await client.callTool({
      name: 'update_project_config',
      arguments: { model: 'Gemini Hydrogen', thinkingLevel: 'conversation_default' },
    });
    const peekConvThinking = await client.callTool({ name: 'get_next_queued_story', arguments: {} });
    assert.equal(peekConvThinking.structuredContent.effectiveModelConfig.effectiveModel, 'Gemini Hydrogen');
    assert.equal(peekConvThinking.structuredContent.effectiveModelConfig.effectiveThinkingLevel, 'conversation_default');
    assert.equal(peekConvThinking.structuredContent.effectiveModelConfig.thinkingSuffix, undefined);
    assert.equal(peekConvThinking.structuredContent.effectiveModelConfig.subagentModel, undefined);

    await client.callTool({
      name: 'update_project_config',
      arguments: { model: 'conversation_default', thinkingLevel: 'conversation_default' },
    });
    const peekBothConv = await client.callTool({ name: 'get_next_queued_story', arguments: {} });
    assert.equal(peekBothConv.structuredContent.effectiveModelConfig.effectiveModel, 'conversation_default');
    assert.equal(peekBothConv.structuredContent.effectiveModelConfig.effectiveThinkingLevel, 'conversation_default');
    assert.equal(peekBothConv.structuredContent.effectiveModelConfig.thinkingSuffix, undefined);
    assert.equal(peekBothConv.structuredContent.effectiveModelConfig.subagentModel, undefined);

    // 4. Repo Edit persistence via app_update_workspace
    const wsUpdate = await client.callTool({
      name: 'app_update_workspace',
      arguments: {
        originalPath: repoDir,
        model: 'Gemini Neon',
        thinkingLevel: 'low',
      },
    });
    assert.ok(!wsUpdate.isError);
    assert.equal(wsUpdate.structuredContent.board.config.model, 'Gemini Neon');
    assert.equal(wsUpdate.structuredContent.board.config.thinkingLevel, 'low');
    assert.equal(wsUpdate.structuredContent.board.workspaces[0].model, 'Gemini Neon');
    assert.equal(wsUpdate.structuredContent.board.workspaces[0].thinkingLevel, 'low');
    const diskConfigAfterWsEdit = JSON.parse(
      fs.readFileSync(path.join(repoDir, '.backlog', 'config.json'), 'utf8')
    );
    assert.equal(diskConfigAfterWsEdit.model, 'Gemini Neon');
    assert.equal(diskConfigAfterWsEdit.thinkingLevel, 'low');

    // 5. Backwards compatibility with legacy config.json and legacy story .md
    const legacyConfig = { ...diskConfigAfterWsEdit };
    delete legacyConfig.model;
    delete legacyConfig.thinkingLevel;
    fs.writeFileSync(
      path.join(repoDir, '.backlog', 'config.json'),
      JSON.stringify(legacyConfig, null, 2) + '\n',
      'utf8'
    );

    const legacyStoryMd = [
      '---',
      'id: STORY-099',
      'title: Legacy Story Without Model',
      'status: ready',
      'priority: medium',
      'thinkingLevel: high',
      'labels: []',
      'acceptanceCriteria: []',
      'validationCommands: []',
      'createdAt: 2025-01-01T00:00:00.000Z',
      'updatedAt: 2025-01-01T00:00:00.000Z',
      '---',
      '',
      'Legacy story body.',
      '',
    ].join('\n');
    fs.writeFileSync(path.join(repoDir, '.backlog', 'stories', 'STORY-099.md'), legacyStoryMd, 'utf8');

    const legacyBoardRes = await client.callTool({ name: 'get_board_state', arguments: {} });
    const legacyBoard = legacyBoardRes.structuredContent.board;
    assert.equal(legacyBoard.config.model, 'conversation_default');
    assert.equal(legacyBoard.config.thinkingLevel, 'conversation_default');
    const legacyStory = legacyBoard.stories.find((s) => s.id === 'STORY-099');
    assert.ok(legacyStory, 'Legacy STORY-099 should be loaded');
    assert.equal(legacyStory.model, 'repo_default');
    assert.equal(legacyStory.thinkingLevel, 'high');
  } finally {
    await client.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(repoDir, { recursive: true, force: true });
    fs.rmSync(remoteDir, { recursive: true, force: true });
  }
});

test('SprintForge Planning & Development Strategy settings (AC-1, AC-2, defaults, schema validation, stage transitions, backwards compatibility)', async () => {
  assert.ok(fs.existsSync(serverBundle), 'Server bundle must exist');
  assert.ok(fs.existsSync(uiBundle), 'UI single-file bundle must exist');

  // 1. UI bundle label & prompt assertions
  const uiHtml = fs.readFileSync(uiBundle, 'utf8');
  for (const expectedText of [
    'Planning Strategy',
    'Development Strategy',
    '<Use Repo default>',
    '[Recommended] Plan and Verify iteratively',
    'Plan and Verify (cancel if verification fails)',
    'Plan only',
    'No planning',
    '[Recommended] Develop, Build and Verify iteratively',
    'Develop, Build and Verify (cancel if verification fails)',
    'Develop and Build only',
    'cancel/stop processing',
    'Skip Planning',
    'Skip Plan Verification',
    'Skip Code Verification',
  ]) {
    assert.ok(uiHtml.includes(expectedText), `UI bundle should include "${expectedText}"`);
  }

  // 2. Plugin docs assertions
  const executeSkillMd = fs.readFileSync(
    path.join(rootDir, 'plugin', 'skills', 'sprintforge-execute', 'SKILL.md'),
    'utf8'
  );
  const rulesMd = fs.readFileSync(path.join(rootDir, 'plugin', 'rules', 'AGENTS.md'), 'utf8');
  const developerAgentMd = fs.readFileSync(
    path.join(rootDir, 'plugin', 'agents', 'story-developer.md'),
    'utf8'
  );
  const verifierAgentMd = fs.readFileSync(
    path.join(rootDir, 'plugin', 'agents', 'story-verifier.md'),
    'utf8'
  );
  const releaserAgentMd = fs.readFileSync(
    path.join(rootDir, 'plugin', 'agents', 'story-releaser.md'),
    'utf8'
  );

  for (const token of [
    'plan_verify_iterative',
    'plan_verify_once',
    'plan_only',
    'no_planning',
    'develop_build_verify_iterative',
    'develop_build_verify_once',
    'develop_build_only',
  ]) {
    assert.ok(executeSkillMd.includes(token), `sprintforge-execute SKILL.md should document "${token}"`);
    assert.ok(rulesMd.includes(token), `plugin/rules/AGENTS.md should document "${token}"`);
  }

  for (const token of ['plan_only', 'no_planning']) {
    assert.ok(developerAgentMd.includes(token), `story-developer.md should handle "${token}"`);
    assert.ok(verifierAgentMd.includes(token), `story-verifier.md should handle "${token}"`);
  }
  assert.ok(
    releaserAgentMd.includes('Planning Strategy') && releaserAgentMd.includes('Development Strategy'),
    'story-releaser.md should reflect strategy-aware preconditions'
  );

  const dataDir = makeTempDir('sf-strategy-data-');
  const { repoDir, remoteDir } = initTempGitRepoWithRemote();

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverBundle, '--data-dir', dataDir, '--html', uiBundle],
  });
  const client = new Client({ name: 'sprintforge-strategy-test', version: '0.2.0' });

  async function assertToolRejected(name, args, message) {
    let rejected = false;
    try {
      const res = await client.callTool({ name, arguments: args });
      if (res.isError) rejected = true;
    } catch {
      rejected = true;
    }
    assert.equal(rejected, true, message);
  }

  try {
    await client.connect(transport);

    // 3. Repo defaults on initialization
    const initRes = await client.callTool({
      name: 'init_or_select_workspace',
      arguments: {
        workspacePath: repoDir,
        projectName: 'StrategyTestRepo',
      },
    });
    assert.ok(!initRes.isError);
    assert.equal(initRes.structuredContent.board.config.planningStrategy, 'plan_verify_iterative');
    assert.equal(initRes.structuredContent.board.config.developmentStrategy, 'develop_build_verify_iterative');
    assert.equal(initRes.structuredContent.board.workspaces[0].planningStrategy, 'plan_verify_iterative');
    assert.equal(initRes.structuredContent.board.workspaces[0].developmentStrategy, 'develop_build_verify_iterative');

    const diskConfig = JSON.parse(fs.readFileSync(path.join(repoDir, '.backlog', 'config.json'), 'utf8'));
    assert.equal(diskConfig.planningStrategy, 'plan_verify_iterative');
    assert.equal(diskConfig.developmentStrategy, 'develop_build_verify_iterative');

    // 4. Story defaults on creation
    const defaultStoryRes = await client.callTool({
      name: 'create_story',
      arguments: { title: 'Default Strategy Story', status: 'queued' },
    });
    assert.ok(!defaultStoryRes.isError);
    const sDefault = defaultStoryRes.structuredContent.story;
    assert.equal(sDefault.planningStrategy, 'repo_default');
    assert.equal(sDefault.developmentStrategy, 'repo_default');

    // 5. Strict Zod schema validation
    await assertToolRejected(
      'init_or_select_workspace',
      { workspacePath: repoDir, planningStrategy: 'repo_default' },
      'init_or_select_workspace must reject planningStrategy: repo_default'
    );
    await assertToolRejected(
      'init_or_select_workspace',
      { workspacePath: repoDir, developmentStrategy: 'repo_default' },
      'init_or_select_workspace must reject developmentStrategy: repo_default'
    );
    await assertToolRejected(
      'init_or_select_workspace',
      { workspacePath: repoDir, planningStrategy: 'invalid_plan' },
      'init_or_select_workspace must reject invalid planningStrategy'
    );
    await assertToolRejected(
      'update_project_config',
      { planningStrategy: 'repo_default' },
      'update_project_config must reject planningStrategy: repo_default'
    );
    await assertToolRejected(
      'update_project_config',
      { developmentStrategy: 'repo_default' },
      'update_project_config must reject developmentStrategy: repo_default'
    );
    await assertToolRejected(
      'update_project_config',
      { developmentStrategy: 'invalid_dev' },
      'update_project_config must reject invalid developmentStrategy'
    );
    await assertToolRejected(
      'app_update_workspace',
      { originalPath: repoDir, planningStrategy: 'repo_default' },
      'app_update_workspace must reject planningStrategy: repo_default'
    );
    await assertToolRejected(
      'app_update_workspace',
      { originalPath: repoDir, developmentStrategy: 'repo_default' },
      'app_update_workspace must reject developmentStrategy: repo_default'
    );
    await assertToolRejected(
      'app_update_workspace',
      { originalPath: repoDir, planningStrategy: 'bogus_plan' },
      'app_update_workspace must reject invalid planningStrategy'
    );
    await assertToolRejected(
      'create_story',
      { title: 'Invalid Plan Strategy', planningStrategy: 'bogus_plan' },
      'create_story must reject invalid planningStrategy'
    );
    await assertToolRejected(
      'create_story',
      { title: 'Invalid Dev Strategy', developmentStrategy: 'bogus_dev' },
      'create_story must reject invalid developmentStrategy'
    );
    await assertToolRejected(
      'update_story',
      { id: sDefault.id, planningStrategy: 'bogus_plan' },
      'update_story must reject invalid planningStrategy'
    );
    await assertToolRejected(
      'update_story',
      { id: sDefault.id, developmentStrategy: 'bogus_dev' },
      'update_story must reject invalid developmentStrategy'
    );

    // 6. AC-1 & AC-2 effective resolution via get_next_queued_story
    // Case A: Both inherited from Repo defaults (plan_verify_iterative / develop_build_verify_iterative)
    const peekDefault = await client.callTool({ name: 'get_next_queued_story', arguments: {} });
    assert.equal(peekDefault.structuredContent.story.id, sDefault.id);
    assert.deepEqual(peekDefault.structuredContent.effectivePipelineStrategies, {
      storyPlanningStrategy: 'repo_default',
      storyDevelopmentStrategy: 'repo_default',
      storyAmbiguityStrategy: 'repo_default',
      repoPlanningStrategy: 'plan_verify_iterative',
      repoDevelopmentStrategy: 'develop_build_verify_iterative',
      repoAmbiguityStrategy: 'ask_user',
      effectivePlanningStrategy: 'plan_verify_iterative',
      effectiveDevelopmentStrategy: 'develop_build_verify_iterative',
      effectiveAmbiguityStrategy: 'ask_user',
      runPlanner: true,
      runPlanVerifier: true,
      iteratePlanVerification: true,
      runCodeVerifier: true,
      iterateCodeVerification: true,
      iterateBuildFixes: true,
      askUserOnAmbiguity: true,
    });
    const peekDefaultText = peekDefault.content[0].text;
    assert.ok(
      peekDefaultText.includes('Planning Strategy: <Use Repo default> (effective: [Recommended] Plan and Verify iteratively)'),
      'summarizeStory should annotate inherited effective Planning Strategy'
    );
    assert.ok(
      peekDefaultText.includes('Development Strategy: <Use Repo default> (effective: [Recommended] Develop, Build and Verify iteratively)'),
      'summarizeStory should annotate inherited effective Development Strategy'
    );

    // Case B: Both inherited after Repo config updated to plan_verify_once / develop_build_verify_once
    const cfgOnceRes = await client.callTool({
      name: 'update_project_config',
      arguments: {
        planningStrategy: 'plan_verify_once',
        developmentStrategy: 'develop_build_verify_once',
      },
    });
    assert.ok(!cfgOnceRes.isError);
    assert.equal(cfgOnceRes.structuredContent.config.planningStrategy, 'plan_verify_once');
    assert.equal(cfgOnceRes.structuredContent.config.developmentStrategy, 'develop_build_verify_once');

    const peekOnce = await client.callTool({ name: 'get_next_queued_story', arguments: {} });
    assert.deepEqual(peekOnce.structuredContent.effectivePipelineStrategies, {
      storyPlanningStrategy: 'repo_default',
      storyDevelopmentStrategy: 'repo_default',
      storyAmbiguityStrategy: 'repo_default',
      repoPlanningStrategy: 'plan_verify_once',
      repoDevelopmentStrategy: 'develop_build_verify_once',
      repoAmbiguityStrategy: 'ask_user',
      effectivePlanningStrategy: 'plan_verify_once',
      effectiveDevelopmentStrategy: 'develop_build_verify_once',
      effectiveAmbiguityStrategy: 'ask_user',
      runPlanner: true,
      runPlanVerifier: true,
      iteratePlanVerification: false,
      runCodeVerifier: true,
      iterateCodeVerification: false,
      iterateBuildFixes: false,
      askUserOnAmbiguity: true,
    });
    const peekOnceText = peekOnce.content[0].text;
    assert.ok(
      peekOnceText.includes('Planning Strategy: <Use Repo default> (effective: Plan and Verify (cancel if verification fails))'),
      'summarizeStory should reflect updated inherited Planning Strategy'
    );
    assert.ok(
      peekOnceText.includes('Development Strategy: <Use Repo default> (effective: Develop, Build and Verify (cancel if verification fails))'),
      'summarizeStory should reflect updated inherited Development Strategy'
    );

    // Case C: Story overriding planningStrategy: 'plan_only' while inheriting developmentStrategy: 'repo_default'
    const sPlanOnly = (
      await client.callTool({
        name: 'create_story',
        arguments: {
          title: 'Plan Only Override Story',
          status: 'queued',
          planningStrategy: 'plan_only',
          developmentStrategy: 'repo_default',
        },
      })
    ).structuredContent.story;

    // Case D: Story overriding planningStrategy: 'no_planning' and developmentStrategy: 'develop_build_only'
    const sNoPlanBuildOnly = (
      await client.callTool({
        name: 'create_story',
        arguments: {
          title: 'No Plan Build Only Story',
          status: 'queued',
          planningStrategy: 'no_planning',
          developmentStrategy: 'develop_build_only',
        },
      })
    ).structuredContent.story;

    await client.callTool({
      name: 'reorder_queue',
      arguments: { orderedStoryIds: [sPlanOnly.id, sNoPlanBuildOnly.id, sDefault.id] },
    });
    const peekPlanOnly = await client.callTool({ name: 'get_next_queued_story', arguments: {} });
    assert.equal(peekPlanOnly.structuredContent.story.id, sPlanOnly.id);
    assert.deepEqual(peekPlanOnly.structuredContent.effectivePipelineStrategies, {
      storyPlanningStrategy: 'plan_only',
      storyDevelopmentStrategy: 'repo_default',
      storyAmbiguityStrategy: 'repo_default',
      repoPlanningStrategy: 'plan_verify_once',
      repoDevelopmentStrategy: 'develop_build_verify_once',
      repoAmbiguityStrategy: 'ask_user',
      effectivePlanningStrategy: 'plan_only',
      effectiveDevelopmentStrategy: 'develop_build_verify_once',
      effectiveAmbiguityStrategy: 'ask_user',
      runPlanner: true,
      runPlanVerifier: false,
      iteratePlanVerification: false,
      runCodeVerifier: true,
      iterateCodeVerification: false,
      iterateBuildFixes: false,
      askUserOnAmbiguity: true,
    });
    assert.ok(
      peekPlanOnly.content[0].text.includes('Planning Strategy: Plan only |'),
      'summarizeStory should show explicit Planning Strategy without effective annotation'
    );

    await client.callTool({
      name: 'reorder_queue',
      arguments: { orderedStoryIds: [sNoPlanBuildOnly.id, sPlanOnly.id, sDefault.id] },
    });
    const peekNoPlan = await client.callTool({ name: 'get_next_queued_story', arguments: {} });
    assert.equal(peekNoPlan.structuredContent.story.id, sNoPlanBuildOnly.id);
    assert.deepEqual(peekNoPlan.structuredContent.effectivePipelineStrategies, {
      storyPlanningStrategy: 'no_planning',
      storyDevelopmentStrategy: 'develop_build_only',
      storyAmbiguityStrategy: 'repo_default',
      repoPlanningStrategy: 'plan_verify_once',
      repoDevelopmentStrategy: 'develop_build_verify_once',
      repoAmbiguityStrategy: 'ask_user',
      effectivePlanningStrategy: 'no_planning',
      effectiveDevelopmentStrategy: 'develop_build_only',
      effectiveAmbiguityStrategy: 'ask_user',
      runPlanner: false,
      runPlanVerifier: false,
      iteratePlanVerification: false,
      runCodeVerifier: false,
      iterateCodeVerification: false,
      iterateBuildFixes: true,
      askUserOnAmbiguity: true,
    });

    // Verify update_story accepts all valid strategies
    const updatedStoryRes = await client.callTool({
      name: 'update_story',
      arguments: {
        id: sDefault.id,
        planningStrategy: 'plan_verify_iterative',
        developmentStrategy: 'develop_build_verify_iterative',
      },
    });
    assert.ok(!updatedStoryRes.isError);
    assert.equal(updatedStoryRes.structuredContent.story.planningStrategy, 'plan_verify_iterative');
    assert.equal(updatedStoryRes.structuredContent.story.developmentStrategy, 'develop_build_verify_iterative');

    // 7. Backend stage transitions honoring Planning Strategy
    // 7a. prepare_story_git on no_planning -> pipelineStage === 'developing'
    const prepNoPlan = await client.callTool({
      name: 'prepare_story_git',
      arguments: { storyId: sNoPlanBuildOnly.id, requireFeatureBranch: true },
    });
    assert.ok(!prepNoPlan.isError);
    assert.equal(prepNoPlan.structuredContent.gitResult.ok, true);
    assert.equal(prepNoPlan.structuredContent.story.pipelineStage, 'developing');

    // 7b. prepare_story_git on plan_only -> 'planning', then save_story_plan (default stage) -> 'developing'
    const prepPlanOnly = await client.callTool({
      name: 'prepare_story_git',
      arguments: { storyId: sPlanOnly.id, requireFeatureBranch: true },
    });
    assert.ok(!prepPlanOnly.isError);
    assert.equal(prepPlanOnly.structuredContent.story.pipelineStage, 'planning');

    const savePlanOnlyRes = await client.callTool({
      name: 'save_story_plan',
      arguments: { storyId: sPlanOnly.id, planMarkdown: '# Plan for plan_only story' },
    });
    assert.ok(!savePlanOnlyRes.isError);
    assert.equal(savePlanOnlyRes.structuredContent.story.pipelineStage, 'developing');

    // 7c. save_story_plan on plan_verify_iterative / plan_verify_once -> 'verifying_plan'
    const savePlanVerifyRes = await client.callTool({
      name: 'save_story_plan',
      arguments: { storyId: sDefault.id, planMarkdown: '# Plan for plan_verify_iterative story' },
    });
    assert.ok(!savePlanVerifyRes.isError);
    assert.equal(savePlanVerifyRes.structuredContent.story.pipelineStage, 'verifying_plan');

    // Also test plan_verify_once (via repo_default inheritance)
    const sInheritedOnce = (
      await client.callTool({
        name: 'create_story',
        arguments: { title: 'Inherited Plan Verify Once', status: 'ready' },
      })
    ).structuredContent.story;
    const savePlanVerifyOnceRes = await client.callTool({
      name: 'save_story_plan',
      arguments: { storyId: sInheritedOnce.id, planMarkdown: '# Plan for plan_verify_once story' },
    });
    assert.ok(!savePlanVerifyOnceRes.isError);
    assert.equal(savePlanVerifyOnceRes.structuredContent.story.pipelineStage, 'verifying_plan');

    // 8. Repo Edit persistence via app_update_workspace
    const wsUpdate = await client.callTool({
      name: 'app_update_workspace',
      arguments: {
        originalPath: repoDir,
        planningStrategy: 'no_planning',
        developmentStrategy: 'develop_build_only',
      },
    });
    assert.ok(!wsUpdate.isError);
    assert.equal(wsUpdate.structuredContent.board.config.planningStrategy, 'no_planning');
    assert.equal(wsUpdate.structuredContent.board.config.developmentStrategy, 'develop_build_only');
    assert.equal(wsUpdate.structuredContent.board.workspaces[0].planningStrategy, 'no_planning');
    assert.equal(wsUpdate.structuredContent.board.workspaces[0].developmentStrategy, 'develop_build_only');

    const diskConfigAfterWsEdit = JSON.parse(
      fs.readFileSync(path.join(repoDir, '.backlog', 'config.json'), 'utf8')
    );
    assert.equal(diskConfigAfterWsEdit.planningStrategy, 'no_planning');
    assert.equal(diskConfigAfterWsEdit.developmentStrategy, 'develop_build_only');

    // 9. Backwards compatibility with legacy config.json and legacy story .md
    const legacyConfig = { ...diskConfigAfterWsEdit };
    delete legacyConfig.planningStrategy;
    delete legacyConfig.developmentStrategy;
    fs.writeFileSync(
      path.join(repoDir, '.backlog', 'config.json'),
      JSON.stringify(legacyConfig, null, 2) + '\n',
      'utf8'
    );

    const legacyStoryMd = [
      '---',
      'id: STORY-099',
      'title: Legacy Story Without Strategies',
      'status: ready',
      'priority: medium',
      'labels: []',
      'acceptanceCriteria: []',
      'validationCommands: []',
      'createdAt: 2025-01-01T00:00:00.000Z',
      'updatedAt: 2025-01-01T00:00:00.000Z',
      '---',
      '',
      'Legacy story body.',
      '',
    ].join('\n');
    fs.writeFileSync(path.join(repoDir, '.backlog', 'stories', 'STORY-099.md'), legacyStoryMd, 'utf8');

    const legacyBoardRes = await client.callTool({ name: 'get_board_state', arguments: {} });
    const legacyBoard = legacyBoardRes.structuredContent.board;
    assert.equal(legacyBoard.config.planningStrategy, 'plan_verify_iterative');
    assert.equal(legacyBoard.config.developmentStrategy, 'develop_build_verify_iterative');
    const legacyStory = legacyBoard.stories.find((s) => s.id === 'STORY-099');
    assert.ok(legacyStory, 'Legacy STORY-099 should be loaded');
    assert.equal(legacyStory.planningStrategy, 'repo_default');
    assert.equal(legacyStory.developmentStrategy, 'repo_default');
  } finally {
    await client.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(repoDir, { recursive: true, force: true });
    fs.rmSync(remoteDir, { recursive: true, force: true });
  }
});

test('SprintForge Epic artifacts & auto-generate dependency-ordered User Stories (AC-1 through AC-6)', async () => {
  assert.ok(fs.existsSync(serverBundle), 'Server bundle must exist');
  assert.ok(fs.existsSync(uiBundle), 'UI single-file bundle must exist');

  // 1. UI bundle assertions (AC-1, AC-2, AC-3, AC-4, AC-5)
  const uiHtml = fs.readFileSync(uiBundle, 'utf8');
  for (const snippet of [
    'Edit Epic',
    '+ Attach File',
    'add_epic_artifact',
    'remove_epic_artifact',
    'Generate Stories',
    'Initial Story Status',
    'Target Sprint',
    '(Backlog / None)',
    'Dispatch Target',
    'Current Chat',
    'Background Chat',
    'Run completeness & dependency-ordering self-audit before creating stories',
    'epic-story-generator',
    'strict dependency/execution order',
    'Do NOT queue or auto-execute',
    'Plan Stories with AI',
  ]) {
    assert.ok(uiHtml.includes(snippet), `UI bundle should contain "${snippet}"`);
  }

  // 2. Plugin agent, skill, and rule sync assertions (AC-3, AC-4, AC-5)
  const generatorAgentMd = fs.readFileSync(
    path.join(rootDir, 'plugin', 'agents', 'epic-story-generator.md'),
    'utf8'
  );
  for (const snippet of [
    'name: epic-story-generator',
    'subagent: true',
    'mainAgent: false',
    'attached Epic artifacts',
    'repository',
    '.backlog/',
    'duplicate',
    'dependency',
    'Self-Audit: skipped (disabled)',
    'Never queue or auto-execute',
  ]) {
    assert.ok(
      generatorAgentMd.toLowerCase().includes(snippet.toLowerCase()),
      `epic-story-generator.md should include "${snippet}"`
    );
  }

  const planSkillMd = fs.readFileSync(
    path.join(rootDir, 'plugin', 'skills', 'sprintforge-plan', 'SKILL.md'),
    'utf8'
  );
  for (const snippet of [
    'add_epic_artifact',
    'remove_epic_artifact',
    'epic-story-generator',
    'create_story',
    'open_board',
    'board.config.model',
    'board.config.thinkingLevel',
    'epic.artifacts',
    'duplicate',
    'Never queue or auto-execute',
  ]) {
    assert.ok(planSkillMd.includes(snippet), `sprintforge-plan/SKILL.md should include "${snippet}"`);
  }

  const rulesMd = fs.readFileSync(path.join(rootDir, 'plugin', 'rules', 'AGENTS.md'), 'utf8');
  for (const snippet of [
    'add_epic_artifact',
    'remove_epic_artifact',
    'epic.artifacts',
    'epic-story-generator',
    'never queue or auto-execute',
  ]) {
    assert.ok(
      rulesMd.toLowerCase().includes(snippet.toLowerCase()),
      `plugin/rules/AGENTS.md should include "${snippet}"`
    );
  }

  // 3. MCP Server E2E tests for Epic artifacts & legacy backwards compatibility (AC-1)
  const dataDir = makeTempDir('sf-epic-art-data-');
  const { repoDir, remoteDir } = initTempGitRepoWithRemote();
  const externalDir = makeTempDir('sf-epic-art-ext-');
  const externalFile = path.join(externalDir, 'external-notes.txt');
  fs.writeFileSync(externalFile, 'External epic architecture notes.\n', 'utf8');

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverBundle, '--data-dir', dataDir, '--html', uiBundle],
  });
  const client = new Client({ name: 'sprintforge-epic-artifacts-test', version: '0.2.0' });

  try {
    await client.connect(transport);

    const toolsRes = await client.listTools();
    const toolNames = new Set(toolsRes.tools.map((t) => t.name));
    assert.ok(toolNames.has('add_epic_artifact'), 'add_epic_artifact tool must be registered');
    assert.ok(toolNames.has('remove_epic_artifact'), 'remove_epic_artifact tool must be registered');

    await client.callTool({
      name: 'init_or_select_workspace',
      arguments: { workspacePath: repoDir, projectName: 'EpicArtifactProj' },
    });

    const createEpicRes = await client.callTool({
      name: 'create_epic',
      arguments: {
        title: 'Epic With Reference Artifacts',
        description: 'Deliver Epic-level artifacts and story generation.',
        priority: 'high',
        goals: ['Attach specs to epics', 'Generate dependency-ordered stories'],
      },
    });
    assert.ok(!createEpicRes.isError);
    const epic1 = createEpicRes.structuredContent.epic;
    assert.equal(epic1.id, 'EPIC-001');
    assert.deepEqual(epic1.artifacts, []);

    const epic1DiskInitial = fs.readFileSync(path.join(repoDir, '.backlog', 'epics', 'EPIC-001.md'), 'utf8');
    assert.ok(!epic1DiskInitial.includes('artifacts:'), 'Clean Epic file should omit empty artifacts frontmatter');

    // Attach base64 file (ART-1)
    const addBase64Res = await client.callTool({
      name: 'add_epic_artifact',
      arguments: {
        epicId: 'EPIC-001',
        name: 'Epic Specification',
        fileName: 'epic-spec.md',
        contentBase64: Buffer.from('# Epic Spec\nDetailed requirements.\n', 'utf8').toString('base64'),
        kind: 'specification',
      },
    });
    assert.ok(!addBase64Res.isError);
    const art1 = addBase64Res.structuredContent.artifact;
    assert.equal(art1.id, 'ART-1');
    assert.equal(art1.kind, 'specification');
    assert.ok(art1.filePath.startsWith('.backlog/artifacts/EPIC-001/'));
    assert.ok(fs.existsSync(addBase64Res.structuredContent.resolvedPath));

    const epic1DiskAfterArt1 = fs.readFileSync(path.join(repoDir, '.backlog', 'epics', 'EPIC-001.md'), 'utf8');
    assert.ok(epic1DiskAfterArt1.includes('artifacts:'), 'Epic frontmatter should persist artifacts');
    assert.ok(epic1DiskAfterArt1.includes('ART-1'));

    const boardAfterArt1 = (await client.callTool({ name: 'get_board_state', arguments: {} })).structuredContent.board;
    assert.equal(boardAfterArt1.epics[0].artifacts.length, 1);
    assert.equal(boardAfterArt1.epics[0].artifacts[0].id, 'ART-1');

    // Attach UTF-8 text (ART-2)
    const addTextRes = await client.callTool({
      name: 'add_epic_artifact',
      arguments: {
        epicId: 'EPIC-001',
        name: 'System Diagram',
        fileName: 'architecture.mmd',
        contentText: 'flowchart LR\n  A[Epic] --> B[Stories]\n',
        kind: 'diagram',
      },
    });
    assert.ok(!addTextRes.isError);
    const art2 = addTextRes.structuredContent.artifact;
    const art2AbsPath = addTextRes.structuredContent.resolvedPath;
    assert.equal(art2.id, 'ART-2');
    assert.ok(fs.existsSync(art2AbsPath));

    // Preserve artifacts on update_epic when artifacts field is omitted
    const updateEpicRes = await client.callTool({
      name: 'update_epic',
      arguments: {
        id: 'EPIC-001',
        title: 'Epic With Reference Artifacts (Updated)',
        description: 'Updated description without touching artifacts.',
      },
    });
    assert.ok(!updateEpicRes.isError);
    assert.equal(updateEpicRes.structuredContent.epic.artifacts.length, 2);
    assert.deepEqual(
      updateEpicRes.structuredContent.epic.artifacts.map((a) => a.id),
      ['ART-1', 'ART-2']
    );
    const epic1DiskAfterUpdate = fs.readFileSync(path.join(repoDir, '.backlog', 'epics', 'EPIC-001.md'), 'utf8');
    assert.ok(epic1DiskAfterUpdate.includes('ART-1'));
    assert.ok(epic1DiskAfterUpdate.includes('ART-2'));

    // Attach existing repo file (default copyToBacklog: false) -> ART-3
    const addRepoFileRes = await client.callTool({
      name: 'add_epic_artifact',
      arguments: {
        epicId: 'EPIC-001',
        sourcePath: 'README.md',
        kind: 'other',
      },
    });
    assert.ok(!addRepoFileRes.isError);
    const art3 = addRepoFileRes.structuredContent.artifact;
    assert.equal(art3.id, 'ART-3');
    assert.equal(art3.filePath, 'README.md');
    assert.ok(!fs.existsSync(path.join(repoDir, '.backlog', 'artifacts', 'EPIC-001', 'README.md')));

    // Attach external file via sourcePath -> copied into .backlog/artifacts/EPIC-001/ as ART-4
    const addExtFileRes = await client.callTool({
      name: 'add_epic_artifact',
      arguments: {
        epicId: 'EPIC-001',
        sourcePath: externalFile,
        kind: 'specification',
      },
    });
    assert.ok(!addExtFileRes.isError);
    const art4 = addExtFileRes.structuredContent.artifact;
    assert.equal(art4.id, 'ART-4');
    assert.ok(art4.filePath.startsWith('.backlog/artifacts/EPIC-001/'));
    assert.ok(fs.existsSync(addExtFileRes.structuredContent.resolvedPath));

    // Re-attach same filePath (README.md) with updated name -> updates in place (no ART-5)
    const reattachRes = await client.callTool({
      name: 'add_epic_artifact',
      arguments: {
        epicId: 'EPIC-001',
        sourcePath: 'README.md',
        name: 'Repository README (Updated)',
      },
    });
    assert.ok(!reattachRes.isError);
    assert.equal(reattachRes.structuredContent.artifact.id, 'ART-3');
    assert.equal(reattachRes.structuredContent.artifact.name, 'Repository README (Updated)');
    assert.equal(reattachRes.structuredContent.epic.artifacts.length, 4);

    // Remove managed ART-1 -> detached AND file deleted
    const removeArt1Res = await client.callTool({
      name: 'remove_epic_artifact',
      arguments: { epicId: 'EPIC-001', artifactId: 'ART-1' },
    });
    assert.ok(!removeArt1Res.isError);
    assert.equal(removeArt1Res.structuredContent.removed.id, 'ART-1');
    assert.ok(!fs.existsSync(addBase64Res.structuredContent.resolvedPath));

    // Remove repo-linked ART-3 -> detached AND README.md preserved in repo root
    const removeArt3Res = await client.callTool({
      name: 'remove_epic_artifact',
      arguments: { epicId: 'EPIC-001', artifactId: 'ART-3' },
    });
    assert.ok(!removeArt3Res.isError);
    assert.ok(fs.existsSync(path.join(repoDir, 'README.md')), 'Repo source file must never be deleted');

    // Remove managed ART-2 with deleteFile: false -> detached AND file preserved on disk
    const removeArt2Res = await client.callTool({
      name: 'remove_epic_artifact',
      arguments: { epicId: 'EPIC-001', artifactId: 'ART-2', deleteFile: false },
    });
    assert.ok(!removeArt2Res.isError);
    assert.ok(fs.existsSync(art2AbsPath), 'Managed file should remain when deleteFile is false');

    // Error checks
    const errUnknownEpic = await client.callTool({
      name: 'add_epic_artifact',
      arguments: { epicId: 'EPIC-999', contentText: 'nope', fileName: 'nope.txt' },
    });
    assert.equal(errUnknownEpic.isError, true);

    const errMissingPayload = await client.callTool({
      name: 'add_epic_artifact',
      arguments: { epicId: 'EPIC-001', name: 'Empty' },
    });
    assert.equal(errMissingPayload.isError, true);

    const errUnknownArt = await client.callTool({
      name: 'remove_epic_artifact',
      arguments: { epicId: 'EPIC-001', artifactId: 'ART-999' },
    });
    assert.equal(errUnknownArt.isError, true);

    // Legacy Backwards Compatibility: EPIC-099.md without artifacts frontmatter
    const legacyEpicMd = [
      '---',
      'id: EPIC-099',
      'title: Legacy Epic Without Artifacts',
      'status: active',
      'priority: medium',
      'goals:',
      '  - Legacy goal',
      'createdAt: 2025-01-01T00:00:00.000Z',
      'updatedAt: 2025-01-01T00:00:00.000Z',
      '---',
      '',
      'Legacy epic description.',
      '',
    ].join('\n');
    fs.writeFileSync(path.join(repoDir, '.backlog', 'epics', 'EPIC-099.md'), legacyEpicMd, 'utf8');

    const legacyBoard = (await client.callTool({ name: 'get_board_state', arguments: {} })).structuredContent.board;
    const legacyEpic = legacyBoard.epics.find((e) => e.id === 'EPIC-099');
    assert.ok(legacyEpic, 'Legacy EPIC-099 should load cleanly');
    assert.deepEqual(legacyEpic.artifacts, []);

    const legacyAttachRes = await client.callTool({
      name: 'add_epic_artifact',
      arguments: {
        epicId: 'EPIC-099',
        name: 'Legacy Attached Spec',
        fileName: 'legacy-spec.md',
        contentText: 'Spec for legacy epic.\n',
        kind: 'specification',
      },
    });
    assert.ok(!legacyAttachRes.isError);
    assert.equal(legacyAttachRes.structuredContent.artifact.id, 'ART-1');

    // Delete Epic cleanup: removes EPIC-001.md, .backlog/artifacts/EPIC-001/, and clears child story epicId
    const childStoryRes = await client.callTool({
      name: 'create_story',
      arguments: {
        title: 'Child Story Of EPIC-001',
        epicId: 'EPIC-001',
        status: 'draft',
      },
    });
    assert.ok(!childStoryRes.isError);
    const childStoryId = childStoryRes.structuredContent.story.id;

    const deleteEpicRes = await client.callTool({
      name: 'delete_epic',
      arguments: { id: 'EPIC-001' },
    });
    assert.ok(!deleteEpicRes.isError);
    assert.ok(!fs.existsSync(path.join(repoDir, '.backlog', 'epics', 'EPIC-001.md')));
    assert.ok(!fs.existsSync(path.join(repoDir, '.backlog', 'artifacts', 'EPIC-001')));
    const unlinkedStory = deleteEpicRes.structuredContent.board.stories.find((s) => s.id === childStoryId);
    assert.ok(unlinkedStory);
    assert.equal(unlinkedStory.epicId, undefined);
  } finally {
    await client.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(repoDir, { recursive: true, force: true });
    fs.rmSync(remoteDir, { recursive: true, force: true });
    fs.rmSync(externalDir, { recursive: true, force: true });
  }
});

test('SprintForge Depends On & Depended On By User Stories (AC-1 through AC-5, cycle validation, gating, cleanup, UI & generative sync)', async () => {
  assert.ok(fs.existsSync(serverBundle), 'Server bundle must exist');
  assert.ok(fs.existsSync(uiBundle), 'UI single-file bundle must exist');

  // 1. UI bundle assertions (AC-1 through AC-5)
  const uiHtml = fs.readFileSync(uiBundle, 'utf8');
  for (const snippet of [
    'Depends On User Stories',
    'Depended On By User Stories',
    'Type part of a User Story name, description, or ID...',
    'No matching User Stories found.',
    'Save Changes',
    'Discard & Open',
    'Save & Open',
    'Unmet Dependencies',
    'Cannot process',
    'Dismiss',
    'dependsOn',
    'capture the real',
  ]) {
    assert.ok(uiHtml.includes(snippet), `UI bundle should contain "${snippet}"`);
  }

  // 2. Plugin docs sync assertions (AC-5)
  const generatorAgentMd = fs.readFileSync(
    path.join(rootDir, 'plugin', 'agents', 'epic-story-generator.md'),
    'utf8'
  );
  for (const snippet of ['dependsOn', '"order:1"', 'STORY-xxx', 'create_story']) {
    assert.ok(generatorAgentMd.includes(snippet), `epic-story-generator.md should include "${snippet}"`);
  }

  const planSkillMd = fs.readFileSync(
    path.join(rootDir, 'plugin', 'skills', 'sprintforge-plan', 'SKILL.md'),
    'utf8'
  );
  for (const snippet of ['dependsOn', 'STORY-xxx', 'create_story', 'update_story', '"order:<N>"']) {
    assert.ok(planSkillMd.includes(snippet), `sprintforge-plan/SKILL.md should include "${snippet}"`);
  }

  const executeSkillMd = fs.readFileSync(
    path.join(rootDir, 'plugin', 'skills', 'sprintforge-execute', 'SKILL.md'),
    'utf8'
  );
  for (const snippet of [
    'Dependency Gate',
    'story.dependsOn',
    'status: "done"',
    'prepare_story_git',
    'get_next_queued_story',
    'blockedByDependencies',
  ]) {
    assert.ok(executeSkillMd.includes(snippet), `sprintforge-execute/SKILL.md should include "${snippet}"`);
  }

  const rulesMd = fs.readFileSync(path.join(rootDir, 'plugin', 'rules', 'AGENTS.md'), 'utf8');
  for (const snippet of ['dependsOn', 'story.dependsOn', 'status: "done"', 'STORY-xxx']) {
    assert.ok(rulesMd.includes(snippet), `plugin/rules/AGENTS.md should include "${snippet}"`);
  }

  // 3. MCP Server E2E tests (Temp Git Repo)
  const dataDir = makeTempDir('sf-deps-data-');
  const { repoDir, remoteDir } = initTempGitRepoWithRemote();

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverBundle, '--data-dir', dataDir, '--html', uiBundle],
  });
  const client = new Client({ name: 'sprintforge-deps-test', version: '0.2.0' });

  try {
    await client.connect(transport);

    await client.callTool({
      name: 'init_or_select_workspace',
      arguments: {
        workspacePath: repoDir,
        projectName: 'DepsTestProj',
        gitStrategy: 'feature_branch',
        defaultBaseBranch: 'main',
      },
    });

    // CRUD & Frontmatter Persistence (AC-1, AC-2)
    const s1Res = await client.callTool({
      name: 'create_story',
      arguments: {
        title: 'Foundational Schema Story',
        description: 'Defines core schema tables.',
        status: 'ready',
      },
    });
    assert.ok(!s1Res.isError);
    assert.equal(s1Res.structuredContent.story.id, 'STORY-001');
    assert.deepEqual(s1Res.structuredContent.story.dependsOn, []);

    const s1Disk = fs.readFileSync(path.join(repoDir, '.backlog', 'stories', 'STORY-001.md'), 'utf8');
    assert.ok(!s1Disk.includes('dependsOn:'), 'Empty dependsOn should be omitted from frontmatter');

    // Create STORY-002 with duplicate/whitespace dependsOn -> normalized to ['STORY-001']
    const s2Res = await client.callTool({
      name: 'create_story',
      arguments: {
        title: 'API Layer Story',
        description: 'Builds endpoints on top of schema.',
        status: 'ready',
        dependsOn: ['  STORY-001 ', 'STORY-001'],
      },
    });
    assert.ok(!s2Res.isError);
    assert.equal(s2Res.structuredContent.story.id, 'STORY-002');
    assert.deepEqual(s2Res.structuredContent.story.dependsOn, ['STORY-001']);

    const s2Disk = fs.readFileSync(path.join(repoDir, '.backlog', 'stories', 'STORY-002.md'), 'utf8');
    assert.ok(s2Disk.includes('dependsOn:'), 'Non-empty dependsOn should be persisted in YAML frontmatter');
    assert.ok(s2Disk.includes('STORY-001'));

    const boardCheck = (await client.callTool({ name: 'get_board_state', arguments: {} })).structuredContent.board;
    const s2FromBoard = boardCheck.stories.find((s) => s.id === 'STORY-002');
    assert.deepEqual(s2FromBoard.dependsOn, ['STORY-001']);

    // Create independent STORY-003
    const s3Res = await client.callTool({
      name: 'create_story',
      arguments: {
        title: 'Independent Logging Story',
        description: 'Standalone logging utility.',
        status: 'ready',
      },
    });
    assert.ok(!s3Res.isError);
    assert.equal(s3Res.structuredContent.story.id, 'STORY-003');
    assert.deepEqual(s3Res.structuredContent.story.dependsOn, []);

    // Omitting dependsOn in update_story preserves existing dependsOn
    const s2TitleUpdate = await client.callTool({
      name: 'update_story',
      arguments: { id: 'STORY-002', title: 'API Layer Story (Refined)' },
    });
    assert.ok(!s2TitleUpdate.isError);
    assert.deepEqual(s2TitleUpdate.structuredContent.story.dependsOn, ['STORY-001']);

    // Adding & removing dependsOn via update_story
    const s2AddDep = await client.callTool({
      name: 'update_story',
      arguments: { id: 'STORY-002', dependsOn: ['STORY-001', 'STORY-003'] },
    });
    assert.ok(!s2AddDep.isError);
    assert.deepEqual(s2AddDep.structuredContent.story.dependsOn, ['STORY-001', 'STORY-003']);

    const s2RemoveDep = await client.callTool({
      name: 'update_story',
      arguments: { id: 'STORY-002', dependsOn: ['STORY-001'] },
    });
    assert.ok(!s2RemoveDep.isError);
    assert.deepEqual(s2RemoveDep.structuredContent.story.dependsOn, ['STORY-001']);

    // Legacy backwards compatibility: STORY-099.md without dependsOn loads with dependsOn: []
    const legacyStoryMd = [
      '---',
      'id: STORY-099',
      'title: Legacy Story Without DependsOn',
      'status: draft',
      'priority: low',
      'labels: []',
      'acceptanceCriteria: []',
      'validationCommands: []',
      'createdAt: 2025-01-01T00:00:00.000Z',
      'updatedAt: 2025-01-01T00:00:00.000Z',
      '---',
      '',
      'Legacy story description.',
      '',
    ].join('\n');
    fs.writeFileSync(path.join(repoDir, '.backlog', 'stories', 'STORY-099.md'), legacyStoryMd, 'utf8');
    const legacyBoard = (await client.callTool({ name: 'get_board_state', arguments: {} })).structuredContent.board;
    const legacyStory = legacyBoard.stories.find((s) => s.id === 'STORY-099');
    assert.ok(legacyStory, 'Legacy STORY-099 should load cleanly');
    assert.deepEqual(legacyStory.dependsOn, []);

    // Validation & Cycle Prevention
    const selfDepErr = await client.callTool({
      name: 'update_story',
      arguments: { id: 'STORY-001', dependsOn: ['STORY-001'] },
    });
    assert.equal(selfDepErr.isError, true, 'Self-dependency must be rejected');

    // Unknown dependency ID must be rejected WITHOUT burning next story ID (STORY-004)
    const unknownDepErr = await client.callTool({
      name: 'create_story',
      arguments: { title: 'Invalid Dep Story', dependsOn: ['STORY-999'] },
    });
    assert.equal(unknownDepErr.isError, true, 'Unknown dependency ID must be rejected');

    const s4Res = await client.callTool({
      name: 'create_story',
      arguments: { title: 'UI Consumer Story', status: 'ready', dependsOn: ['STORY-002'] },
    });
    assert.ok(!s4Res.isError);
    assert.equal(
      s4Res.structuredContent.story.id,
      'STORY-004',
      'Failed create_story must not burn next story ID'
    );

    // Direct 2-node cycle rejected: STORY-002 -> STORY-001, so STORY-001 -> STORY-002 must fail
    const directCycleErr = await client.callTool({
      name: 'update_story',
      arguments: { id: 'STORY-001', dependsOn: ['STORY-002'] },
    });
    assert.equal(directCycleErr.isError, true, 'Direct 2-node cycle must be rejected');

    // Transitive 3-node cycle rejected: STORY-004 -> STORY-002 -> STORY-001, so STORY-001 -> STORY-004 must fail
    const transitiveCycleErr = await client.callTool({
      name: 'update_story',
      arguments: { id: 'STORY-001', dependsOn: ['STORY-004'] },
    });
    assert.equal(transitiveCycleErr.isError, true, 'Transitive 3-node cycle must be rejected');

    // Processing Gate (AC-4): prepare_story_git refuses when dependency STORY-001 is not done
    const branchBefore = execFileSync('git', ['branch', '--show-current'], {
      cwd: repoDir,
      encoding: 'utf8',
    }).trim();
    const prepBlockedRes = await client.callTool({
      name: 'prepare_story_git',
      arguments: { storyId: 'STORY-002', requireFeatureBranch: true },
    });
    assert.equal(prepBlockedRes.isError, true, 'prepare_story_git must reject story with incomplete dependsOn');
    assert.equal(prepBlockedRes.structuredContent.gitResult.ok, false);
    assert.equal(prepBlockedRes.structuredContent.unmetDependencies.length, 1);
    assert.equal(prepBlockedRes.structuredContent.unmetDependencies[0].id, 'STORY-001');
    const branchAfter = execFileSync('git', ['branch', '--show-current'], {
      cwd: repoDir,
      encoding: 'utf8',
    }).trim();
    assert.equal(branchAfter, branchBefore, 'Git branch must not change when prepare_story_git is blocked');

    // Queue gating: queue blocked STORY-002 ahead of independent STORY-003
    await client.callTool({ name: 'queue_story', arguments: { storyId: 'STORY-002' } });
    await client.callTool({ name: 'queue_story', arguments: { storyId: 'STORY-003' } });

    const nextQueuedRes = await client.callTool({
      name: 'get_next_queued_story',
      arguments: { claim: true },
    });
    assert.ok(!nextQueuedRes.isError);
    assert.equal(
      nextQueuedRes.structuredContent.story.id,
      'STORY-003',
      'get_next_queued_story must skip blocked STORY-002 and claim runnable STORY-003'
    );
    assert.equal(nextQueuedRes.structuredContent.skippedBlockedStories.length, 1);
    assert.equal(nextQueuedRes.structuredContent.skippedBlockedStories[0].storyId, 'STORY-002');

    // Now ONLY blocked STORY-002 remains in queue -> get_next_queued_story returns story: null & leaves STORY-002 queued
    const allBlockedRes = await client.callTool({
      name: 'get_next_queued_story',
      arguments: { claim: true },
    });
    assert.ok(!allBlockedRes.isError);
    assert.equal(allBlockedRes.structuredContent.story, null);
    assert.equal(allBlockedRes.structuredContent.blockedByDependencies.length, 1);
    assert.equal(allBlockedRes.structuredContent.blockedByDependencies[0].storyId, 'STORY-002');
    const s2StillQueued = allBlockedRes.structuredContent.board.stories.find((s) => s.id === 'STORY-002');
    assert.equal(s2StillQueued.status, 'queued', 'Blocked story must remain queued (not claimed)');

    // Mark STORY-001 done -> STORY-002 becomes runnable and prepare_story_git succeeds!
    const doneS1 = await client.callTool({
      name: 'update_story',
      arguments: { id: 'STORY-001', status: 'done' },
    });
    assert.ok(!doneS1.isError);

    const nextAfterDone = await client.callTool({
      name: 'get_next_queued_story',
      arguments: { claim: true },
    });
    assert.ok(!nextAfterDone.isError);
    assert.equal(nextAfterDone.structuredContent.story.id, 'STORY-002');

    const prepUnblocked = await client.callTool({
      name: 'prepare_story_git',
      arguments: { storyId: 'STORY-002', requireFeatureBranch: true },
    });
    assert.ok(!prepUnblocked.isError);
    assert.equal(prepUnblocked.structuredContent.gitResult.ok, true);
    assert.match(prepUnblocked.structuredContent.gitResult.branch, /^story\/story-002-/);

    // Delete Cleanup: deleting STORY-002 automatically removes it from STORY-004's dependsOn
    const delS2 = await client.callTool({
      name: 'delete_story',
      arguments: { id: 'STORY-002' },
    });
    assert.ok(!delS2.isError);
    const s4AfterDelete = delS2.structuredContent.board.stories.find((s) => s.id === 'STORY-004');
    assert.ok(s4AfterDelete);
    assert.deepEqual(s4AfterDelete.dependsOn, []);
    const s4DiskAfterDelete = fs.readFileSync(path.join(repoDir, '.backlog', 'stories', 'STORY-004.md'), 'utf8');
    assert.ok(
      !s4DiskAfterDelete.includes('dependsOn:'),
      'Disk frontmatter should omit dependsOn once last dependency is removed via delete_story'
    );
  } finally {
    await client.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(repoDir, { recursive: true, force: true });
    fs.rmSync(remoteDir, { recursive: true, force: true });
  }
});

test('SprintForge Ambiguity Strategy & Read-Only Decisions Made (AC-1 through AC-5)', async () => {
  assert.ok(fs.existsSync(serverBundle), 'Server bundle must exist');
  assert.ok(fs.existsSync(uiBundle), 'UI single-file bundle must exist');

  // 1. UI bundle assertions (AC-1, AC-2, AC-3, AC-4, AC-5)
  const uiHtml = fs.readFileSync(uiBundle, 'utf8');
  for (const snippet of [
    'Ambiguity Strategy',
    '[Suggested] Ask me if you have any questions',
    'Use your best judgment',
    '<Use Repo default>',
    'Decisions Made',
    'Read-only',
    'No ambiguity decisions logged yet.',
    'Joint (User)',
    'Unilateral (Agent)',
    'AMBIGUITIES_NEEDING_USER_INPUT',
    'ask_question',
    'add_story_decision',
    'DECISIONS_MADE',
  ]) {
    assert.ok(uiHtml.includes(snippet), `UI bundle should contain "${snippet}"`);
  }

  // 2. Plugin docs sync assertions (AC-3, AC-4, AC-5)
  const pluginFiles = [
    path.join(rootDir, 'plugin', 'skills', 'sprintforge-execute', 'SKILL.md'),
    path.join(rootDir, 'plugin', 'rules', 'AGENTS.md'),
    path.join(rootDir, 'plugin', 'agents', 'story-planner.md'),
    path.join(rootDir, 'plugin', 'agents', 'story-developer.md'),
    path.join(rootDir, 'plugin', 'agents', 'story-verifier.md'),
  ];
  for (const filePath of pluginFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    for (const snippet of ['ask_user', 'best_judgment', 'AMBIGUITIES_NEEDING_USER_INPUT', 'DECISIONS_MADE']) {
      assert.ok(content.includes(snippet), `${path.relative(rootDir, filePath)} should include "${snippet}"`);
    }
  }

  for (const filePath of [
    path.join(rootDir, 'plugin', 'skills', 'sprintforge-execute', 'SKILL.md'),
    path.join(rootDir, 'plugin', 'rules', 'AGENTS.md'),
  ]) {
    const content = fs.readFileSync(filePath, 'utf8');
    for (const snippet of [
      'add_story_decision',
      'ask_question',
      'maxReviewIterations',
      'plan_verify_once',
      'develop_build_verify_once',
    ]) {
      assert.ok(content.includes(snippet), `${path.relative(rootDir, filePath)} should include "${snippet}"`);
    }
  }

  const verifierMd = fs.readFileSync(path.join(rootDir, 'plugin', 'agents', 'story-verifier.md'), 'utf8');
  assert.ok(
    verifierMd.includes('omit') && verifierMd.includes('VERDICT:') && verifierMd.includes('AMBIGUITIES_NEEDING_USER_INPUT'),
    'story-verifier.md must explicitly instruct omitting VERDICT: when paused with AMBIGUITIES_NEEDING_USER_INPUT'
  );

  // 3. MCP Server E2E tests
  const dataDir = makeTempDir('sf-ambig-data-');
  const { repoDir, remoteDir } = initTempGitRepoWithRemote();

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverBundle, '--data-dir', dataDir, '--html', uiBundle],
  });
  const client = new Client({ name: 'sprintforge-ambiguity-test', version: '0.2.0' });

  const assertToolRejected = async (name, args, msg) => {
    let rejected = false;
    try {
      const res = await client.callTool({ name, arguments: args });
      if (res.isError) rejected = true;
    } catch {
      rejected = true;
    }
    assert.ok(rejected, msg);
  };

  try {
    await client.connect(transport);

    // MCP Tool Registration
    const toolsRes = await client.listTools();
    const toolNames = new Set(toolsRes.tools.map((t) => t.name));
    assert.ok(toolNames.has('add_story_decision'), 'add_story_decision tool must be registered');

    // Repo Defaults (AC-1, AC-2)
    const initRes = await client.callTool({
      name: 'init_or_select_workspace',
      arguments: {
        workspacePath: repoDir,
        projectName: 'AmbiguityProj',
        gitStrategy: 'feature_branch',
        defaultBaseBranch: 'main',
      },
    });
    assert.ok(!initRes.isError);
    assert.equal(initRes.structuredContent.board.config.ambiguityStrategy, 'ask_user');
    assert.equal(initRes.structuredContent.board.workspaces[0].ambiguityStrategy, 'ask_user');
    assert.ok(
      initRes.content[0].text.includes('Ambiguity Strategy: [Suggested] Ask me if you have any questions'),
      'summarizeBoard should display Repo Ambiguity Strategy'
    );

    const diskConfig = JSON.parse(fs.readFileSync(path.join(repoDir, '.backlog', 'config.json'), 'utf8'));
    assert.equal(diskConfig.ambiguityStrategy, 'ask_user');

    // Story Defaults (AC-1, AC-2, AC-5)
    const sDefaultRes = await client.callTool({
      name: 'create_story',
      arguments: {
        title: 'Default Ambiguity Story',
        description: 'Inherits Repo default ambiguity strategy.',
        status: 'queued',
      },
    });
    assert.ok(!sDefaultRes.isError);
    const sDefault = sDefaultRes.structuredContent.story;
    assert.equal(sDefault.ambiguityStrategy, 'repo_default');
    assert.deepEqual(sDefault.decisionsMade, []);

    const sDefaultDisk = fs.readFileSync(path.join(repoDir, '.backlog', 'stories', `${sDefault.id}.md`), 'utf8');
    assert.ok(sDefaultDisk.includes('ambiguityStrategy: repo_default'));
    assert.ok(!sDefaultDisk.includes('decisionsMade:'), 'Empty decisionsMade must be omitted from YAML frontmatter');

    // Strict Zod Schema Validation (AC-2)
    await assertToolRejected(
      'init_or_select_workspace',
      { workspacePath: repoDir, ambiguityStrategy: 'repo_default' },
      'init_or_select_workspace must reject ambiguityStrategy: repo_default'
    );
    await assertToolRejected(
      'init_or_select_workspace',
      { workspacePath: repoDir, ambiguityStrategy: 'guess_wildly' },
      'init_or_select_workspace must reject invalid ambiguityStrategy'
    );
    await assertToolRejected(
      'update_project_config',
      { ambiguityStrategy: 'repo_default' },
      'update_project_config must reject ambiguityStrategy: repo_default'
    );
    await assertToolRejected(
      'update_project_config',
      { ambiguityStrategy: 'guess_wildly' },
      'update_project_config must reject invalid ambiguityStrategy'
    );
    await assertToolRejected(
      'app_update_workspace',
      { originalPath: repoDir, ambiguityStrategy: 'repo_default' },
      'app_update_workspace must reject ambiguityStrategy: repo_default'
    );
    await assertToolRejected(
      'app_update_workspace',
      { originalPath: repoDir, ambiguityStrategy: 'guess_wildly' },
      'app_update_workspace must reject invalid ambiguityStrategy'
    );
    await assertToolRejected(
      'create_story',
      { title: 'Invalid Ambiguity', ambiguityStrategy: 'guess_wildly' },
      'create_story must reject invalid ambiguityStrategy'
    );
    await assertToolRejected(
      'update_story',
      { id: sDefault.id, ambiguityStrategy: 'guess_wildly' },
      'update_story must reject invalid ambiguityStrategy'
    );
    await assertToolRejected(
      'add_story_decision',
      { storyId: sDefault.id, question: '   ', decision: 'Use X', source: 'joint' },
      'add_story_decision must reject blank question'
    );
    await assertToolRejected(
      'add_story_decision',
      { storyId: sDefault.id, question: 'Which option?', decision: '   ', source: 'joint' },
      'add_story_decision must reject blank decision'
    );
    await assertToolRejected(
      'add_story_decision',
      { storyId: sDefault.id, question: 'Which option?', decision: 'Option A', source: 'magic' },
      'add_story_decision must reject invalid source'
    );

    // Resolution & Inheritance via get_next_queued_story (AC-3)
    const peekAskUser = await client.callTool({ name: 'get_next_queued_story', arguments: {} });
    assert.equal(peekAskUser.structuredContent.effectivePipelineStrategies.storyAmbiguityStrategy, 'repo_default');
    assert.equal(peekAskUser.structuredContent.effectivePipelineStrategies.repoAmbiguityStrategy, 'ask_user');
    assert.equal(peekAskUser.structuredContent.effectivePipelineStrategies.effectiveAmbiguityStrategy, 'ask_user');
    assert.equal(peekAskUser.structuredContent.effectivePipelineStrategies.askUserOnAmbiguity, true);
    assert.ok(
      peekAskUser.content[0].text.includes(
        'Ambiguity Strategy: <Use Repo default> (effective: [Suggested] Ask me if you have any questions)'
      ),
      'summarizeStory should show inherited effective Ambiguity Strategy'
    );

    // Update Repo config to best_judgment -> same repo_default story inherits best_judgment
    const cfgBestRes = await client.callTool({
      name: 'update_project_config',
      arguments: { ambiguityStrategy: 'best_judgment' },
    });
    assert.ok(!cfgBestRes.isError);
    assert.equal(cfgBestRes.structuredContent.config.ambiguityStrategy, 'best_judgment');

    const peekBestJudgment = await client.callTool({ name: 'get_next_queued_story', arguments: {} });
    assert.equal(
      peekBestJudgment.structuredContent.effectivePipelineStrategies.effectiveAmbiguityStrategy,
      'best_judgment'
    );
    assert.equal(peekBestJudgment.structuredContent.effectivePipelineStrategies.askUserOnAmbiguity, false);
    assert.ok(
      peekBestJudgment.content[0].text.includes(
        'Ambiguity Strategy: <Use Repo default> (effective: Use your best judgment)'
      ),
      'summarizeStory should show updated inherited Ambiguity Strategy'
    );

    // Story explicitly overriding ambiguityStrategy: 'ask_user' overrides Repo 'best_judgment'
    const sOverrideRes = await client.callTool({
      name: 'create_story',
      arguments: {
        title: 'Explicit Ask User Story',
        status: 'queued',
        ambiguityStrategy: 'ask_user',
      },
    });
    assert.ok(!sOverrideRes.isError);
    const sOverride = sOverrideRes.structuredContent.story;

    await client.callTool({
      name: 'reorder_queue',
      arguments: { orderedStoryIds: [sOverride.id, sDefault.id] },
    });
    const peekOverride = await client.callTool({ name: 'get_next_queued_story', arguments: {} });
    assert.equal(peekOverride.structuredContent.story.id, sOverride.id);
    assert.equal(peekOverride.structuredContent.effectivePipelineStrategies.storyAmbiguityStrategy, 'ask_user');
    assert.equal(peekOverride.structuredContent.effectivePipelineStrategies.repoAmbiguityStrategy, 'best_judgment');
    assert.equal(peekOverride.structuredContent.effectivePipelineStrategies.effectiveAmbiguityStrategy, 'ask_user');
    assert.equal(peekOverride.structuredContent.effectivePipelineStrategies.askUserOnAmbiguity, true);

    // Repo edit via app_update_workspace persists ambiguityStrategy on disk & enriched workspace
    const wsUpdateRes = await client.callTool({
      name: 'app_update_workspace',
      arguments: { originalPath: repoDir, ambiguityStrategy: 'ask_user' },
    });
    assert.ok(!wsUpdateRes.isError);
    assert.equal(wsUpdateRes.structuredContent.board.config.ambiguityStrategy, 'ask_user');
    assert.equal(wsUpdateRes.structuredContent.board.workspaces[0].ambiguityStrategy, 'ask_user');
    const diskConfigAfterWs = JSON.parse(fs.readFileSync(path.join(repoDir, '.backlog', 'config.json'), 'utf8'));
    assert.equal(diskConfigAfterWs.ambiguityStrategy, 'ask_user');

    // Decisions Made Persistence, Idempotent Deduplication, Atomicity & Preservation (AC-5)
    const dec1Res = await client.callTool({
      name: 'add_story_decision',
      arguments: {
        storyId: sDefault.id,
        question: 'Should validation errors block submission or warn?',
        decision: 'Block submission with inline error messages',
        source: 'joint',
        actor: 'story-planner',
        stage: 'planning',
        rationale: 'User selected strict validation via ask_question prompt.',
      },
    });
    assert.ok(!dec1Res.isError);
    assert.equal(dec1Res.structuredContent.deduplicated, false);
    assert.equal(dec1Res.structuredContent.decision.id, 'DEC-1');
    assert.equal(dec1Res.structuredContent.decision.source, 'joint');
    assert.equal(dec1Res.structuredContent.story.decisionsMade.length, 1);

    const sDefaultDiskAfterDec1 = fs.readFileSync(
      path.join(repoDir, '.backlog', 'stories', `${sDefault.id}.md`),
      'utf8'
    );
    assert.ok(sDefaultDiskAfterDec1.includes('decisionsMade:'));
    assert.ok(sDefaultDiskAfterDec1.includes('DEC-1'));
    assert.ok(!sDefaultDiskAfterDec1.includes('undefined'), 'YAML must not contain literal undefined');

    // Re-logging same question+decision (different case & whitespace) -> idempotent deduplication!
    const dec1DupRes = await client.callTool({
      name: 'add_story_decision',
      arguments: {
        storyId: sDefault.id,
        question: '  should validation errors block submission or warn?  ',
        decision: '  BLOCK SUBMISSION WITH INLINE ERROR MESSAGES ',
        source: 'joint',
        actor: 'story-planner',
        stage: 'planning',
      },
    });
    assert.ok(!dec1DupRes.isError);
    assert.equal(dec1DupRes.structuredContent.deduplicated, true);
    assert.equal(dec1DupRes.structuredContent.decision.id, 'DEC-1');
    assert.equal(dec1DupRes.structuredContent.story.decisionsMade.length, 1);

    // record_execution_run with existing DEC-1 + new unilateral decision + within-batch duplicate -> appends ONLY DEC-2
    const runWithDecsRes = await client.callTool({
      name: 'record_execution_run',
      arguments: {
        storyId: sDefault.id,
        kind: 'implement',
        status: 'passed',
        actor: 'story-developer',
        summary: 'Implemented feature with ambiguity decisions logged.',
        decisions: [
          {
            question: 'Should validation errors block submission or warn?',
            decision: 'Block submission with inline error messages',
            source: 'joint',
          },
          {
            question: 'Which timestamp format should logs use?',
            decision: 'Use ISO-8601 UTC timestamps',
            source: 'unilateral',
            actor: 'story-developer',
            stage: 'developing',
            rationale: 'Matches existing store timestamps.',
          },
          {
            question: '  which timestamp format should logs use? ',
            decision: 'use iso-8601 utc timestamps',
            source: 'unilateral',
          },
        ],
      },
    });
    assert.ok(!runWithDecsRes.isError);
    assert.equal(runWithDecsRes.structuredContent.addedDecisions.length, 1);
    assert.equal(runWithDecsRes.structuredContent.addedDecisions[0].id, 'DEC-2');
    assert.equal(runWithDecsRes.structuredContent.deduplicatedDecisions.length, 2);
    assert.deepEqual(
      runWithDecsRes.structuredContent.story.decisionsMade.map((d) => d.id),
      ['DEC-1', 'DEC-2']
    );

    // Pre-validation atomicity on invalid record_execution_run decisions: must NOT burn nextIds.run or write RUN-xxx.json
    const cfgBeforeInvalidRun = JSON.parse(fs.readFileSync(path.join(repoDir, '.backlog', 'config.json'), 'utf8'));
    const runsBeforeInvalid = fs.readdirSync(path.join(repoDir, '.backlog', 'runs'));
    await assertToolRejected(
      'record_execution_run',
      {
        storyId: sDefault.id,
        kind: 'implement',
        status: 'passed',
        summary: 'Invalid decision batch test',
        decisions: [
          { question: 'Valid question', decision: '   ', source: 'unilateral' },
        ],
      },
      'record_execution_run must reject blank decision text'
    );
    const cfgAfterInvalidRun = JSON.parse(fs.readFileSync(path.join(repoDir, '.backlog', 'config.json'), 'utf8'));
    const runsAfterInvalid = fs.readdirSync(path.join(repoDir, '.backlog', 'runs'));
    assert.equal(
      cfgAfterInvalidRun.nextIds.run,
      cfgBeforeInvalidRun.nextIds.run,
      'Invalid decisions on record_execution_run must not increment nextIds.run'
    );
    assert.deepEqual(
      runsAfterInvalid,
      runsBeforeInvalid,
      'Invalid decisions on record_execution_run must not create orphaned RUN-xxx.json files'
    );

    // Preservation across update_story & save_story_plan (AC-5 read-only / append-only)
    const updateAfterDecs = await client.callTool({
      name: 'update_story',
      arguments: {
        id: sDefault.id,
        title: 'Default Ambiguity Story (Updated)',
        description: 'Updated description text.',
        ambiguityStrategy: 'best_judgment',
      },
    });
    assert.ok(!updateAfterDecs.isError);
    assert.deepEqual(
      updateAfterDecs.structuredContent.story.decisionsMade.map((d) => d.id),
      ['DEC-1', 'DEC-2']
    );
    assert.ok(
      updateAfterDecs.content[0].text.includes('Decisions Made (2):'),
      'summarizeStory should include logged Decisions Made'
    );

    const savePlanAfterDecs = await client.callTool({
      name: 'save_story_plan',
      arguments: {
        storyId: sDefault.id,
        planMarkdown: '# Plan preserving decisions',
      },
    });
    assert.ok(!savePlanAfterDecs.isError);
    assert.deepEqual(
      savePlanAfterDecs.structuredContent.story.decisionsMade.map((d) => d.id),
      ['DEC-1', 'DEC-2']
    );

    // Backwards compatibility with legacy config.json and legacy STORY-099.md (plus null-safe malformed entry)
    const legacyCfg = JSON.parse(fs.readFileSync(path.join(repoDir, '.backlog', 'config.json'), 'utf8'));
    delete legacyCfg.ambiguityStrategy;
    fs.writeFileSync(path.join(repoDir, '.backlog', 'config.json'), JSON.stringify(legacyCfg, null, 2) + '\n', 'utf8');

    const legacyStoryMd = [
      '---',
      'id: STORY-099',
      'title: Legacy Story Without Ambiguity Strategy',
      'status: ready',
      'priority: medium',
      'labels: []',
      'acceptanceCriteria: []',
      'validationCommands: []',
      'createdAt: 2025-01-01T00:00:00.000Z',
      'updatedAt: 2025-01-01T00:00:00.000Z',
      '---',
      '',
      'Legacy body.',
      '',
    ].join('\n');
    fs.writeFileSync(path.join(repoDir, '.backlog', 'stories', 'STORY-099.md'), legacyStoryMd, 'utf8');

    const malformedDecisionsStoryMd = [
      '---',
      'id: STORY-098',
      'title: Story With Partial Null Decision Fields',
      'status: ready',
      'priority: low',
      'labels: []',
      'acceptanceCriteria: []',
      'validationCommands: []',
      'decisionsMade:',
      '  - id: null',
      '    question: null',
      '    decision: Valid',
      '  - id: DEC-7',
      '    question: Keep retries?',
      '    decision: Yes, 3 retries',
      '    source: joint',
      '    actor: null',
      '    stage: null',
      '    rationale: null',
      '    decidedAt: null',
      'createdAt: 2025-01-01T00:00:00.000Z',
      'updatedAt: 2025-01-01T00:00:00.000Z',
      '---',
      '',
      'Null-safety check.',
      '',
    ].join('\n');
    fs.writeFileSync(
      path.join(repoDir, '.backlog', 'stories', 'STORY-098.md'),
      malformedDecisionsStoryMd,
      'utf8'
    );

    const legacyBoard = (await client.callTool({ name: 'get_board_state', arguments: {} })).structuredContent.board;
    assert.equal(legacyBoard.config.ambiguityStrategy, 'ask_user');
    const legacyStory = legacyBoard.stories.find((s) => s.id === 'STORY-099');
    assert.ok(legacyStory);
    assert.equal(legacyStory.ambiguityStrategy, 'repo_default');
    assert.deepEqual(legacyStory.decisionsMade, []);

    const nullSafeStory = legacyBoard.stories.find((s) => s.id === 'STORY-098');
    assert.ok(nullSafeStory);
    assert.equal(nullSafeStory.decisionsMade.length, 1);
    assert.equal(nullSafeStory.decisionsMade[0].id, 'DEC-7');
    assert.equal(nullSafeStory.decisionsMade[0].actor, undefined);
    assert.equal(nullSafeStory.decisionsMade[0].stage, undefined);
    assert.equal(nullSafeStory.decisionsMade[0].rationale, undefined);
    assert.equal(nullSafeStory.decisionsMade[0].decidedAt, '2025-01-01T00:00:00.000Z');
  } finally {
    await client.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(repoDir, { recursive: true, force: true });
    fs.rmSync(remoteDir, { recursive: true, force: true });
  }
});
