/* ============================================================
   从 SVG 生成应用图标: build/icon.png (512) + build/icon.ico (多尺寸)
   做法: Chromium 原生渲染 SVG(4x 超采样) 再等比降到目标尺寸, 小图标也清晰
   用法: npx electron scripts/build-icon.js [xxx.svg]
   ============================================================ */
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SVG = process.argv.find((a) => a.endsWith('.svg')) || path.join(ROOT, 'public', 'logo.svg');
/* 小尺寸(<=48)用加粗简化版, 避免 16/24px 糊成一团 */
const SVG_SMALL = path.join(ROOT, 'public', 'logo-small.svg');
const SVG_TINY = path.join(ROOT, 'public', 'logo-tiny.svg');
const SMALL_MAX = 48;
const TINY_MAX = 20;

const ICO_SIZES = [256, 128, 64, 48, 32, 24, 16];
const EXTRA = [512, 96];
const ONLY = (process.argv.find((a) => a.startsWith('--sizes=')) || '').replace('--sizes=', '');
const ALL = (ONLY ? ONLY.split(',').map(Number) : [...new Set([...ICO_SIZES, ...EXTRA])]).sort((a, b) => b - a);

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');
// 关键: 每个尺寸用完即销毁窗口, 必须阻止"全部窗口关闭后自动退出"
app.on('window-all-closed', () => {});

function buildIco(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);

  const entries = [];
  const datas = [];
  let offset = 6 + pngs.length * 16;

  pngs.forEach((p) => {
    const e = Buffer.alloc(16);
    e[0] = p.size >= 256 ? 0 : p.size;
    e[1] = p.size >= 256 ? 0 : p.size;
    e[2] = 0;
    e[3] = 0;
    e.writeUInt16LE(1, 4); // planes
    e.writeUInt16LE(32, 6); // bit count
    e.writeUInt32LE(p.buf.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += p.buf.length;
    entries.push(e);
    datas.push(p.buf);
  });

  return Buffer.concat([header, ...entries, ...datas]);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 在指定像素画布上渲染 SVG —— 小尺寸先按 4x 渲染再降采样, 规避窗口最小尺寸限制 */
async function renderAt(svgContent, target) {
  const render = target < 128 ? target * 4 : target;

  const win = new BrowserWindow({
    width: render,
    height: render,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    useContentSize: true,
    webPreferences: { offscreen: false, backgroundThrottling: false },
  });
  win.setContentSize(render, render);

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;padding:0;background:transparent;width:${render}px;height:${render}px;overflow:hidden}
    svg{display:block;width:${render}px;height:${render}px}
  </style></head><body>${svgContent}</body></html>`;

  await win.loadURL('about:blank');
  await win.webContents.executeJavaScript(
    `document.open();document.write(${JSON.stringify(html)});document.close();true`
  );
  await sleep(320);

  let img = await win.webContents.capturePage({ x: 0, y: 0, width: render, height: render });
  win.destroy();
  if (!img || img.isEmpty()) throw new Error(`渲染 ${target}px 失败`);

  const got = img.getSize();
  if (got.width !== target || got.height !== target) {
    img = img.resize({ width: target, height: target, quality: 'best' });
  }
  return img;
}

app.whenReady().then(async () => {
  if (!fs.existsSync(SVG)) {
    console.error('找不到 SVG:', SVG);
    app.exit(1);
    return;
  }

  const svgContent = fs.readFileSync(SVG, 'utf8');
  const smallContent = fs.existsSync(SVG_SMALL) ? fs.readFileSync(SVG_SMALL, 'utf8') : null;
  const tinyContent = fs.existsSync(SVG_TINY) ? fs.readFileSync(SVG_TINY, 'utf8') : null;
  const pngs = [];
  const maps = {};

  for (const size of ALL) {
    let img;
    let src = svgContent;
    if (size <= TINY_MAX && tinyContent) src = tinyContent;
    else if (size <= SMALL_MAX && smallContent) src = smallContent;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        img = await renderAt(src, size);
        break;
      } catch (e) {
        console.log(`  [重试 ${attempt}] ${size}px: ${e.message.slice(0, 120)}`);
        await sleep(300 * attempt);
      }
    }
    if (!img) {
      console.error(`渲染 ${size}px 连续失败, 中止`);
      app.exit(1);
      return;
    }
    const buf = img.toPNG();
    maps[size] = buf;
    fs.writeFileSync(path.join(ROOT, 'build', `icon-${size}.png`), buf);
    if (ICO_SIZES.includes(size)) pngs.push({ size, buf });
    if (size === 512) fs.writeFileSync(path.join(ROOT, 'build', 'icon.png'), buf);
    console.log(`  ✓ ${size}px  ${buf.length} bytes`);
  }

  if (ONLY) {
    console.log('（仅预览指定尺寸, 未生成 ico）');
    app.quit();
    return;
  }

  // 透明度自检: 左上角(圆角外)应透明, 中心应不透明
  const probe = nativeImage.createFromBuffer(maps[256]);
  const bmp = probe.toBitmap(); // BGRA
  const w = probe.getSize().width;
  const alphaAt = (x, y) => bmp[(y * w + x) * 4 + 3];
  console.log(`透明度检查: 左上角 alpha=${alphaAt(2, 2)} (应≈0) | 中心 alpha=${alphaAt(128, 128)} (应=255)`);

  const ico = buildIco(pngs);
  fs.writeFileSync(path.join(ROOT, 'build', 'icon.ico'), ico);

  console.log('已生成:');
  console.log('  build/icon.png   ', fs.statSync(path.join(ROOT, 'build', 'icon.png')).size, 'bytes (512)');
  console.log('  build/icon.ico   ', ico.length, 'bytes, 含尺寸:', ICO_SIZES.join(', '));
  console.log('  来源 SVG:', path.basename(SVG));
  app.quit();
});
