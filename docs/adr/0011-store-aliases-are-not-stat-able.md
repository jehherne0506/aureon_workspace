# Store app aliases cannot be validated with a file-exists check

Measured on this machine: Windows Terminal is installed — `spawn('wt.exe', ['--version'])` returns status 0 — but Node's `fs.existsSync('C:\Users\USER\AppData\Local\Microsoft\WindowsApps\wt.exe')` returns `false` and `fs.lstatSync` throws ENOENT, because the WindowsApps entry is a reparse point inside a package, not a file Node can stat (Python's `os.path.exists` says `true` for the same path).

Consequence for item validation (plan 4.3 A "Executable path", "Test launch" and the missing-application journey in section 6, Journey E): an Application item whose Executable path points at a Store alias must not be declared missing by a plain `existsSync`. Validate with an `access`/`stat` that tolerates reparse points, or by asking Windows (e.g. `where.exe`, or attempting `spawn` only on explicit "Test launch"). PowerShell 5.1 (`powershell.exe`) and `cmd.exe` are ordinary files and validate normally; `pwsh` is not installed.
