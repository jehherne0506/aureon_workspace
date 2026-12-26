# Position on the alternatives, and the v0.1 acceptance walk

Decided in round 1. Context exists for the parts PowerToys Workspaces, ARCYN (MIT, .NET/WPF, v1.6.0) and Workspace Organizer do not have: per-workspace Commands, notes with a next action, and a Session that carries the note. Window layout is explicitly left to PowerToys (section 1.4 of the plan gains that line). v0.1 is accepted when three real workspaces launch cold from the tray hotkey, each finishing with a launch result that names every failure, and Development shows `npm run dev` still running:

| Workspace | Items | Measured on this machine |
|---|---|---|
| Development | VS Code + `Documents/Web Dev/personal-portfolio` + `npm run dev` (cmd) + portfolio site | Code.exe and the folder exist; npm 10.9.2 answers through `cmd.exe /d /s /c`; Chrome and Edge exist |
| Cybersecurity | Obsidian + the vault `Documents/Cybersecurity CPTS July 6, 2026` (479 Markdown notes) + Kali VM + lab + learning sites | Obsidian.exe exists; `vmrun.exe` exists with 0 VMs running; the Kali VM directory plus its 20+ vmdk parts exist |
| University | folder + learning sites | folder exists under Documents |

Considered options: Development only as a walking skeleton; all four including Personal (chosen: the three above, Personal excluded because it has no launch target that differs from the other two).

Consequences: this walk is the definition of "done" for v0.1 and replaces "the interface looks correct". Each item type appears at least once across the three workspaces (application, folder, website, Command — including one long-running command), which is what makes it a sufficient test.
