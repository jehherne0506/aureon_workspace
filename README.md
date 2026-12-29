# Aureon

A Windows desktop app that keeps a working environment persistent.

A **Workspace** is an activity — such as Development, Cybersecurity, or University — that holds the applications, folders, websites, and commands you open together, plus a **Note** about where you left off. One **Launch** opens the whole Workspace. A **Session** is a named snapshot of that Workspace's items and Note so you can come back to it later.

> **The v0.1 promise:** Aureon restores everything about a Session except where your windows sat.

## What v0.1 includes

- **Workspaces**: create, edit, duplicate, archive, favourite, icon/accent styling, search, and reorder.
- **Workspace items**: applications (with arguments, working folder, and launch delay), folders, websites (default browser, Chrome, or Edge), and commands (`cmd` or `powershell`).
- **Launch engine**: sequential or parallel launches, live step progress, cancel remaining steps, retry or skip failed steps, and clear launch results.
- **Command safety**: commands run through an explicit Windows shell, ask before their first run, clear approval if edited, and let you stop any command Aureon started.
- **Workspace Notes**: current objective, next action, and Markdown notes with debounced autosave and sanitized preview.
- **Sessions & Restore**: save immutable snapshots of items and notes, browse/search/pin sessions, preview what will open or ask before restoring, and view the saved Note alongside the Restore report.
- **System tray & Quick Launcher**: `Ctrl+Alt+K` opens a compact keyboard-first launcher from any app to launch workspaces, restore recent sessions, or stop running commands.
- **Settings**: start with Windows, close to tray, confirm on exit, landing screen, theme (system/dark/light), accent colour, density, global shortcut recorder, database backup, and data folder access.

## Requirements

- Windows 11 (x64)
- Node.js 22 or newer and npm (for running from source or building the installer)

## Run from source

```powershell
npm ci
npm run dev
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Start Aureon from source with hot reload |
| `npm run build` | Build main, preload, and renderer into `out/` |
| `npm start` | Preview the last build in `out/` |
| `npm run typecheck` | Type-check both the renderer and the main process |
| `npm test` | Run unit tests (Vitest) |
| `npm run e2e` | Run end-to-end tests against `out/` (Playwright + Electron) |
| `npm run dist` | Build the Windows NSIS installer into `dist/` |

## Build the Windows installer

```powershell
npm run dist
```

This builds `out/` and packages a per-user Windows installer (`dist/Aureon-Setup-0.1.0.exe`) using `electron-builder.yml`.

- Installs per-user (no administrator prompt required).
- Never stores the database inside `Program Files`.
- Uninstalling Aureon leaves `%LOCALAPPDATA%\Aureon\` untouched so your workspaces, notes, and sessions stay safe.

## Where data lives

`%LOCALAPPDATA%\Aureon\` stores:

- `context.db` — the SQLite database (WAL mode)
- `backups\` — automatic pre-migration backups and manual backups from Settings
- `logs\` — application logs

Set the `AUREON_DATA_DIR` environment variable to point Aureon at a different folder (automated tests use this so they never touch your real data).

## Global shortcut

- `Ctrl+Alt+K` opens the **Quick Launcher** from any application (configurable in **Settings → Shortcuts**).
- Inside Aureon, press `Alt+1` through `Alt+4` to jump between Home, Workspaces, Sessions, and Settings.

## Known limits of v0.1

- **No window layout restore**: Aureon reopens your apps, folders, websites, and commands, not where their windows sat (use PowerToys Workspaces for window layouts).
- **No duplicate-application detection**: launching a workspace does not check whether an application is already open.
- **No elevated commands**: nothing runs as administrator, and Aureon only ever stops processes it started itself (**Owned processes**).

## Project layout

```text
src/shared/     shared constants, types, zod schemas, and IPC contract
src/preload/    contextBridge API exposed to the renderer as window.aureon
src/main/       Electron main process: SQLite DB, IPC, launch engine, tray, windows
src/renderer/   Vue 3 + TypeScript + Tailwind CSS v4 user interface
resources/      app icons (icon.png and multi-size icon.ico)
tests/unit/     Vitest unit tests
tests/e2e/      Playwright Electron end-to-end tests
docs/           ADRs, benchmark measurements, and the build plan
```
