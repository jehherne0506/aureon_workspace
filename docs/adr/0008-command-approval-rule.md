# Commands run through an explicit shell and are never trusted on first sight

Decided in round 1, completing 0003. A Command is a record `{ shell, script, workingDirectory, autoRun }`: `shell` is PowerShell 5.1 or cmd.exe (both present; `pwsh` is not), `script` is the text the shell runs, `workingDirectory` is the absolute directory it starts in, and `autoRun` is the one bit that decides whether a Session Restore or a Launch may start it without asking. The Command is run as `cmd.exe /d /s /c "<script>"` (or PowerShell's `-NoProfile -File`), which is the only form that works for `npm` — bare `spawn('npm')` is ENOENT and `npm.cmd` without a shell is EINVAL.

The confirmation rule: the first run of any newly created or edited Command shows the exact script and working directory and asks. After that, the user may tick "always allow for this command", which sets `autoRun`. A Session Restore starts only `autoRun` Commands; every other Command is listed in the restore preview and asks. Nothing ever runs elevated. An edited script clears `autoRun` and forces a fresh confirmation — a changed command is a new command.

Why: the plan's section 10.1 asks for "argument arrays where possible", which cannot be met for the commands the user will actually write. The security property comes from the record (explicit shell, exact text shown before it runs, one explicit approval bit) and from never building the script out of imported or external data.

Considered options: prompt every time (chosen baseline); approve once, silently rerun forever (chosen as the opt-in the user sets); run anything trusted silently (rejected — no trust store exists in v0.1).
