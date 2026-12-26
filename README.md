# Aureon

A Windows desktop app that keeps a working environment persistent. A **Workspace**
is an activity — Development, Cybersecurity, University — that holds the applications,
folders, websites and commands it opens, plus a **Note** about where you left off.
One action launches the whole Workspace. A **Session** is a named snapshot of that
Workspace's items and Note, so you can come back to it later.

The promise of v0.1: *Aureon restores everything about a Session except where your
windows sat.*

## Status

Parts **P0–P3** of the build plan are done: the scaffold builds, runs and is tested,
and the vertical slice works — create a workspace, add an application item and
launch it. See `docs/plan.txt` (the build plan, section 8 is the progress list) and
`GLOSSARY.md` (the words the product uses).

## Requirements

- Windows 11
- Node.js 22 or newer and npm (measured here: Node v22.13.0, npm 9.x/10.x)

## Run from source

```bash
npm install
npm run dev        # opens the app with hot reload
```

`npm install` does not fetch the Electron binary. The first `npm run dev` (or
`npx electron --version`) downloads it into `node_modules/electron/dist`, so that
first start takes a minute longer than later ones.

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the app from source with hot reload |
| `npm run build` | Build main, preload and renderer into `out/` |
| `npm start` | Run the last build (`out/`) |
| `npm run typecheck` | Type-check the renderer and the main process |
| `npm test` | Run the unit tests (vitest) |
| `npm run e2e` | Run the browser tests (Playwright — wired up in P4) |
| `npm run dist` | Build the Windows installer (electron-builder — wired up in P14) |

## Where data lives

`%LOCALAPPDATA%\Aureon\` holds the database (`context.db`), its `backups\` and the
`logs\`. Setting the environment variable `AUREON_DATA_DIR` points the app at a
different folder (tests use this so they never touch your real data).

## Shortcut

`Ctrl+Alt+K` opens the launcher (wired up in P12).

## Known limits of v0.1

- No window layout: Aureon restores everything about a Session except where the
  windows sat (use PowerToys Workspaces for layout).
- No duplicate-application detection.
- Nothing runs elevated, and Aureon only ever stops processes it started itself.

## Layout

```
src/shared/     constants and types shared by main, preload and renderer
src/preload/    the contextBridge API exposed to the renderer as window.aureon
src/main/       Electron main process: windows, data, launch engine (P1 onwards)
src/renderer/   Vue 3 + TypeScript + Tailwind 4 UI
tests/unit/     vitest tests for main-process logic
docs/           ADRs, measurements and the build plan
```
