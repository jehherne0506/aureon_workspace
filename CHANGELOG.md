# Changelog

All notable changes to Aureon are listed here.

This project follows [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-30

First stable release of Aureon for Windows 11 (x64).

### Added

- **Workspaces**: Create, edit, duplicate, archive, favourite, search, and reorder Workspaces. Choose an icon, monogram, or emoji mark and an accent colour for each Workspace.
- **Workspace items**: Add applications (with arguments, working folder, and launch delay), folders, websites (default browser, Chrome, or Edge), and commands (`cmd` or `powershell`).
- **Installed apps picker**: Browse installed desktop programs and Microsoft Store app aliases when adding an application.
- **Launch engine**: Open a whole Workspace in sequential or parallel order. Track step progress live, cancel remaining steps, and retry or skip failed steps.
- **Command safety**: Commands ask for approval before their first run and clear approval when edited. Stop any running command that Aureon started.
- **Workspace Notes**: Save your current objective, next action, and Markdown notes with automatic saving and sanitized preview.
- **Sessions and Restore**: Save named snapshots of a Workspace's items and Note. Browse, search, and pin Sessions. Preview what will open, ask, or fail before restoring.
- **System tray and Quick Launcher**: Press `Ctrl+Alt+K` from any app to launch Workspaces, restore recent Sessions, or stop running commands.
- **Settings**: Control startup with Windows, close to tray, exit confirmation, landing screen, theme (`system`, `dark`, or `light`), accent colour, layout density, global shortcut, database backups, and data folder access.
- **Warm Editorial Studio UI**: Custom typography (`Fraunces`, `Plus Jakarta Sans`, and `JetBrains Mono`) with dark and light themes.
- **Windows installer**: Per-user NSIS installer (`Aureon-Setup-1.0.0.exe`). No administrator prompt is required. Uninstalling keeps `%LOCALAPPDATA%\Aureon\` safe.

### Known limits

- Window positions and sizes are not restored.
- Launching a Workspace does not check if an app is already open.
- Commands never run as administrator.
