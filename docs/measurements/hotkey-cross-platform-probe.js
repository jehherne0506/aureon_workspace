const { app, globalShortcut } = require('electron');
app.whenReady().then(() => {
  const out = {};
  for (const c of ['CommandOrControl+Alt+K','Control+Alt+K']) {
    out[c] = globalShortcut.register(c, () => {});
    if (out[c]) globalShortcut.unregister(c);
  }
  console.log('HK3 ' + JSON.stringify(out));
  app.exit(0);
});
