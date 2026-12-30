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
    assert.equal(story1Res.structuredContent.story.thinkingLevel, 'high', 'Default thinkingLevel must be high');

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
      arguments: { id: story1Id, thinkingLevel: 'low' },
    });
    assert.equal(updatedThinking.structuredContent.story.thinkingLevel, 'low');
    await client.callTool({
      name: 'update_story',
      arguments: { id: story1Id, thinkingLevel: 'medium' },
    });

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
