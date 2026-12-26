# Aureon

A Windows desktop app that keeps a working environment itself persistent: organise, launch and resume the apps, folders, websites and commands that belong to one activity.

## Language

**Workspace**: A named activity the user returns to, holding the items it opens and the notes about where they left off. A Workspace is the current definition; a **Session** is a past one.
_Avoid_: profile, project, environment, context

**Workspace item**: One entry in a Workspace — an application, a folder, a website or a command. An item is a definition to open, never something already running.
_Avoid_: resource, shortcut, entry

**Command**: The one Workspace item type that runs code: a configured shell program started as a child process. A Command is the only item that can change the machine.
_Avoid_: script, task, job

**Launch**: One execution of a Workspace's enabled items, in order, producing a **Launch result**. A Launch is not a Workspace and not a Session.
_Avoid_: start, run, open

**Launch result**: What actually happened in one Launch: items opened, failed, left out, and commands still running. A partial Launch is never reported as a success.
_Avoid_: report, status, log

**Note**: The workspace's plain-text "where I left off" — one objective, one next action, a body. A **Session** stores a copy of the Note as it was when saved.
_Avoid_: memo, description, summary

**Session**: A saved snapshot of a Workspace's items plus the user's **Note**, frozen at a point in time. Editing the Workspace afterwards never changes a Session; the **Note** is part of the Session, not only of the Workspace.
_Avoid_: snapshot, state, restore point, history

**Restore**: Opening the supported parts of a Session again, always after a preview that lists what will open, and showing the Session's **Note**. Restore reads a Session; it never edits the Workspace. A Restore does not put windows back where they were.
_Avoid_: resume, reload, rehydrate

**Approved command**: A **Command** the user has allowed to run without being asked again. Editing its script makes it unapproved again.
_Avoid_: trusted command, auto-run

**Owned process**: A process Aureon started itself, and therefore may stop. A **foreign process** was already running before the Launch; Aureon must never stop it.
_Avoid_: child process (for anything not started by Aureon)

**Favourite**: A Workspace pinned to the Home screen.
