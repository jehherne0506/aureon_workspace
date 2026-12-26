const { app, globalShortcut } = require('electron');
app.whenReady().then(() => {
  const out = {};
  for (const c of ['Control+Alt+K','Control+Alt+Shift+K','Control+Alt+Space']) {
    const ok = globalShortcut.register(c, () => {});
    out[c] = ok;
    if (ok) globalShortcut.unregister(c);
  }
  console.log('HK2 ' + JSON.stringify(out));
  app.exit(0);
});
