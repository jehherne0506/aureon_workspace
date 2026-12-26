const { app } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
app.whenReady().then(async () => {
  const a = spawn('cmd.exe', ['/d', '/s', '/c', 'ping -n 40 127.0.0.1 > nul'], { detached: true, windowsHide: true, stdio: 'ignore' });
  a.unref();
  const b = spawn('cmd.exe', ['/d', '/s', '/c', 'ping -n 40 127.0.0.2 > nul'], { windowsHide: true, stdio: 'ignore' });
  fs.writeFileSync('exit-ids2.json', JSON.stringify({ a: a.pid, b: b.pid, at: Date.now() }));
  await new Promise(r => setTimeout(r, 1500));
  app.exit(0);
});
