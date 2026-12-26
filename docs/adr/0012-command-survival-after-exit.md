# A Command's survival after Context exits is decided at spawn time, not at exit time

Constraint settled in round 1, by measurement. Electron 45 on this machine: two `cmd.exe` children started from the main process, then the app exited with `app.exit(0)`.

| How the child was spawned | ~2 s after the parent exited |
|---|---|
| `spawn(..., { detached: true })` + `child.unref()` | **still running** |
| `spawn(...)` without `detached` | **gone** |

So the plan's "Exit Context — terminates Context's background operations and child processes where appropriate" (4.9) cannot be one rule. Whether a Command outlives Context is fixed at the moment it is spawned, not at exit. Separately, `taskkill /PID <pid> /T /F` killed the child and its two grandchildren (measured), which is the only tool for stopping an owned process's tree — and Context must never call it on a process it did not start (the **foreign process** rule).

The plan's answer is a per-Command flag ("keep running after Context exits"); whether v0.1 ships that flag and what its default is, is put to round 2.
