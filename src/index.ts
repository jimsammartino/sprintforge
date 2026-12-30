import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createSprintForgeServer } from './server.js';

function parseArgs(argv: string[]): { dataDir: string; htmlPath?: string } {
  let dataDir = path.join(os.homedir(), '.gemini', 'data', 'sprintforge');
  let htmlPath: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--data-dir' && argv[i + 1]) {
      dataDir = argv[++i];
    } else if (arg.startsWith('--data-dir=')) {
      dataDir = arg.slice('--data-dir='.length);
    } else if (arg === '--html' && argv[i + 1]) {
      htmlPath = argv[++i];
    } else if (arg.startsWith('--html=')) {
      htmlPath = arg.slice('--html='.length);
    }
  }

  return { dataDir, htmlPath };
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const parsed = parseArgs(process.argv.slice(2));

const htmlPathCandidates = [
  ...(parsed.htmlPath ? [parsed.htmlPath] : []),
  path.resolve(__dirname, '../ui/app.html'),
  path.resolve(__dirname, '../ui/index.html'),
  path.resolve(__dirname, '../../dist/ui/index.html'),
];

const { server } = createSprintForgeServer({
  dataDir: parsed.dataDir,
  htmlPathCandidates,
});

const transport = new StdioServerTransport();
await server.connect(transport);
