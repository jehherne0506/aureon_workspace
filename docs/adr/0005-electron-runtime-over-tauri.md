# Context is one executable on Electron; the plan's Rust half is dropped

Decided in round 1. The plan (section 2, section 8) named Tauri 2 with a Rust backend and a Vue 3 + TypeScript + Vite + Tailwind front end. Context is built as one Electron 45 application instead: Vue 3 + TypeScript + Vite + Tailwind for the renderer, TypeScript in the main process for everything the plan called "Rust modules" (launch, process lifecycle, windows, tray, shortcuts, database, migrations, security).

Why: no Rust toolchain, MSVC linker or Windows SDK is installed here (`rustc`, `cargo`, `rustup`, Visual Studio, Build Tools all absent), so Tauri cannot build on this machine at all. Electron runs here now — Electron 45.8.2 measured 188 MB across 3 processes tray-only, 305 MB across 4 with a window, 0.37 s median to ready, and `node:sqlite` (SQLite 3.54.1) works inside it with no native module. Win32 calls work from Electron without a compiler, through `koffi`.

Considered options: Tauri 2 (cannot build without installing Rust + VS Build Tools first; backend in a language the owner does not use); Electron 45 (chosen); a pure web app (the plan's Desktop-first principle rules it out because it cannot touch processes or windows).

Consequences: section 11's resource targets — idle RAM under 100 MB, active under 250 MB — are retired and replaced by the measured numbers (188 MB / 305 MB). Sections 2 and 8 of the plan are rewritten: "Rust modules" become main-process TypeScript modules with the same names. Anyone reading the plan later will wonder why it says Rust, so keep this ADR.
