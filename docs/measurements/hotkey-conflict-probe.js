const { app, globalShortcut } = require('electron');
app.whenReady().then(() => {
  const cands = ['Control+Alt+P','Control+Alt+R','Control+Alt+W','Control+Alt+Space','Control+Shift+Space','Control+Alt+J','Control+Alt+B','Control+Alt+Q','Control+Alt+S','Control+Alt+K','Control+Alt+T','Control+Alt+E','Control+Alt+L'];
  const out = {};
  for (const c of cands) { const ok = globalShortcut.register(c, () => {}); out[c] = ok; if (ok) globalShortcut.unregister(c); }
  require('fs').writeFileSync('hotkeys.json', JSON.stringify(out, null, 1));
  console.log('HK ' + JSON.stringify(out));
  app.exit(0);
});
