const { app } = require('electron');
const fs = require('fs');
app.setName('Context');
app.whenReady().then(() => {
  const out = { name: app.getName(), exe: process.execPath, userData: app.getPath('userData'), appData: app.getPath('appData') };
  fs.writeFileSync('name.json', JSON.stringify(out, null, 1));
  console.log('NAME ' + JSON.stringify(out));
  app.exit(0);
});
