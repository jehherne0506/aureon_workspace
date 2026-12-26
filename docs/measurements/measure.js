// Context — platform measurements. Every number quoted in an ADR or a grilling
// round must come from one run of this file.
//
// Run from a folder that has node_modules (electron@45, get-windows, koffi):
//   ./node_modules/electron/dist/electron.exe "C:/Users/USER/Documents/Web Dev/context/docs/measurements/measure.js"
//
// Results go to last-report.json step by step, so a crash keeps what already ran.
const { app, BrowserWindow, screen, Tray, nativeImage, Menu, globalShortcut } = require('electron');
const { spawn, spawnSync, execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = path.join(__dirname, 'last-report.json');
const report = { at: new Date().toISOString() };
const save = () => fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
let u32 = null;
let EnumWindowsCb = null;

// Electron quits when the last window closes unless a handler says otherwise.
app.on('window-all-closed', () => {});

function user32() {
  if (u32) return u32;
  const koffi = require('koffi');
  const win = koffi.load('user32.dll');
  EnumWindowsCb = koffi.proto('bool __stdcall ContextEnumCb(intptr_t hWnd, intptr_t lParam)');
  u32 = {
    koffi,
    EnumWindows: win.func('bool __stdcall EnumWindows(ContextEnumCb* cb, intptr_t lParam)'),
    IsWindowVisible: win.func('bool __stdcall IsWindowVisible(intptr_t hWnd)'),
    GetWindowThreadProcessId: win.func('uint32_t __stdcall GetWindowThreadProcessId(intptr_t hWnd, _Out_ uint32_t* pid)'),
    GetWindowRect: win.func('bool __stdcall GetWindowRect(intptr_t hWnd, _Out_ int32_t* r)'),
    GetWindowTextW: win.func('int __stdcall GetWindowTextW(intptr_t hWnd, _Out_ uint16_t* buf, int n)'),
    GetClassNameW: win.func('int __stdcall GetClassNameW(intptr_t hWnd, _Out_ uint16_t* buf, int n)'),
    SetWindowPos: win.func('bool __stdcall SetWindowPos(intptr_t hWnd, intptr_t hAfter, int x, int y, int cx, int cy, uint flags)'),
  };
  return u32;
}

function listWindows() {
  const u = user32();
  const out = [];
  u.EnumWindows((hwnd) => {
    if (!u.IsWindowVisible(hwnd)) return true;
    const pid = [0];
    u.GetWindowThreadProcessId(hwnd, pid);
    const r = [0, 0, 0, 0];
    u.GetWindowRect(hwnd, r);
    const cb = new Uint16Array(120);
    u.GetClassNameW(hwnd, cb, 120);
    const tb = new Uint16Array(200);
    u.GetWindowTextW(hwnd, tb, 200);
    out.push({
      hwnd: Number(hwnd),
      pid: pid[0],
      cls: String.fromCharCode(...cb).replace(/\0.*$/, ''),
      title: String.fromCharCode(...tb).replace(/\0.*$/, ''),
      rect: `x=${r[0]} y=${r[1]} w=${r[2] - r[0]} h=${r[3] - r[1]}`,
    });
    return true;
  }, 0);
  return out;
}

function ramMbFor(imageName) {
  const out = execSync(`tasklist /FI "IMAGENAME eq ${imageName}" /FO CSV /NH`, { encoding: 'utf8' });
  let kb = 0, procs = 0;
  for (const line of out.trim().split(/\r?\n/)) {
    const p = line.split('","').map((s) => s.replace(/"/g, ''));
    if (p.length > 4) { kb += Number(p[4].replace(/[^0-9]/g, '')); procs++; }
  }
  return { mb: Math.round(kb / 1024), procs };
}

async function step(name, fn) {
  try {
    report[name] = await fn();
  } catch (e) {
    report[name] = { error: String((e && e.message) || e) };
  }
  save();
}

app.whenReady().then(async () => {
  await step('versions', async () => {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(':memory:');
    const v = db.prepare('select sqlite_version() as v').get().v;
    db.close();
    return {
      electron: process.versions.electron,
      node: process.versions.node,
      chrome: process.versions.chrome,
      node_sqlite: true,
      sqlite_version: v,
    };
  });

  await step('machine', async () => {
    const st = fs.statfsSync('C:/');
    return {
      os: os.release(),
      ram_gb: Math.round((os.totalmem() / 1073741824) * 10) / 10,
      free_gb: Math.round((os.freemem() / 1073741824) * 10) / 10,
      cpus: os.cpus().length,
      disk_free_gb: Math.round((st.bsize * st.bavail) / 1073741824),
      disk_size_gb: Math.round((st.bsize * st.blocks) / 1073741824),
    };
  });

  await step('displays', async () =>
    screen.getAllDisplays().map((d) => ({
      primary: d.id === screen.getPrimaryDisplay().id,
      bounds: d.bounds,
      scale: d.scaleFactor,
    }))
  );

  await step('idle_tray_only', async () => {
    await sleep(6000);
    return ramMbFor('electron.exe');
  });

  await step('window_open', async () => {
    const w = new BrowserWindow({ width: 1200, height: 800, x: 100, y: 80, title: 'ContextMeasure' });
    await w.loadURL('data:text/html,<h1>Context measure</h1>');
    await sleep(6000);
    const ram = ramMbFor('electron.exe');
    w.destroy();
    return ram;
  });

  await step('startup_time', async () => {
    const probe = path.join(os.tmpdir(), 'context-startup-probe.js');
    fs.writeFileSync(probe, "const {app}=require('electron');app.whenReady().then(()=>{app.exit(0)});");
    const runs = [];
    for (let i = 0; i < 3; i++) {
      const t = Date.now();
      spawnSync(process.execPath, [probe], { timeout: 30000 });
      runs.push(Date.now() - t);
    }
    try { fs.unlinkSync(probe); } catch {}
    return { spawn_to_ready_ms_runs: runs, median_ms: runs.sort((a, b) => a - b)[1] };
  });

  await step('setwindowpos_dpi', async () => {
    const w = new BrowserWindow({ width: 600, height: 400, x: 200, y: 200, title: 'ContextDpiProbe' });
    await w.loadURL('data:text/html,<h1>dpi</h1>');
    await sleep(1500);
    const wins = listWindows();
    const mine = wins.find((x) => x.title === 'ContextDpiProbe');
    if (!mine) return { found: false };
    const before = mine.rect;
    user32().SetWindowPos(BigInt(mine.hwnd), 0n, 100, 120, 1100, 700, 0x0004);
    await sleep(900);
    const after = listWindows().find((x) => x.hwnd === mine.hwnd);
    w.destroy();
    return {
      screen_scale: screen.getPrimaryDisplay().scaleFactor,
      requested_dip: 'x=100 y=120 w=1100 h=700',
      before,
      after: after ? after.rect : null,
    };
  });

  await step('window_enumeration', async () => {
    const times = [];
    let all = [];
    for (let i = 0; i < 20; i++) {
      const t = process.hrtime.bigint();
      all = listWindows();
      times.push(Number(process.hrtime.bigint() - t) / 1e6);
    }
    times.sort((a, b) => a - b);
    return {
      enumwindows_median_ms: Math.round(times[10] * 10) / 10,
      visible_windows: all.length,
      titled_windows: all.filter((w) => w.title).length,
      chrome_like_windows: all.filter((w) => w.cls === 'Chrome_WidgetWin_1').length,
    };
  });

  await step('get_windows_pkg', async () => {
    const mod = await import('file:///' + path.resolve(__dirname, 'node_modules/get-windows/index.js').replace(/\\/g, '/'));
    const t0 = Date.now();
    const first = (await mod.openWindows()).length;
    const t1 = Date.now();
    const second = (await mod.openWindows()).length;
    return { first_call_ms: t1 - t0, second_call_ms: Date.now() - t1, wins: first, wins2: second };
  });

  await step('process_scan', async () => {
    const t0 = Date.now();
    const out = execSync('powershell -NoProfile -Command "(Get-Process -ErrorAction SilentlyContinue | Measure-Object).Count"', { encoding: 'utf8' }).trim();
    return { ms: Date.now() - t0, processes: Number(out) };
  });

  await step('npm_spawn_modes', async () => {
    const res = {};
    const trySpawn = (k, exe, args, opts) => {
      const r = spawnSync(exe, args, { encoding: 'utf8', timeout: 20000, ...opts });
      res[k] = { err: r.error ? r.error.code || r.error.message : null, status: r.status, stdout: (r.stdout || '').trim().slice(0, 20) };
    };
    trySpawn('npm_bare_shell_false', 'npm', ['--version'], {});
    trySpawn('npm_cmd_shell_false', 'npm.cmd', ['--version'], {});
    trySpawn('npm_cmd_shell_true', 'npm.cmd', ['--version'], { shell: true });
    trySpawn('cmd_d_s_c_npm', 'cmd.exe', ['/d', '/s', '/c', 'npm --version'], {});
    return res;
  });

  await step('child_tree_kill', async () => {
    const child = spawn('cmd.exe', ['/d', '/s', '/c', 'ping -n 60 127.0.0.1 > nul'], { windowsHide: true, stdio: 'ignore' });
    await sleep(1500);
    const kids = execSync(`powershell -NoProfile -Command "(Get-CimInstance Win32_Process -Filter 'ParentProcessId=${child.pid}').ProcessId"`, { encoding: 'utf8' }).trim().split(/\s+/).filter(Boolean);
    execSync(`taskkill /PID ${child.pid} /T /F`, { stdio: 'ignore' });
    await sleep(800);
    const alive = (pid) => !/No tasks/.test(execSync(`tasklist /FI "PID eq ${pid}" /FO CSV /NH`, { encoding: 'utf8' }));
    return { child_pid: child.pid, child_children: kids, child_alive_after: alive(child.pid), children_alive_after: kids.map(alive) };
  });

  await step('shells', async () => {
    const wt = spawnSync('wt.exe', ['--version'], { encoding: 'utf8', timeout: 10000 });
    return {
      powershell: spawnSync('powershell.exe', ['-NoProfile', '-Command', '$PSVersionTable.PSVersion.ToString()'], { encoding: 'utf8' }).stdout.trim(),
      pwsh: spawnSync('pwsh', ['-v'], { encoding: 'utf8' }).error ? 'missing' : 'present',
      windows_terminal: { via_spawn_status: wt.status, fs_existsSync: fs.existsSync(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps', 'wt.exe')) },
    };
  });

  await step('global_shortcut', async () => {
    const spaced = globalShortcut.register('Control+Alt+Space', () => {});
    const taken = globalShortcut.isRegistered('Control+Alt+Space');
    const altSpace = globalShortcut.register('Alt+Space', () => {});
    globalShortcut.unregisterAll();
    return { ctrl_alt_space_registered: spaced, ctrl_alt_space_conflict: taken && !spaced, alt_space_registered: altSpace };
  });

  await step('tray', async () => {
    const img = nativeImage.createFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAFklEQVR4nGP8z8DAwMTAwMDAxEAAGAAJ5QH/AAAAAElFTkSuQmCC');
    const tray = new Tray(img);
    tray.setToolTip('Context');
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open Context' }, { label: 'Exit' }]));
    return { ok: true };
  });

  app.exit(0);
});
