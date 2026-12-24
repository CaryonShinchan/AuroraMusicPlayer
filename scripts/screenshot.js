// 离屏截图脚本：headless + offscreen 渲染，绕过 GPU 初始化
// 环境变量：
//   SHOT_URL      目标地址, 默认 http://localhost:3000
//   SHOT_OUT      输出 png 路径
//   SHOT_W        窗口宽, 默认 1360
//   SHOT_H        窗口高, 默认 860
//   SHOT_WAIT     加载后等待 ms, 默认 5000
//   SHOT_WAIT2    注入 JS 后再等待 ms, 默认 3000
//   SHOT_JS_FILE  可选, 一个 .js 文件路径, 其内容在截图前通过 executeJavaScript 执行
//   SHOT_SCROLL   额外向下滚动距离(px)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

app.disableHardwareAcceleration();

const target = process.env.SHOT_URL || 'http://localhost:3000';
const out = process.env.SHOT_OUT || path.join(__dirname, '..', 'screenshot.png');
const width = Number(process.env.SHOT_W) || 1360;
const height = Number(process.env.SHOT_H) || 860;
const wait = Number(process.env.SHOT_WAIT) || 5000;
const wait2 = Number(process.env.SHOT_WAIT2) || 3000;
const scroll = Number(process.env.SHOT_SCROLL) || 0;
const jsFile = process.env.SHOT_JS_FILE || '';

app.whenReady().then(async () => {
  try {
    const win = new BrowserWindow({
      width,
      height,
      show: false,
      frame: false,
      backgroundColor: '#121212',
      webPreferences: {
        offscreen: true,
        backgroundThrottling: false,
        nodeIntegration: false,
        contextIsolation: true,
      },
    });
    await win.loadURL(target);
    await new Promise((r) => setTimeout(r, wait));

    if (jsFile) {
      const code = fs.readFileSync(jsFile, 'utf8');
      await win.webContents.executeJavaScript(code);
      await new Promise((r) => setTimeout(r, wait2));
    }

    if (scroll > 0) {
      await win.webContents.executeJavaScript(
        `window.scrollTo(0, ${scroll}); new Promise(r => setTimeout(r, 600));`
      );
    }

    const img = await win.webContents.capturePage();
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, img.toPNG());
    console.log('OK ' + out + ' ' + img.getSize().width + 'x' + img.getSize().height);
    app.exit(0);
  } catch (e) {
    console.error('FAIL', e && e.message);
    app.exit(1);
  }
});
