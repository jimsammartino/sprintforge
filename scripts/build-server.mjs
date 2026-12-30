import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const outDir = path.join(rootDir, 'dist', 'server');
fs.mkdirSync(outDir, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(rootDir, 'src', 'index.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: path.join(outDir, 'sprintforge-server.mjs'),
  banner: {
    js: [
      'import { createRequire as __sfCreateRequire } from "node:module";',
      'const require = __sfCreateRequire(import.meta.url);',
    ].join('\n'),
  },
  sourcemap: false,
  minify: false,
});

console.log('Built dist/server/sprintforge-server.mjs');
