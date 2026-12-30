import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const pluginSourceDir = path.join(rootDir, 'plugin');
const targetDir = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'sprintforge');

function copyRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

const serverFile = path.join(rootDir, 'dist', 'server', 'sprintforge-server.mjs');
const uiFile = path.join(rootDir, 'dist', 'ui', 'index.html');

if (!fs.existsSync(serverFile)) {
  throw new Error(`Missing built server: ${serverFile}. Run build first.`);
}
if (!fs.existsSync(uiFile)) {
  throw new Error(`Missing built UI: ${uiFile}. Run build first.`);
}

fs.mkdirSync(targetDir, { recursive: true });

// Clean previous managed folders before syncing
for (const subdir of ['bin', 'ui', 'skills', 'agents', 'rules', 'assets']) {
  const p = path.join(targetDir, subdir);
  if (fs.existsSync(p)) {
    fs.rmSync(p, { recursive: true, force: true });
  }
}

copyRecursive(pluginSourceDir, targetDir);

fs.mkdirSync(path.join(targetDir, 'bin'), { recursive: true });
fs.copyFileSync(serverFile, path.join(targetDir, 'bin', 'sprintforge-server.mjs'));

fs.mkdirSync(path.join(targetDir, 'ui'), { recursive: true });
fs.copyFileSync(uiFile, path.join(targetDir, 'ui', 'app.html'));

console.log(`Deployed SprintForge plugin to ${targetDir}`);
