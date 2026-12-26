# The PID you spawn is not the PID that owns the window

Measured on this machine with Electron 45.8.2 and user32 (`docs/measurements/measure.js` and the probe runs listed beside it):

- `spawn('notepad.exe')` returned PID 11104. No visible window belonged to 11104. Seven visible windows of class `Notepad`, all titled `Untitled - Notepad` or a file name, belonged to PID 8412.
- Chrome ran 45 processes while its four visible `Chrome_WidgetWin_1` windows sat on two PIDs (7480, 9208).
- A folder opened with `explorer.exe <path>` produced its `CabinetWClass` window after 1510 ms, under a PID that is neither the one spawned nor the already-running `explorer.exe`.

So "detect whether this application is already running", "report which window a Launch opened" and "restore window positions" cannot be answered by comparing the PID of the spawned process. Window enumeration itself is cheap (EnumWindows over 40 visible windows: 3.6 ms median), so the fix is to match windows by executable path or window class, not by PID — and that is per-application work.

Settled constraint, not a decision: PID matching is insufficient for duplicate handling and for attributing launched windows. What duplicate handling should do in v0.1 is open (round 1).

---

Superseded in part by ADR 0006 (v0.1 has no duplicate detection and no window restore).
