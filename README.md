<div align="center">

  <img src="resources/icon.png" width="84" alt="Aureon icon" />

  <h1>Aureon</h1>

  <p><strong>A Windows desktop app that keeps your working environment persistent.</strong></p>
  <p>Group your apps, folders, websites, commands, and notes into Workspaces. Open everything in one Launch, and save Sessions so you can pick up right where you left off.</p>

  <p>
    <a href="https://github.com/jehherne0506/aureon_workspace/releases"><img src="https://img.shields.io/badge/release-v1.0.0-d4942a?style=flat-square" alt="Release v1.0.0" /></a>
    <img src="https://img.shields.io/badge/platform-Windows%2011%20(x64)-4a8fd4?style=flat-square" alt="Platform Windows 11 x64" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2f9e79?style=flat-square" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/stack-Electron%20·%20Vue%203%20·%20TypeScript-54647a?style=flat-square" alt="Electron, Vue 3, TypeScript" />
  </p>

  <p>
    <a href="#download-and-install">Download</a> ·
    <a href="#screenshots">Screenshots</a> ·
    <a href="#key-features">Features</a> ·
    <a href="#run-or-build-from-source">Build from source</a> ·
    <a href="CHANGELOG.md">Changelog</a>
  </p>

</div>

<p align="center">
  <img src="docs/screenshots/home-dark.png" alt="Aureon Home screen in Dark theme" width="100%" />
</p>

---

## How Aureon works

Aureon organizes your work around four simple ideas:

- **Workspace**: An activity, such as Web Development, Cybersecurity Lab, or University Research. It holds the apps, folders, websites, and commands you open together.
- **Launch**: One action that opens every enabled item in a Workspace, either one after another (Sequential) or together (Parallel).
- **Note**: A record of your current objective, next actions, and Markdown notes about where you left off.
- **Session**: A named snapshot of a Workspace's items and Note. Restore a Session later to return to that exact setup.

> **The v1.0 promise:** Aureon restores everything about a Session except where your windows sat.

---

## Download and install

