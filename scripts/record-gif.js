// 离屏 GIF 录制：headless + offscreen 连续 capturePage 截帧，gif-encoder-2 编码
// 环境变量：
//   GIF_URL      目标地址, 默认 http://localhost:3000
//   GIF_OUT      输出 gif 路径
//   GIF_W/GIF_H  窗口宽高, 默认 1360x860
//   GIF_SCALE    输出缩放宽度(px), 默认 640
//   GIF_DELAY    帧间隔 ms, 默认 150
//   GIF_FRAMES   总帧数, 默认 60
//   GIF_JS_FILE  注入脚本(.js), 在截帧期间于渲染进程执行(搜索→播放流程)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const GIFEncoder = require('gif-encoder-2');

app.disableHardwareAcceleration();

const target = process.env.GIF_URL || 'http://localhost:3000';
const out = process.env.GIF_OUT || path.join(__dirname, '..', 'docs', 'screenshots', 'demo.gif');
const width = Number(process.env.GIF_W) || 1360;
const height = Number(process.env.GIF_H) || 860;
const scaleW = Number(process.env.GIF_SCALE) || 640;
const frameDelay = Number(process.env.GIF_DELAY) || 150;
const frames = Number(process.env.GIF_FRAMES) || 60;
const jsFile = process.env.GIF_JS_FILE || '';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
    await sleep(2500);

    // 启动注入流程（不阻塞，后台执行 切源→搜索→双击播放）
    let injectionDone = Promise.resolve();
    if (jsFile) {
      const code = fs.readFileSync(jsFile, 'utf8');
      injectionDone = win.webContents
        .executeJavaScript(code)
        .catch((e) => console.error('JS inject error:', e && e.message));
    }

    // 连续截帧
    const rgbaFrames = [];
    for (let i = 0; i < frames; i++) {
      const img = await win.webContents.capturePage();
      const scaled = img.resize({ width: scaleW });
      const s = scaled.getSize();
      const bgra = scaled.toBitmap(); // BGRA (premultiplied)
      rgbaFrames.push(bgraToRgba(bgra, s.width, s.height));
      await sleep(frameDelay);
    }
    await injectionDone;

    const W = rgbaFrames[0].w;
    const H = rgbaFrames[0].h;
    const encoder = new GIFEncoder(W, H, 'neuquant', true);
    encoder.setDelay(frameDelay);
    encoder.setRepeat(0); // 循环播放
    encoder.setQuality(10);
    encoder.start();
    for (const f of rgbaFrames) encoder.addFrame(f.data);
    encoder.finish();

    const gifData = encoder.out.getData();
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, Buffer.from(gifData));
    console.log(
      'OK ' + out + ' ' + W + 'x' + H + ' frames=' + rgbaFrames.length +
      ' bytes=' + gifData.length + ' (' + (gifData.length / 1048576).toFixed(2) + 'MB)'
    );
    app.exit(0);
  } catch (e) {
    console.error('FAIL', e && e.message);
    app.exit(1);
  }
});

function bgraToRgba(bgra, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    data[o] = bgra[o + 2]; // R <- B
    data[o + 1] = bgra[o + 1]; // G
    data[o + 2] = bgra[o]; // B <- R
    data[o + 3] = 255; // A（窗口不透明）
  }
  return { data, w, h };
}
