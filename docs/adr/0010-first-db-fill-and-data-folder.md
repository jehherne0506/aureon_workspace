# Measurement: first fill of an empty database, and where the data folder lands

Not a decision — what was measured in Electron 45 on this machine (`docs/measurements/db-fill-probe.json`, `node-sqlite-write-probe.json`).

`node:sqlite` (SQLite 3.54.1) with foreign keys on and WAL journaling created the three main tables (`workspaces`, `workspace_items`, `sessions`), inserted one Workspace, 12 Workspace items (3 of each type) and one Session whose snapshot JSON is 3929 bytes, and read the Session row back: **65 ms**, leaving a 4096-byte database file plus 61832-byte WAL at the moment of the read. One Session of 12 items is ~3.9 KB, so 100 Sessions is ~380 KB.

A single `node:sqlite` note write takes ~2.8 ms: 100 writes one per transaction = 707 ms, 100 writes inside one transaction = 2 ms. Autosave therefore needs a debounce (one write per pause, not one per keystroke).

`app.getPath('userData')` returns `%APPDATA%\Electron` until the app sets a name; `app.setName('Context')` makes it `%APPDATA%\Context`, and Electron then creates `ShaderCache` and `GPUPersistentCache` there (~552 KB on first run). `%LOCALAPPDATA%\Context` does not exist. The plan's section 15 says `%LOCALAPPDATA%\Context\context.db`; Electron's default for `userData` is `%APPDATA%`. Which one the database lives in is a round 2 question.

Also measured: `better-sqlite3` installs and runs under Electron here too (prebuilt binary), kept only as a fallback — `node:sqlite` needs no native module. `require('koffi')` costs 66 ms of main-process startup, loading `user32.dll` 1 ms, opening the database 2 ms.