Download the Windows installer from [GitHub Releases](https://github.com/jehherne0506/aureon_workspace/releases):

- **File**: `Aureon-Setup-1.0.0.exe` (Windows 11, x64)
- **Checksums**: Verify your download with `SHA256SUMS.txt` on the release page.

Good to know before you install:

- Installs **per-user** — no administrator prompt required.
- Never stores your database inside `Program Files`.
- Uninstalling Aureon leaves `%LOCALAPPDATA%\Aureon\` untouched, so your Workspaces, Notes, and Sessions stay safe.

---

## Screenshots

### Dark and Light themes

| Dark theme | Light theme |
| :---: | :---: |
| ![Home screen in Dark theme](docs/screenshots/home-dark.png) | ![Home screen in Light theme](docs/screenshots/home-light.png) |

### Workspaces and Notes

| Workspace overview | Markdown notes and preview |
| :---: | :---: |
| ![Workspace overview](docs/screenshots/workspace-detail-dark.png) | ![Workspace Notes with Markdown preview](docs/screenshots/workspace-notes-dark.png) |

### Sessions and Appearance settings

| Saved Sessions | Theme, accent, and density settings |
| :---: | :---: |
| ![Sessions view](docs/screenshots/sessions-dark.png) | ![Settings appearance section](docs/screenshots/settings-dark.png) |

---

## Key features

- **Workspaces**: Create, edit, duplicate, archive, favourite, search, and reorder Workspaces. Pick an icon, monogram, or emoji mark and an accent colour for each one.
- **Workspace items**:
  - **Applications**: Pick from installed desktop programs and Microsoft Store app aliases, or browse for an `.exe`. Add arguments, a working folder, and a launch delay.
  - **Folders**: Open local or network project folders in File Explorer.
  - **Websites**: Open URLs in your default browser, Chrome, or Edge.
  - **Commands**: Run `cmd` or `powershell` commands with an explicit working folder and optional timeout.
- **Launch engine**: Launch items in **Sequential** or **Parallel** mode. Watch live step progress, cancel remaining steps, and retry or skip steps that fail.
- **Command safety**: Commands ask for your approval before their first run. Editing a command clears its approval. You can stop any running command that Aureon started.
- **Workspace Notes**: Track your current objective, next action checklist, and Markdown notes with automatic saving and sanitized preview.
- **Sessions and Restore**: Save named snapshots of items and notes. Search and pin Sessions. Preview what will open, ask, or fail before restoring.
- **System tray and Quick Launcher**: Press `Ctrl+Alt+K` from any app to open a compact keyboard-first launcher. Launch Workspaces, restore recent Sessions, or stop running commands without leaving what you are doing.
- **Settings and backups**: Configure startup with Windows, close to tray, exit confirmation, landing screen, theme (`system`, `dark`, or `light`), accent colour, layout density, and global shortcut. Create manual database backups and open the data folder directly from Settings.

---

## Keyboard shortcuts

| Shortcut | Where it works | Action |
| --- | --- | --- |
| `Ctrl+Alt+K` | Anywhere in Windows | Open or hide the **Quick Launcher** (configurable in **Settings → Shortcuts**) |
| `Alt+1` | Inside Aureon | Go to **Home** |
| `Alt+2` | Inside Aureon | Go to **Workspaces** |
| `Alt+3` | Inside Aureon | Go to **Sessions** |
| `Alt+4` | Inside Aureon | Go to **Settings** |
| `Ctrl+E` | Inside Notes | Toggle between plain text editor and Markdown preview |

---

## Run or build from source

### Requirements

- Windows 11 (x64)
- Node.js 22 or newer and npm

### Install and run

```powershell
npm ci
npm run dev
```

### Available scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start Aureon from source with hot reload |
| `npm run build` | Build main, preload, and renderer into `out/` |
| `npm start` | Preview the last build in `out/` |
| `npm run typecheck` | Type-check the renderer and main process |
| `npm test` | Run unit tests with Vitest |
| `npm run e2e` | Run end-to-end tests against `out/` with Playwright and Electron |
| `npm run dist` | Build `out/` and package `dist/Aureon-Setup-1.0.0.exe` |

### Build the Windows installer

```powershell
npm run dist
```

This creates a per-user NSIS installer at `dist/Aureon-Setup-1.0.0.exe` using `electron-builder.yml`.

---

## Where your data lives

Aureon stores all data locally in `%LOCALAPPDATA%\Aureon\`:

- `context.db` — SQLite database (WAL mode)
- `backups\` — automatic pre-migration backups and manual backups from Settings
- `logs\` — application logs

Set the `AUREON_DATA_DIR` environment variable to use a different folder. Automated tests use this variable so they never touch your real data.

---

## Known limits of v1.0

- **No window layout restore**: Aureon reopens your apps, folders, websites, and commands, not where their windows sat. Use PowerToys Workspaces if you need window layout restore.
- **No duplicate-app detection**: Launching a Workspace does not check whether an app is already open.
- **No elevated commands**: Commands never run as administrator. Aureon only stops processes that it started itself.

---

## Project layout

```text
src/shared/      shared constants, types, Zod schemas, and IPC contract
src/preload/     contextBridge API exposed as window.aureon
src/main/        Electron main process: SQLite DB, IPC, launch engine, tray, windows
src/renderer/    Vue 3 + TypeScript + Tailwind CSS v4 user interface
resources/       app icons (icon.png and multi-size icon.ico)
tests/unit/      Vitest unit tests
tests/e2e/       Playwright Electron end-to-end tests
docs/            ADRs, benchmark measurements, screenshots, and the build plan
.github/         CI workflow, issue templates, and pull request template
```

---

## License

Aureon is released under the [MIT License](LICENSE).
