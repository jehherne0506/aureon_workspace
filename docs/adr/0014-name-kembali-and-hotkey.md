# The app is named Kembali; its launcher hotkey is Ctrl+Alt+K

Decided at the end of the design rounds (owner: "you decide name and hotkey"). The project directory is `Documents/Web Dev/kembali`, the app name is **Kembali** (Malay for "come back / return" — the product's promise is that you return to where you left off), the executable is `Kembali.exe`, the app id is `com.kembali.app`, and the data folder is `%LOCALAPPDATA%\Kembali`.

Why the old name was dropped: `context.ai` ships a product called **Context Desktop** for Windows whose dictation shortcut is `Control+Alt+Space` — the same shortcut this plan had picked as its default — and `npm` already has `context@4.0.18`. Checked on 2026-12-26: npm `kembali` is free (404), and no desktop product named Kembali was found (kembali.dev serves a parked page, kembali.co is a nail salon, kembali.com is for sale).

The launcher hotkey is **`Ctrl+Alt+K`**. Measured free on this machine (Electron 45.8.2 globalShortcut, `docs/measurements/hotkey-k-probe.js`), and it differs from the two shortcuts already in use by look-alike products: `Ctrl+Alt+Space` (context.ai Context Desktop, Workspace Organizer) and `Win+Ctrl+`` (PowerToys Workspaces editor). Also measured free here: Control+Alt+Shift+K. The shortcut stays configurable, and when `globalShortcut.register` returns false the Settings screen must say the shortcut is taken by another app — never fail silently.

ADRs 0001–0013 use the working title "Context" for the app. From this ADR onward the name is Kembali; nothing else in those ADRs changes. The one column name that shifts with this ADR: the Session's saved Note is stored as `note_json` (the three Note fields as JSON text), not `note`.

