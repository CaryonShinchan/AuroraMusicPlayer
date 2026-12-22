/* 截图: 新 Logo 在深/浅主题侧边栏的实际效果 + 整体界面 */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});

const OUT = path.join(__dirname, '..', 'build');

async function shoot(win, file, rect) {
  const img = await win.webContents.capturePage(rect);
  fs.writeFileSync(path.join(OUT, file), img.toPNG());
  console.log('  ✓', file, img.getSize());
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    show: true,
    frame: false,
    backgroundColor: '#0B0F18',
    webPreferences: { contextIsolation: false, nodeIntegration: false },
  });
  win.webContents.on('console-message', (e, l, m) => {
    if (l >= 2) console.log('[c]', m.slice(0, 160));
  });

  await win.loadURL('http://127.0.0.1:3000/');
  await new Promise((r) => setTimeout(r, 2600));

  // ---- 深色 ----
  await win.webContents.executeJavaScript(`
    state.theme = 'dark'; applyTheme();
    document.body.classList.remove('has-player');
    true;
  `);
  await new Promise((r) => setTimeout(r, 600));
  await shoot(win, 'shot-sidebar-dark.png', { x: 0, y: 0, width: 232, height: 96 });
  await shoot(win, 'shot-ui-dark.png', { x: 0, y: 0, width: 1440, height: 900 });

  // ---- 浅色 ----
  await win.webContents.executeJavaScript(`
    state.theme = 'light'; applyTheme();
    true;
  `);
  await new Promise((r) => setTimeout(r, 700));
  await shoot(win, 'shot-sidebar-light.png', { x: 0, y: 0, width: 232, height: 96 });
  await shoot(win, 'shot-ui-light.png', { x: 0, y: 0, width: 1440, height: 900 });

  // ---- 收起态(深色) ----
  await win.webContents.executeJavaScript(`
    state.theme = 'dark'; applyTheme();
    document.body.classList.add('sidebar-collapsed');
    true;
  `);
  await new Promise((r) => setTimeout(r, 600));
  await shoot(win, 'shot-sidebar-collapsed.png', { x: 0, y: 0, width: 74, height: 96 });

  app.quit();
});
