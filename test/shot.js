/* 截图: 渲染搜索结果页 */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

app.disableHardwareAcceleration();

const INJECT = `
(() => {
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  const input = document.getElementById('search-input');
  input.value = '太阳之子';
  document.getElementById('search-clear').hidden = false;
  document.getElementById('search-box').classList.add('has-value');

  state.lastSearch = [
    { id: '1', name: '太阳之子', artist: '周杰伦', album: '太阳之子', source: 'tencent', fallback: true, duration: 297, quality: 'FLAC' },
    { id: '2', name: '晴天', artist: '周杰伦', album: '叶惠美', source: 'netease', duration: 269, quality: '320K' },
    { id: '3', name: '一路向北', artist: '周杰伦', album: '十一月的萧邦', source: 'kuwo', duration: 284, quality: '192K' },
    { id: '4', name: '稻香', artist: '周杰伦', album: '魔杰座', source: 'netease', duration: 223 },
    { id: '5', name: '夜曲', artist: '周杰伦', album: '十一月的萧邦', source: 'kugou', duration: 226 }
  ];
  switchView('search');
  set('result-title', '“太阳之子” 的搜索结果');
  set('result-count', '5 首');
  renderSongList(document.getElementById('result-list'), state.lastSearch, { detailOnClick: true });

  document.body.classList.add('has-player');
  set('pb-title', '太阳之子');
  set('pb-artist', '周杰伦');
  set('pb-dur', '04:57');
  set('pb-cur', '01:12');
  const fill = document.getElementById('progress-fill');
  const thumb = document.getElementById('progress-thumb');
  if (fill) fill.style.width = '26%';
  if (thumb) thumb.style.left = '26%';
  return document.querySelector('.view.active').id;
})();
`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1440, height: 900, show: true, backgroundColor: '#121212' });
  win.webContents.on('console-message', (e, l, m) => console.log(`[c${l}]`, m));
  await win.loadURL('http://localhost:3000/');
  await new Promise((r) => setTimeout(r, 2500));

  try {
    const view = await win.webContents.executeJavaScript(INJECT, true);
    console.log('active view =', view);
  } catch (e) {
    console.log('EXEC ERR', e.message);
  }

  await new Promise((r) => setTimeout(r, 900));
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(__dirname, '..', 'build', 'preview-search.png'), img.toPNG());
  console.log('saved');
  app.quit();
});
