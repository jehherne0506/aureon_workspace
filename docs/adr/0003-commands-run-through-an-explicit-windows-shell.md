# A Command runs through an explicit Windows shell

Measured on this machine (Node 22 and Electron's Node 24.24): `spawn('npm', ['--version'])` fails with ENOENT, `spawn('npm.cmd', …)` without a shell fails with EINVAL, and only `cmd.exe /d /s /c "npm --version"` returns 10.9.2. npm, npx and every other `.cmd` shim on Windows need a command interpreter between the app and the program.

The plan (section 4.3 D, section 10.1) says to "use argument arrays where possible" and "avoid constructing commands through unsafe string concatenation". That cannot be met for the commands the user will actually write (`npm run dev`): on Windows a Command is a script string plus the shell that runs it. The security property therefore has to come from the record itself — an explicit shell type (PowerShell 5.1 or cmd.exe), a configured script, a working directory, a confirmation rule — and from never building that string out of imported or external data.

Related measured facts: PowerShell 5.1 is present and `pwsh` is not; `wt.exe` is present; `vmrun.exe` (VMware Workstation) is present with 0 VMs running, so starting the Kali VM is a Command, not a new item type.
