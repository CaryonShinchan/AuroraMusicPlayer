/* 截图: 音源回退提示(选 Tidal 搜索) 与网易云正常态 */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-software-rasterizer');
app.on('window-all-closed', () => {});

const OUT = path.join(__dirname, '..', 'build');

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1440, height: 900, show: true, frame: false, backgroundColor: '#0B0F18',
    webPreferences: { contextIsolation: false, nodeIntegration: false },
  });
  win.webContents.on('console-message', (e, l, m) => { if (l >= 2) console.log('[c]', String(m).slice(0, 200)); });
  for (let i = 1; i <= 3; i++) {
    try { await win.loadURL('http://127.0.0.1:3000/'); break; }
    catch (e) { console.log('load 重试', i, e.message.slice(0, 60)); await new Promise((r) => setTimeout(r, 800 * i)); }
  }
  await new Promise((r) => setTimeout(r, 2600));

  // 切到 Tidal 源搜索
  await win.webContents.executeJavaScript(`
    (async () => {
      state.theme = 'dark'; applyTheme();
      state.source = 'tidal';
      els.sourceSelect.value = 'tidal';
      await doSearch('晴天');
      return document.querySelectorAll('#result-list .song-item').length;
    })()
  `, true).then((n) => console.log('tidal 结果条数:', n));

  await new Promise((r) => setTimeout(r, 1200));
  const a = await win.webContents.capturePage({ x: 232, y: 0, width: 1210, height: 620 });
  fs.writeFileSync(path.join(OUT, 'shot-source-degraded.png'), a.toPNG());
  console.log('  ✓ shot-source-degraded.png', a.getSize());

  // 网易云正常态
  await win.webContents.executeJavaScript(`
    (async () => {
      state.source = 'netease';
      els.sourceSelect.value = 'netease';
      await doSearch('晴天');
      return true;
    })()
  `, true);
  await new Promise((r) => setTimeout(r, 1200));
  const b = await win.webContents.capturePage({ x: 232, y: 0, width: 1210, height: 620 });
  fs.writeFileSync(path.join(OUT, 'shot-source-normal.png'), b.toPNG());
  console.log('  ✓ shot-source-normal.png', b.getSize());

  app.quit();
});
