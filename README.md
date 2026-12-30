# SprintForge

Git-native Epics, Sprints, and User Stories plugin & MCP App for Antigravity, with an automated, iterative, multi-agent delivery pipeline (Planner, Verifier, Developer, Builder, Releaser).

**Please note** that SprintForge may increase model usage when compared to other development workflows.

## Prerequisites

- **Node.js 20+** (`node` and `npm` on `PATH`)
- **Git** (`git` on `PATH`)

## Install on a New Workstation

```bash
git clone https://github.com/jimsammartino/sprintforge.git
cd sprintforge
npm ci
npm run build:deploy
```

`npm run build:deploy` compiles the React MCP App UI (`dist/ui/index.html`) and bundled MCP server (`dist/server/sprintforge-server.mjs`), then installs the complete plugin bundle into:

- **Windows:** `%USERPROFILE%\.gemini\config\plugins\sprintforge`
- **macOS / Linux:** `~/.gemini/config/plugins/sprintforge`

Antigravity discovers the plugin directory automatically—no manual registration needed.

## Updating an Existing Workstation

```bash
git pull
npm ci
npm run build:deploy
```

> If Antigravity is already running when you redeploy, refresh or restart the `sprintforge_sprintforge` MCP server from **MCP Servers** settings (or restart Antigravity) so the running server picks up the newly built bundle.

## Scripts

| Command | Description |
| --- | --- |
| `npm run build` | Build the single-file UI (`vite`) and bundled ESM server (`esbuild`) |
| `npm run deploy` | Copy `plugin/` assets and built artifacts into `~/.gemini/config/plugins/sprintforge` |
| `npm run build:deploy` | Build and deploy in one step |
| `npm test` | Run the Node test suite (`tests/*.test.mjs`) |

## License

[MIT](./LICENSE)
