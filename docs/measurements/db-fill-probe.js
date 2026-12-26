const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
app.whenReady().then(() => {
  const out = {};
  out.defaultUserData = app.getPath('userData');
  out.defaultAppData = app.getPath('appData');
  out.localAppDataHasContext = fs.existsSync(path.join(process.env.LOCALAPPDATA, 'Context'));
  // node:sqlite in WAL, insert a workspace + 12 items + a session snapshot; measure size and time
  const { DatabaseSync } = require('node:sqlite');
  const dbPath = path.join(os.tmpdir(), 'ctx-m2.db');
  for (const f of [dbPath, dbPath + '-wal', dbPath + '-shm']) { try { fs.unlinkSync(f); } catch {} }
  const t0 = Date.now();
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode=WAL');
  db.exec('PRAGMA foreign_keys=ON');
  db.exec(`CREATE TABLE workspaces(id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL);
           CREATE TABLE workspace_items(id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, item_type TEXT NOT NULL, name TEXT NOT NULL, configuration_json TEXT NOT NULL, sort_order INTEGER NOT NULL, enabled INTEGER NOT NULL DEFAULT 1);
           CREATE TABLE sessions(id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, name TEXT NOT NULL, note_md TEXT, snapshot_json TEXT NOT NULL, created_at TEXT NOT NULL, pinned INTEGER NOT NULL DEFAULT 0);`);
  const wsId = 'w1';
  db.prepare('INSERT INTO workspaces VALUES (?,?,?)').run(wsId, 'Cybersecurity', new Date().toISOString());
  const items = [];
  for (let i = 0; i < 12; i++) {
    items.push({ id: 'i' + i, workspace_id: wsId, item_type: ['application','folder','website','command'][i % 4], name: 'Item ' + i, configuration_json: JSON.stringify({ path: 'C:/Users/USER/Documents/x', args: ['--flag'], cwd: 'C:/Users/USER/Documents/x', url: 'https://example.com/a/b', shell: 'cmd', script: 'npm run dev', autoRun: i === 0 }), sort_order: i, enabled: 1 });
  }
  const ins = db.prepare('INSERT INTO workspace_items VALUES (?,?,?,?,?,?,?)');
  db.exec('BEGIN');
  for (const it of items) ins.run(it.id, it.workspace_id, it.item_type, it.name, it.configuration_json, it.sort_order, it.enabled);
  db.exec('COMMIT');
  const snap = JSON.stringify({ items, note: 'Working on the ledger box. Next: fix the SQLi payload.' });
  db.prepare('INSERT INTO sessions VALUES (?,?,?,?,?,?,?)').run('s1', wsId, 'Cybersecurity — PortSwigger', 'Next: fix the SQLi payload', snap, new Date().toISOString(), 0);
  const t1 = Date.now();
  out.ms_to_create_and_fill = t1 - t0;
  out.db_bytes = fs.statSync(dbPath).size;
  out.wal_bytes = (() => { try { return fs.statSync(dbPath + '-wal').size; } catch { return 0; } })();
  out.session_snapshot_bytes = snap.length;
  out.row_from_session = db.prepare('SELECT id, name, length(snapshot_json) AS snap_len, pinned FROM sessions').get();
  db.close();
  fs.writeFileSync('m2.json', JSON.stringify(out, null, 1));
  console.log('M2 ' + JSON.stringify(out));
  app.exit(0);
});
