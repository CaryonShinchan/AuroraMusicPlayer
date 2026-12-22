/* ============================================================
   极光音乐 · Electron 主进程
   把内置的 Express 服务跑在本进程里, 再用窗口加载本地地址
   ============================================================ */
const { app, BrowserWindow, Menu, shell, dialog, ipcMain } = require('electron');
const path = require('path');
const net = require('net');
const fs = require('fs');
const os = require('os');

const APP_ID = 'com.aurora.musicplayer';
const APP_TITLE = '极光音乐';

/* 启动日志: 便于排查打包后的启动问题 */
const LOG_FILE = path.join(os.tmpdir(), 'aurora-boot.log');
function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.join(' ')}\n`;
  try {
    fs.appendFileSync(LOG_FILE, line);
  } catch (e) {}
  try {
    process.stdout.write(line);
  } catch (e) {}
}

app.setAppUserModelId(APP_ID);
app.setName(APP_TITLE);

let mainWindow = null;

/* ---------------- 端口工具 ---------------- */
function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

/* ---------------- 主窗口 ---------------- */
function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 640,
    title: APP_TITLE,
    backgroundColor: '#060a15',
    // 无边框 + 自定义标题栏 (由渲染进程绘制, 与深色主题融合)
    frame: false,
    thickFrame: true, // Windows: 保留边缘缩放 + Aero Snap + 系统阴影
    roundedCorners: true,
    autoHideMenuBar: true,
    show: false,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}/`);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // 外部链接用系统浏览器打开
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  // 阻止页面被导航到外部站点
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`http://127.0.0.1:${port}`)) {
      e.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // 最大化状态同步给渲染进程, 用于切换「最大化/还原」图标
  mainWindow.on('maximize', () => mainWindow.webContents.send('win:maximized-change', true));
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('win:maximized-change', false));
}

/* ---------------- 窗口控制 IPC (自定义标题栏) ---------------- */
ipcMain.on('win:minimize', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (w) w.minimize();
});
ipcMain.on('win:toggle-maximize', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w) return;
  if (w.isMaximized()) w.unmaximize();
  else w.maximize();
});
ipcMain.on('win:close', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (w) w.close();
});
ipcMain.handle('win:is-maximized', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  return !!(w && w.isMaximized());
});

/* ---------------- 启动流程 ---------------- */
async function bootstrap() {
  log('bootstrap start, packaged=', app.isPackaged, 'dir=', __dirname);
  process.env.AURORA_DESKTOP = '1';

  // 内置服务: 绑定成功才算启动, 端口冲突自动换一个空闲端口重试
  const server = require(path.join(__dirname, '..', 'server.js'));
  log('server module loaded');

  let port = 3000;
  let listening = null;
  for (let attempt = 0; attempt < 4 && !listening; attempt++) {
    process.env.PORT = String(port);
    try {
      listening = await server.startServer(port);
      log('server listening on', port);
    } catch (e) {
      log('listen failed on', port, '-', e && e.message);
      port = await getFreePort();
    }
  }

  if (!listening) {
    log('BOOT ERROR: 无法启动内置服务');
    dialog.showErrorBox('启动失败', '内置服务无法启动，请检查端口占用或防火墙设置。');
    app.quit();
    return;
  }

  Menu.setApplicationMenu(null);
  createWindow(port);
  log('window created on', port);
}

// 单实例: 再次启动时聚焦已有窗口
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(bootstrap);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) bootstrap();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
