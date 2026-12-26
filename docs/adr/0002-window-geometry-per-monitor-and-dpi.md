# Window geometry depends on the calling process's DPI awareness and on the monitor

This machine has two displays: primary 1536×960 at 125% scale, secondary 1920×1080 at 100% with origin x = −1920. Window coordinates are therefore not a single unit system.

Measured with `SetWindowPos` asking for x=40 y=60 w=900 h=640:

| Caller | Result reported by GetWindowRect |
|---|---|
| PowerShell 5.1 (DPI-unaware) moving a Notepad window | x=50 y=75 w=1125 h=800 — the request was silently scaled by 1.25 |
| Electron 45 (DPI-aware) moving its own window, asking 100,120 1100×700 | x=100 y=120 w=1100 h=700 — exact, physical pixels |
| Electron 45 moving a Notepad window, asking 100,120 1100×700 | x=100 y=120 w=1475 h=995 — Notepad adjusts the frame it is given |

The plan (section 4.5, "Window positions: coordinates and dimensions, where available") never mentions DPI or multiple monitors. The settled constraint: a stored window position is a rectangle plus the monitor it was measured on plus the scale it was measured at, and a restore has to translate once for the current layout. A rectangle captured on the secondary display at x = −1920 lands off-screen on a laptop-only day unless the monitor is checked. A set that an app refuses (elevated apps; per Microsoft's own docs, also PowerToys') cannot be detected from the call's return value alone.

Whether v0.1 stores window positions at all is open (round 1).

---

Superseded in part by ADR 0006 (v0.1 stores no window positions).
