/* 生成 Logo 效果总览图 build/logo-final.png */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  const W = 1180;
  const H = 640;
  const win = new BrowserWindow({
    width: W,
    height: H,
    show: true,
    frame: false,
    useContentSize: true,
    backgroundColor: '#0B0F18',
  });
  win.setContentSize(W, H);
  await win.loadFile(path.join(__dirname, '..', 'build', 'logo-final.html'));
  await new Promise((r) => setTimeout(r, 900));

  const img = await win.webContents.capturePage({ x: 0, y: 0, width: W, height: H });
  const out = path.join(__dirname, '..', 'build', 'logo-final.png');
  fs.writeFileSync(out, img.toPNG());
  console.log('✓', out, img.getSize());
  app.quit();
});
