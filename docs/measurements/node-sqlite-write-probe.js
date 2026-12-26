const { app } = require('electron');
const fs = require('fs'); const os = require('os'); const path = require('path');
app.setName('Context');
app.whenReady().then(() => {
  const out = {};
  out.userDataAfterSetName = app.getPath('userData');
  const { DatabaseSync } = require('node:sqlite');
  const p = path.join(os.tmpdir(), 'ctx-m4.db');
  for (const f of [p, p+'-wal', p+'-shm']) { try { fs.unlinkSync(f); } catch {} }
  const db = new DatabaseSync(p);
  db.exec('PRAGMA journal_mode=WAL');
  db.exec('CREATE TABLE notes(workspace_id TEXT PRIMARY KEY, body TEXT, updated_at TEXT)');
  const up = db.prepare('INSERT INTO notes(workspace_id, body, updated_at) VALUES (?,?,?) ON CONFLICT(workspace_id) DO UPDATE SET body=excluded.body, updated_at=excluded.updated_at');
  let t = Date.now();
  for (let i = 0; i < 100; i++) up.run('w1', 'note body '.repeat(50) + i, new Date().toISOString());
  out.autosave_100_single_writes_ms = Date.now() - t;
  t = Date.now();
  db.exec('BEGIN');
  for (let i = 0; i < 100; i++) up.run('w1', 'note body '.repeat(50) + i, new Date().toISOString());
  db.exec('COMMIT');
  out.autosave_100_in_one_txn_ms = Date.now() - t;
  t = Date.now();
  for (let i = 0; i < 100; i++) up.run('w1', 'note body '.repeat(50) + i, new Date().toISOString());
  out.single_write_avg_ms = (Date.now() - t) / 100;
  db.close();
  fs.writeFileSync('m4.json', JSON.stringify(out, null, 1));
  console.log('M4 ' + JSON.stringify(out));
  app.exit(0);
});
