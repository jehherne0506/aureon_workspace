const { app } = require('electron');
const { execSync } = require('child_process');
const fs = require('fs');
app.setName('Context');
const run = () => execSync('reg query "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run"', { encoding: 'utf8' }).split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('HKEY'));
app.whenReady().then(() => {
  const out = { before: run() };
  app.setLoginItemSettings({ openAtLogin: true, path: process.execPath, args: [] });
  out.after_on = run();
  out.get = app.getLoginItemSettings();
  app.setLoginItemSettings({ openAtLogin: false, path: process.execPath, args: [] });
  out.after_off = run();
  fs.writeFileSync('login2.json', JSON.stringify(out, null, 1));
  console.log('LOGIN2 ' + JSON.stringify({ before: out.before.length, after_on_has: out.after_on.filter(x => /Context|Electron/i.test(x)), get: out.get, after_off_has: out.after_off.filter(x => /Context|Electron/i.test(x)) }));
  app.exit(0);
});
