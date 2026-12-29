# Runtime footprints on this machine and the missing Rust toolchain

Measured in this session (see `docs/measurements/measure.js`, results in `last-report.json`):

| Thing | Measured |
|---|---|
| Machine | ASUS Vivobook X1605VA, 15.6 GB RAM (3.5–4.1 GB free while Chrome runs 45 processes), 144 GB free of 475 GB on C: |
| Plan's stated target machine | "16 GB RAM and approximately 25 GB free storage" — the storage figure is stale; free disk is 144 GB |
| Rust toolchain | `rustc`, `cargo`, `rustup` all missing; no Visual Studio or Build Tools directory; `vswhere` absent |
| Electron 45.8.2 (Node 24.24, Chromium 156) | 188–198 MB across 3 processes with only the tray; 305–321 MB across 4 processes with one window |
| Electron startup | 0.37 s median to ready (three warm runs: 364/369/464 ms); first-ever launch 4.1 s |
| `node:sqlite` inside Electron | works, SQLite 3.54.1, no native module to rebuild; 66 ms to require koffi, 1 ms to load user32, 2 ms to open the database |
| Win32 calls from Electron (koffi) | EnumWindows over ~40 visible windows: 3.6–5.6 ms median; SetWindowPos, Tray and global shortcut all worked |
| `Control+Alt+Space` | registered with no conflict |
| `better-sqlite3` | also installed and ran under Electron here (prebuilt binary, SQLite 3.54.1) — kept as the fallback if `node:sqlite` misbehaves |
| Packaged v0.1 (`dist/win-unpacked/Aureon.exe`, see `docs/measurements/packaged-v0.1.json`) | 544 MB across 5 processes with main window open; 544 MB across 5 processes hidden to tray (both main window and pre-warmed Quick Launcher stay warm for instant reopen); 1.51 s median warm startup to sidebar ready (three warm runs: 1442/1513/1601 ms; cold start 4.51 s); NSIS installer 125.9 MB |

Two constraints follow. The plan's "idle RAM under 100 MB where practical, active under 250 MB" cannot be met by an Electron runtime — Electron is at 188–198 MB idle-to-tray and 305–321 MB with a window before any app code runs. And Tauri 2, as the plan specifies it, cannot be built on this machine today: it needs Rust plus the MSVC linker and Windows SDK, none of which are installed. No Tauri footprint was measured, because building one requires that install.

The framework choice is open (round 1); this ADR records only what was measured.

---

Superseded in part by ADR 0005 (framework decided: Electron 45, Electron's measured numbers adopted as the targets).
