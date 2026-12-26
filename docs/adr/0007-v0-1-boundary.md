# v0.1 checklist is in the plan's own order; the Session keeps the note

Decided in round 1. v0.1 ships, in this order:

1. **Workspaces** — create, edit, duplicate, delete, archive, favourite, icon/accent, reorder (plan 4.2).
2. **Workspace items** — application, folder, website, Command (4.3).
3. **Launch engine** — sequential and parallel, progress, cancel remaining, retry/skip a failed step, launch result (4.4).
4. **Workspace Notes** — autosaved, plain text/basic Markdown, last-modified timestamp, visible on the workspace detail screen and Home (4.7).
5. **Sessions** — a named snapshot of the item list as it was, plus the user's note; save, restore with a preview, rename, delete, browse by workspace, search, pin (the reduced 4.5).
6. **Tray + global launcher** — `Ctrl+Alt+Space` opens a compact launcher: search a workspace, launch it, restore a recent session (4.9).

**Out of v0.1.** The Action manager (plan 4.6 — 17 bullets: named Actions, step types Wait/Notification/Run command, templates, execution history; tables `actions`, `action_steps`) is deferred at the owner's request — "drop the actions feature for now": it is not in v0.1 and nothing in the v0.1 schema depends on it. Activity (4.8 — 22 bullets, `activity_events`) and the full Settings page are deferred with it. With Activity deferred there is no event store, so Home's Recent activity block (4.1 D, 4 bullets) and its Action row go too; with Actions gone, Home's Quick actions block (4.1 C, 4 example bullets) and the launcher's "Run a quick action" (4.9) vanish as well. Home is left with Continue working, Workspace shortcuts and the empty state. Duplicate handling is gone with 0006: the Application item's "Duplicate handling preference" (4.3) and the three Duplicate-handling bullets in 4.4 (Skip / Launch another instance / Always use the configured default).

**Count.** Section 4 has 173 feature bullets in nine areas. The six kept areas hold 119 bullets (4.1 — 23, 4.2 — 13, 4.3 — 46, 4.4 — 15, 4.7 — 9, 4.9 — 13). Removing 13 of those: 4.1's four Quick-actions examples and four Recent-activity rows, 4.9's "Run a quick action", 4.3's "Duplicate handling preference", and 4.4's three duplicate-handling bullets (Skip / Launch another instance / Always use the configured default) leaves 106. The narrowed Session (4.5) adds the 8 Session-management bullets that survive (the plan lists 9; "Duplicate session metadata" is dropped) — Save, Restore, Rename, Delete, Browse, Search, Pin, View results — and records 9 of the plan's 10 fields, all except Window positions. **114 of 173 bullets (66%) ship in v0.1.**

It leaves **6 of the plan's 10 tables**: `workspaces`, `workspace_items`, `sessions`, `workspace_notes`, `preferences`, `schema_migrations`. `session_items` is folded into the Session's snapshot (a Session is one JSON document plus name/workspace/pinned/description/timestamps); `actions`, `action_steps` and `activity_events` are not created in the first migration (see 0011).

**Why.** The plan lists 173 bullets, a 19–27 day build, and four workspaces' worth of journeys. A launcher that opens three real workspaces reliably is the thing that makes the app worth keeping; an Action builder and an activity timeline are multipliers on a launch engine that does not exist yet. The plan's own roadmap put the Action manager and the tray in the same phase (Phase 4, "Actions and persistent experience") — the tray is the daily payoff, so it stays and the Action manager goes.

**Considered options.** The full plan as written (173 bullets, never ships). Launcher-only with no Sessions (loses the resume-my-note differentiator). Tray deferred to v0.2 (the hotkey is the reason the app exists on a busy desktop, and it costs one global shortcut registration, measured working here). The cut above (chosen).

**Consequences.** Of the plan's 20 functional test rows, 14 stay in v0.1 as written; "Launch duplicate application" is removed with duplicate detection (0006) and "Run action" with the Action manager; "Import configuration", "Close main window", "Exit Context" and "Restart Windows" wait for Settings/import/installer work in v0.2. Adding Actions back is one migration and one module; nothing in the v0.1 data model blocks it.
