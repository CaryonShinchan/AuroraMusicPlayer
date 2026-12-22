/* ============================================================
   极光音乐播放器 · 前端逻辑
   ============================================================ */

/* ---------------- 工具函数 ---------------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) return '00:00';
  sec = Math.floor(sec);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function toast(msg, type = 'info') {
  const box = $('#toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.3s';
    setTimeout(() => el.remove(), 320);
  }, 2600);
}

async function fetchJSON(url) {
  const res = await fetch(url);
  const json = await res.json();
  if (json.code !== undefined && json.code !== 0) throw new Error(json.error || '请求失败');
  return json;
}

/* ---------------- 状态 ---------------- */
const state = {
  source: 'netease',
  queue: [],
  currentIndex: -1,
  playing: false,
  mode: 'list', // list | one | shuffle
  volume: 0.8,
  theme: 'dark', // dark | light
  skin: 'aurora', // aurora(默认极光) | alger(中性灰+绿色)
  playBr: 320,
  lyrics: null, // [{time, text}]
  currentLyric: -1,
  downloads: [],
  recent: [],
  favs: [], // 收藏的歌曲对象
  playlists: [], // { id, name, songs: [] }
  dl: { br: 999, fmt: 'auto', lyric: '1', namefmt: 'artist-name', dir: '' }, // 下载设置
  hotTags: ['晴天', '海阔天空', '起风了', '富士山下', '孤勇者', '稻香', '夜曲', '告白气球', '光年之外', '后来'],
  currentTab: 'running',
  searchHistory: [],
  lastSearch: [],
  sidebarCollapsed: false,
  lastPlaylistCover: '',
};

function loadPersist() {
  try {
    const raw = localStorage.getItem('aurora_state');
    if (raw) {
      const saved = JSON.parse(raw);
      Object.assign(state, saved);
      if (!Array.isArray(state.favs)) state.favs = [];
      if (!Array.isArray(state.playlists)) state.playlists = [];
      if (!Array.isArray(state.searchHistory)) state.searchHistory = [];
      if (!state.dl || typeof state.dl !== 'object') state.dl = { br: 999, fmt: 'auto', lyric: '1', namefmt: 'artist-name', dir: '' };
      if (state.theme !== 'light') state.theme = 'dark';
      if (state.skin === 'alger') state.skin = 'bamboo'; // 旧版本命名兼容
      if (!['aurora', 'bamboo', 'sunset'].includes(state.skin)) state.skin = 'aurora';
    }
  } catch (e) {}
}
function savePersist() {
  try {
    // 本地歌曲持久化时去掉 blob 封面 URL (刷新后失效, 加载时按文件重新解析)
    const stripLocal = (s) => (s && s.source === 'local' ? { ...s, pic: '' } : s);
    const keep = {
      source: state.source,
      mode: state.mode,
      volume: state.volume,
      theme: state.theme,
      skin: state.skin,
      playBr: state.playBr,
      recent: state.recent.slice(0, 30),
      favs: state.favs.slice(0, 200).map(stripLocal),
      playlists: state.playlists.map((p) => ({ id: p.id, name: p.name, songs: p.songs.map(stripLocal) })),
      searchHistory: state.searchHistory.slice(0, 12),
      sidebarCollapsed: state.sidebarCollapsed,
      lastPlaylistCover: state.lastPlaylistCover || '',
      dl: state.dl,
      downloads: state.downloads.filter((d) => d.status !== 'running' && d.status !== 'queued').slice(0, 50),
    };
    localStorage.setItem('aurora_state', JSON.stringify(keep));
  } catch (e) {}
}

/* ---------------- DOM 引用 ---------------- */
const audio = new Audio();
audio.preload = 'metadata';

const els = {
  searchInput: $('#search-input'),
  searchBox: $('#search-box'),
  searchGo: $('#search-go'),
  searchClear: $('#search-clear'),
  searchHistory: $('#search-history'),
  sourceSelect: $('#source-select'),
  themeToggle: $('#theme-toggle'),
  btnCollapse: $('#btn-collapse'),
  btnSettings: $('#btn-settings'),
  content: $('#content'),
  // album
  alCover: $('#al-cover'), alName: $('#al-name'), alArtist: $('#al-artist'), alDate: $('#al-date'),
  alPlayall: $('#al-playall'), alFav: $('#al-fav'), alMore: $('#al-more'),
  alTabs: $('#album-tabs'), alCount: $('#al-count'), alSongs: $('#al-songs'), alEmpty: $('#al-empty'),
  alSongsPane: $('#al-songs-pane'), alInfoPane: $('#al-info-pane'),
  alMeta: $('#al-meta'), alDesc: $('#al-desc'),
  // player
  pbCover: $('#pb-cover'),
  pbCoverImg: $('#pb-cover-img'),
  pbTitle: $('#pb-title'),
  pbArtist: $('#pb-artist'),
  btnLike: $('#btn-like'),
  btnMode: $('#btn-mode'),
  btnPrev: $('#btn-prev'),
  btnPlay: $('#btn-play'),
  btnNext: $('#btn-next'),
  btnDownload: $('#btn-download'),
  iPlay: $('#btn-play .i-play'),
  progressTrack: $('#progress-track'),
  progressFill: $('#progress-fill'),
  progressBuffered: $('#progress-buffered'),
  progressThumb: $('#progress-thumb'),
  pbCur: $('#pb-cur'),
  pbDur: $('#pb-dur'),
  pbQuality: $('#pb-quality'),
  pbQualityText: $('#pb-quality-text'),
  qualityMenu: $('#quality-menu'),
  btnLyrics: $('#btn-lyrics'),
  btnQueue: $('#btn-queue'),
  volBtn: $('#vol-btn'),
  volPct: $('#vol-pct'),
  volPopup: $('#vol-popup'),
  volVertical: $('#vol-vertical'),
  volVfill: $('#vol-vfill'),
  volVthumb: $('#vol-vthumb'),
  // right panel
  rightPanel: $('#right-panel'),
  panelClose: $('#panel-close'),
  paneLyrics: $('#pane-lyrics'),
  paneQueue: $('#pane-queue'),
  lyricsLines: $('#lyrics-lines'),
  lyricsCover: $('#lyrics-cover'),
  lyricsTitle: $('#lyrics-title'),
  lyricsArtist: $('#lyrics-artist'),
  queueList: $('#queue-list'),
  queueCount: $('#queue-count'),
  queueEmpty: $('#queue-empty'),
  // download modal
  downloadModal: $('#download-modal'), dlHint: $('#dl-hint'),
  downloadModalClose: $('#download-modal-close'),
  dlCover: $('#dl-cover'),
  dlName: $('#dl-name'),
  dlArtist: $('#dl-artist'),
  qualityList: $('#quality-list'),
  downloadConfirm: $('#download-confirm'),
  // lyrics overlay
  lyricsOverlay: $('#lyrics-overlay'),
  loClose: $('#lo-close'),
  loBg: $('#lo-bg'),
  loCoverImg: $('#lo-cover-img'),
  loTitle: $('#lo-title'),
  loArtist: $('#lo-artist'),
  loLines: $('#lo-lines'),
  // views
  resultList: $('#result-list'),
  resultTitle: $('#result-title'),
  resultCount: $('#result-count'),
  resultEmpty: $('#result-empty'),
  sourceNotice: $('#source-notice'),
  recentList: $('#recent-list'),
  recentSection: $('#recent-section'),
  downloadList: $('#download-list'),
  downloadEmpty: $('#download-empty'),
  hotTags: $('#hot-tags'),
  clearRecent: $('#clear-recent'),
  navDownloadBadge: $('#nav-download-badge'),
  bgBlur: $('#bg-blur'),
  // favorites / playlists
  favList: $('#fav-list'), favEmpty: $('#fav-empty'), favCount: $('#fav-count'), navFavBadge: $('#nav-fav-badge'),
  playlistGrid: $('#playlist-grid'), playlistEmpty: $('#playlist-empty'),
  playlistDetail: $('#playlist-detail'), pdTitle: $('#pd-title'), pdList: $('#pd-list'), pdEmpty: $('#pd-empty'),
  pdSearch: $('#pd-search'),
  navPlaylists: $('#nav-playlists'), navGroupPlaylists: $('#nav-group-playlists'), navSubPlaylists: $('#nav-sub-playlists'),
  navPlaylistCover: $('#nav-playlist-cover'),
  btnBack: $('#btn-back'),
  btnNewPlaylist: $('#btn-new-playlist'), btnImportPlaylist: $('#btn-import-playlist'), btnAddLocal: $('#btn-add-local'),
  pdBack: $('#pd-back'), pdPlayall: $('#pd-playall'), pdDelete: $('#pd-delete'), pdAddLocal: $('#pd-add-local'),
  // queue toolbar
  queueSelectAll: $('#queue-select-all'), queueDelSelected: $('#queue-del-selected'), queueClearAll: $('#queue-clear-all'),
  // settings download
  setDlBr: $('#setting-dl-br'), setDlLyric: $('#setting-dl-lyric'),
  // QQ音乐账号
  qqState: $('#qq-state'), qqStateDesc: $('#qq-state-desc'),
  btnQQEdit: $('#btn-qq-edit'), btnQQClear: $('#btn-qq-clear'),
  qqPanel: $('#qq-cookie-panel'), qqInput: $('#qq-cookie-input'),
  btnQQSave: $('#btn-qq-save'), btnQQCancel: $('#btn-qq-cancel'),
  setDlName: $('#setting-dl-name'), btnPickDir: $('#btn-pick-dir'), dlDirHint: $('#dl-dir-hint'),
  // mode menu
  modeMenu: $('#mode-menu'),
  // detail modal
  detailModal: $('#detail-modal'), detailClose: $('#detail-modal-close'),
  dtCover: $('#dt-cover'), dtName: $('#dt-name'), dtArtist: $('#dt-artist'),
  dtAlbum: $('#dt-album'), dtSource: $('#dt-source'), dtQuality: $('#dt-quality'),
  dtPlay: $('#dt-play'), dtDownload: $('#dt-download'), dtFav: $('#dt-fav'), dtAdd: $('#dt-add'),
  // 通用输入 / 歌单选择
  askModal: $('#ask-modal'), askTitle: $('#ask-title'), askDesc: $('#ask-desc'), askInput: $('#ask-input'),
  askOk: $('#ask-ok'), askCancel: $('#ask-cancel'), askClose: $('#ask-close'),
  pickerModal: $('#picker-modal'), pickerList: $('#picker-list'), pickerNewName: $('#picker-new-name'),
  pickerCreate: $('#picker-create'), pickerClose: $('#picker-close'),
};

let currentView = 'home';
let selectedQuality = 999;
let downloadTarget = null;
let currentPlaylistId = null;
let queueSelected = new Set();
let downloadDirHandle = null; // 目录选择句柄 (File System Access API)

function isFav(song) {
  return state.favs.some((f) => f.id === song.id && f.source === song.source);
}
function setPlayerVisible(visible) {
  document.body.classList.toggle('has-player', !!visible);
}

/* ============================================================
   音源
   ============================================================ */
async function loadSources() {
  const { data } = await fetchJSON('/api/sources');
  els.sourceSelect.innerHTML = data
    .map((s) => `<option value="${s.id}">${esc(s.label)}</option>`)
    .join('');
  els.sourceSelect.value = state.source;
  if (window.refreshSelects) window.refreshSelects();
}
els.sourceSelect.addEventListener('change', (e) => {
  state.source = e.target.value;
  savePersist();
  toast(`已切换到 ${els.sourceSelect.selectedOptions[0].textContent}`, 'info');
  if (currentView === 'search') {
    const kw = els.searchInput.value.trim();
    if (kw) doSearch(kw);
  }
});

/* ============================================================
   视图切换 (带历史栈, 支持返回)
   ============================================================ */
const viewHistory = [];

function updateBackBtn() {
  if (els.btnBack) els.btnBack.hidden = viewHistory.length === 0;
}

function switchView(view, opts = {}) {
  if (!opts.silent && view !== currentView) viewHistory.push(currentView);
  currentView = view;
  $$('.view').forEach((v) => v.classList.remove('active'));
  const el = $(`#view-${view}`);
  if (el) el.classList.add('active');
  $$('.nav-item').forEach((n) => n.classList.toggle('active', n.dataset.view === view));
  if (view === 'downloads') renderDownloads();
  if (view === 'home') renderRecent();
  if (view === 'favorites') renderFavorites();
  if (view === 'playlists') {
    if (opts.keepDetail && currentPlaylistId) openPlaylist(currentPlaylistId, true);
    else renderPlaylists();
  }
  // 回到搜索页时恢复上次结果
  if (view === 'search' && state.lastSearch && state.lastSearch.length) {
    renderSongList(els.resultList, state.lastSearch, { detailOnClick: true });
  }
  renderSidebarPlaylists();
  updateBackBtn();
}

/* ---------------- 专辑页交互 ---------------- */
if (els.alTabs) {
  $$('.atab', els.alTabs).forEach((t) =>
    t.addEventListener('click', () => setAlbumTab(t.dataset.atab)));
}
if (els.alPlayall) {
  els.alPlayall.addEventListener('click', () => {
    const songs = (currentAlbum && currentAlbum.songs) || [];
    if (!songs.length) { toast('专辑暂无歌曲', 'info'); return; }
    playFromList(songs, 0);
    toast(`开始播放《${currentAlbum.name}》`, 'success');
  });
}
if (els.alFav) {
  els.alFav.addEventListener('click', () => {
    const songs = (currentAlbum && currentAlbum.songs) || [];
    if (!songs.length) return;
    const allFav = songs.every((s) => isFav(s));
    if (allFav) {
      songs.forEach((s) => {
        const i = state.favs.findIndex((f) => f.id === s.id && f.source === s.source);
        if (i >= 0) state.favs.splice(i, 1);
      });
      toast('已取消收藏整张专辑', 'info');
    } else {
      songs.forEach((s) => {
        if (!isFav(s)) state.favs.unshift(s);
      });
      toast(`已收藏整张专辑（${songs.length} 首）`, 'success');
    }
    savePersist();
    updateFavBadge();
    renderAlbumSongs(songs);
    syncAlbumFavBtn();
    if (currentView === 'favorites') renderFavorites();
  });
}
if (els.alMore) {
  els.alMore.classList.add('act-more');
  els.alMore.addEventListener('click', (e) => {
    e.stopPropagation();
    openAlbumMoreMenu(els.alMore);
  });
}

$$('.nav-item').forEach((n) => n.addEventListener('click', () => switchView(n.dataset.view)));

/* 歌单导航: 点击同时展开/收起下方歌单树 */
if (els.navPlaylists) {
  els.navPlaylists.addEventListener('click', () => {
    const willOpen = els.navSubPlaylists.hidden;
    setNavPlaylistsOpen(willOpen);
  });
}
/* 返回按钮 */
if (els.btnBack) {
  els.btnBack.addEventListener('click', () => {
    const prev = viewHistory.pop();
    if (prev) switchView(prev, { silent: true, keepDetail: true });
    updateBackBtn();
  });
}

/* 侧边栏收起 / 设置按钮 */
function applyCollapse() {
  const collapsed = !!state.sidebarCollapsed;
  document.body.classList.toggle('sidebar-collapsed', collapsed);
  if (els.btnCollapse) els.btnCollapse.dataset.tip = collapsed ? '展开侧边栏' : '收起侧边栏';
  updatePlaylistCover();
}

/** 收起状态下, 歌单位置显示「最后加入歌单的歌曲封面」 */
if (els.navPlaylistCover) {
  els.navPlaylistCover.addEventListener('error', () => {
    els.navPlaylistCover.hidden = true;
    const icon = els.navPlaylists.querySelector('svg:not(.nav-arrow)');
    const arrow = els.navPlaylists.querySelector('.nav-arrow');
    if (icon) icon.style.display = '';
    if (arrow) arrow.style.display = '';
  });
}
function updatePlaylistCover() {
  const img = els.navPlaylistCover;
  if (!img) return;
  const collapsed = document.body.classList.contains('sidebar-collapsed');
  const cover = state.lastPlaylistCover || '';
  const show = !!(collapsed && cover);
  img.hidden = !show;
  if (show) {
    // 网易云封面支持缩略图参数, 避免加载 3000px 大图
    const src = /music\.126\.net/.test(cover) ? cover.split('?')[0] + '?param=120y120' : cover;
    if (img.getAttribute('src') !== src) img.src = src;
  }
  const icon = els.navPlaylists.querySelector('svg:not(.nav-arrow)');
  const arrow = els.navPlaylists.querySelector('.nav-arrow');
  if (icon) icon.style.display = show ? 'none' : '';
  if (arrow) arrow.style.display = show ? 'none' : '';
}
els.btnCollapse.addEventListener('click', () => {
  state.sidebarCollapsed = !state.sidebarCollapsed;
  applyCollapse();
  savePersist();
});
els.btnSettings.addEventListener('click', () => switchView('settings'));

/* ============================================================
   搜索
   ============================================================ */
function renderHotTags() {
  els.hotTags.innerHTML = state.hotTags
    .map((t) => `<button class="hot-tag" data-kw="${esc(t)}">${esc(t)}</button>`)
    .join('');
  $$('.hot-tag', els.hotTags).forEach((t) =>
    t.addEventListener('click', () => {
      els.searchInput.value = t.dataset.kw;
      doSearch(t.dataset.kw);
    })
  );
}

/* 音源真实来源提示: 第三方源失效时会静默返回网易云数据, 这里如实告知 */
const SOURCE_NAMES = {
  netease: '网易云', tencent: 'QQ音乐', kuwo: '酷我', joox: 'JOOX',
  migu: '咪咕', kugou: '酷狗', bilibili: 'B站', tidal: 'Tidal', qobuz: 'Qobuz', qianqian: '千千', soda: '汽水', local: '本地',
};
function sourceName(s) { return SOURCE_NAMES[s] || s || '未知'; }

function renderSourceNotice(info) {
  const el = els.sourceNotice;
  if (!el) return;
  if (!info || !info.degraded) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }
  const req = sourceName(info.requested);
  const act = sourceName(info.actual);
  el.innerHTML = `
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg>
    <span><b>${esc(req)}</b> 当前不可用，已自动回退到 <b>${esc(act)}</b>：下面这些结果与音质均来自 ${esc(act)}。</span>`;
  el.hidden = false;
}

async function doSearch(kw) {
  kw = (kw || '').trim();
  if (!kw) return;
  // 搜索框同步为当前关键词(点专辑名搜索时也要能看到)
  if (els.searchInput && els.searchInput.value !== kw) {
    els.searchInput.value = kw;
    if (els.searchBox) els.searchBox.classList.add('has-value');
    if (els.searchClear) els.searchClear.hidden = false;
  }
  els.searchHistory.hidden = true;
  addSearchHistory(kw);
  switchView('search');
  els.resultTitle.textContent = `“${kw}” 的搜索结果`;
  els.resultCount.textContent = '';
  els.resultEmpty.hidden = false;
  els.resultEmpty.querySelector('p').textContent = '正在搜索…';
  els.resultList.innerHTML = '';
  renderSourceNotice(null);
  try {
    const res = await fetchJSON(
      `/api/search?name=${encodeURIComponent(kw)}&source=${state.source}&count=30`
    );
    const data = res.data || [];
    state.lastSearch = data;
    els.resultCount.textContent = `${data.length} 首`;
    if (res.note) toast(res.note, 'info');
    renderSourceNotice(res.sourceInfo);
    if (data.length === 0) {
      els.resultEmpty.querySelector('p').textContent = '未找到相关歌曲，换个关键词试试';
      els.resultEmpty.hidden = false;
    } else {
      els.resultEmpty.hidden = true;
      renderSongList(els.resultList, data, { detailOnClick: true });
    }
  } catch (e) {
    els.resultEmpty.querySelector('p').textContent = '搜索失败：' + e.message;
    els.resultEmpty.hidden = false;
    toast(e.message, 'error');
  }
}

function onSearchSubmit(e) {
  e.preventDefault();
  doSearch(els.searchInput.value);
}
els.searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { els.searchHistory.hidden = true; doSearch(els.searchInput.value); }
});

/* ---------- 搜索历史 ---------- */
function addSearchHistory(kw) {
  kw = (kw || '').trim();
  if (!kw) return;
  state.searchHistory = [kw, ...state.searchHistory.filter((k) => k !== kw)].slice(0, 12);
  savePersist();
}
function renderSearchHistory() {
  if (!state.searchHistory.length) { els.searchHistory.hidden = true; return; }
  els.searchHistory.innerHTML = `
    <div class="sh-head"><span>搜索历史</span><button class="link-btn" id="sh-clear">清空</button></div>
    ${state.searchHistory.map((k) => `<button class="sh-item" data-kw="${esc(k)}">${esc(k)}</button>`).join('')}`;
  $$('.sh-item', els.searchHistory).forEach((b) =>
    b.addEventListener('click', () => {
      els.searchInput.value = b.dataset.kw;
      els.searchInput.dispatchEvent(new Event('input'));
      els.searchHistory.hidden = true;
      doSearch(b.dataset.kw);
    })
  );
  const clr = $('#sh-clear');
  if (clr) clr.addEventListener('click', (e) => {
    e.stopPropagation();
    state.searchHistory = [];
    savePersist();
    els.searchHistory.hidden = true;
  });
  els.searchHistory.hidden = false;
}
els.searchInput.addEventListener('focus', () => { if (state.searchHistory.length) renderSearchHistory(); });
els.searchInput.addEventListener('input', () => {
  const v = els.searchInput.value;
  if (els.searchBox) els.searchBox.classList.toggle('has-value', !!v.trim());
  if (els.searchClear) els.searchClear.hidden = !v;
  if (!v.trim()) renderSearchHistory();
  else els.searchHistory.hidden = true;
});
/* 搜索按钮: 有内容就搜, 空则聚焦输入框 */
els.searchGo.addEventListener('click', () => {
  const kw = els.searchInput.value.trim();
  if (!kw) { els.searchInput.focus(); return; }
  els.searchHistory.hidden = true;
  doSearch(kw);
});
/* 清空按钮 */
els.searchClear.addEventListener('click', () => {
  els.searchInput.value = '';
  if (els.searchBox) els.searchBox.classList.remove('has-value');
  els.searchClear.hidden = true;
  els.searchHistory.hidden = true;
  els.searchInput.focus();
  renderSearchHistory();
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('.search-box-wrap')) els.searchHistory.hidden = true;
});

/* ============================================================
   歌曲列表渲染
   ============================================================ */
function songRow(song, idx, opts = {}) {
  const isCurrent = state.currentIndex >= 0 && state.queue[state.currentIndex] && state.queue[state.currentIndex].id === song.id && state.queue[state.currentIndex].source === song.source;
  const srcLabel = { netease: '网易云', kuwo: '酷我', joox: 'JOOX', tencent: 'QQ音乐', migu: '咪咕', kugou: '酷狗', bilibili: 'B站', tidal: 'Tidal', qobuz: 'Qobuz', qianqian: '千千', soda: '汽水', local: '本地' }[song.source] || song.source;
  // 实际来源(后端校验): 第三方源失效时会被静默替换成网易云, 这里如实标注
  const realLabel = song.actualSource && song.actualSource !== song.source
    ? ({ netease: '网易云', kuwo: '酷我', joox: 'JOOX', tencent: 'QQ音乐', migu: '咪咕', kugou: '酷狗', bilibili: 'B站', tidal: 'Tidal', qobuz: 'Qobuz', qianqian: '千千', soda: '汽水' }[song.actualSource] || song.actualSource)
    : '';
  const eq = isCurrent && state.playing
    ? '<span></span><span></span><span></span>'
    : `<span class="idx">${String(idx + 1).padStart(2, '0')}</span>`;
  const check = opts.checkbox
    ? `<input type="checkbox" class="q-check" data-idx="${idx}" ${opts.checked ? 'checked' : ''} />`
    : '';
  const delBtn = opts.deletable
    ? `<button class="icon-btn del-song" title="从播放队列删除" aria-label="从播放队列删除"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>`
    : '';
  const fav = isFav(song);
  const key = `${song.source}:${song.id}`;
  const srcTitle = realLabel
    ? `来源：${srcLabel}（当前不可用，实际返回${realLabel}数据）`
    : (song.fallback
      ? `来源：${srcLabel}（播放时自动跨源解析无损音频）`
      : `来源：${srcLabel}`);
  const albumTitle = song.album ? `搜索专辑：${song.album}` : '未知专辑';
  return `
    <div class="song-item ${isCurrent ? 'playing' : ''}" data-idx="${idx}">
      <div class="s-lead">
        ${check}
        <div class="eq">${eq}</div>
      </div>
      <img class="s-cover" src="${esc(song.pic)}" loading="lazy" onerror="this.style.visibility='hidden'" alt="" />
      <div class="s-main">
        <div class="s-name"><span class="s-title">${esc(song.name)}</span>${qualityBadgeHtml(song.quality)}</div>
        <div class="s-artist">${esc(song.artist || '未知歌手')}</div>
      </div>
      <div class="s-album ${song.album ? 'link' : ''}" title="${esc(albumTitle)}">${esc(song.album || '未知专辑')}</div>
      <div class="s-duration">${song.duration && isFinite(song.duration) ? fmtTime(song.duration) : '--:--'}</div>
      <span class="s-source ${realLabel ? 'degraded' : ''}" title="${esc(srcTitle)}">${esc(realLabel || srcLabel)}${realLabel ? '<i class="s-warn" aria-hidden="true">!</i>' : ''}</span>
      <div class="s-actions">
        <button class="icon-btn act-fav ${fav ? 'active' : ''}" data-key="${esc(key)}" title="${fav ? '取消收藏' : '收藏'}" aria-label="收藏"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg></button>
        <button class="icon-btn act-download" title="下载" aria-label="下载"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M4 21h16"/></svg></button>
        <button class="icon-btn add-playlist" title="添加到歌单" aria-label="添加到歌单"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>
        <button class="icon-btn act-more" title="更多" aria-label="更多"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.7" fill="currentColor" stroke="none"/></svg></button>
        ${delBtn}
      </div>
    </div>`;
}

function bindSongList(container, songs, opts = {}) {
  const isAction = (e) =>
    e.target.closest('.act-download') || e.target.closest('.add-playlist') ||
    e.target.closest('.del-song') || e.target.closest('.q-check') ||
    e.target.closest('.act-fav') || e.target.closest('.act-more') ||
    e.target.closest('.s-album.link');
  $$('.song-item', container).forEach((item) => {
    const idx = parseInt(item.dataset.idx, 10);
    const song = songs[idx];
    if (opts.detailOnClick) {
      // 搜索结果: 单击看详情, 双击播放
      let clickTimer = null;
      item.addEventListener('click', (e) => {
        if (isAction(e)) return;
        clearTimeout(clickTimer);
        clickTimer = setTimeout(() => showSongDetail(song), 240);
      });
      item.addEventListener('dblclick', (e) => {
        if (isAction(e)) return;
        clearTimeout(clickTimer);
        playFromList(songs, idx);
      });
    } else {
      item.addEventListener('click', (e) => {
        if (isAction(e)) return;
        playFromList(songs, idx);
      });
    }
    // 点击专辑 → 打开专辑详情页 (无专辑 id 时回退为搜索)
    const albumEl = $('.s-album.link', item);
    if (albumEl) albumEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (song && song.album) openAlbum(song);
    });
    const favBtn = $('.act-fav', item);
    if (favBtn) favBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleFav(song); });
    const moreBtn = $('.act-more', item);
    if (moreBtn) moreBtn.addEventListener('click', (e) => { e.stopPropagation(); if (song) openMoreMenu(moreBtn, song); });
    const dlBtn = $('.act-download', item);
    if (dlBtn) dlBtn.addEventListener('click', (e) => { e.stopPropagation(); if (song) openDownloadModal(song); });
    const apBtn = $('.add-playlist', item);
    if (apBtn) apBtn.addEventListener('click', (e) => { e.stopPropagation(); if (song) openAddToPlaylist(song); });
    const delBtn = $('.del-song', item);
    if (delBtn && opts.onDelete) delBtn.addEventListener('click', (e) => { e.stopPropagation(); opts.onDelete(idx); });
  });
}

/* ---------------- 更多菜单 ---------------- */
let moreMenuEl = null;
function ensureMoreMenu() {
  if (moreMenuEl) return moreMenuEl;
  moreMenuEl = document.createElement('div');
  moreMenuEl.className = 'more-menu';
  moreMenuEl.hidden = true;
  document.body.appendChild(moreMenuEl);
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.more-menu') && !e.target.closest('.act-more')) moreMenuEl.hidden = true;
  });
  window.addEventListener('scroll', (e) => {
    if (moreMenuEl.hidden) return;
    if (e.target === moreMenuEl || (e.target && moreMenuEl.contains(e.target))) return;
    moreMenuEl.hidden = true;
  }, true);
  window.addEventListener('resize', () => { moreMenuEl.hidden = true; });
  return moreMenuEl;
}
/* 通用菜单渲染: items = [{ label, icon, onClick }] */
const MENU_ICO = {
  play: '<path d="M8 5v14l11-7z"/>',
  next: '<path d="m7 6 8 6-8 6z"/><path d="M18 5v14"/>',
  queueAdd: '<path d="M3 6h11M3 12h11M3 18h7"/><path d="M17 13v6"/><path d="M14 16h6"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  download: '<path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M4 21h16"/>',
};

function showMoreMenu(anchor, items) {
  const menu = ensureMoreMenu();
  menu.innerHTML = items.map((it) =>
    `<button data-act="${esc(it.act || '')}">${it.icon ? `<svg viewBox="0 0 24 24">${it.icon}</svg>` : ''}${esc(it.label)}</button>`
  ).join('');
  menu.hidden = false;

  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  let left = Math.min(r.right - mw, window.innerWidth - mw - 8);
  left = Math.max(8, left);
  let top = r.bottom + 6;
  if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - 6 - mh);
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';

  menu.querySelectorAll('button').forEach((b, i) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      menu.hidden = true;
      const it = items[i];
      if (it && typeof it.onClick === 'function') it.onClick();
    });
  });
}

function openMoreMenu(anchor, song) {
  if (!song) return;
  showMoreMenu(anchor, [
    { act: 'play', label: '播放', icon: MENU_ICO.play, onClick: () => playNow(song) },
    { act: 'next', label: '下一曲播放', icon: MENU_ICO.next, onClick: () => playNextSong(song) },
    { act: 'add', label: '添加到歌单', icon: MENU_ICO.add, onClick: () => openAddToPlaylist(song) },
    { act: 'download', label: '下载', icon: MENU_ICO.download, onClick: () => openDownloadModal(song) },
  ]);
}

/* 专辑页「更多」: 整张专辑的批量操作 */
function openAlbumMoreMenu(anchor) {
  const album = currentAlbum;
  const songs = (album && album.songs) || [];
  if (!songs.length) { toast('专辑暂无歌曲', 'info'); return; }
  const title = album && album.name ? `《${album.name}》` : '专辑';
  showMoreMenu(anchor, [
    { act: 'play', label: '播放全部', icon: MENU_ICO.play, onClick: () => { playFromList(songs, 0); toast(`开始播放${title}`, 'success'); } },
    { act: 'next', label: '下一曲播放全部', icon: MENU_ICO.next, onClick: () => addManyToQueue(songs, 'next') },
    { act: 'queue', label: '添加到播放队列', icon: MENU_ICO.queueAdd, onClick: () => addManyToQueue(songs, 'end') },
    { act: 'playlist', label: '添加到歌单', icon: MENU_ICO.add, onClick: () => openAddManyToPlaylist(songs) },
    { act: 'download', label: '下载全部', icon: MENU_ICO.download, onClick: () => downloadMany(songs, title) },
  ]);
}
function playNow(song) {
  state.queue = [song];
  state.currentIndex = 0;
  state.playing = true;
  saveRecent(song);
  loadAndPlay(song);
  renderQueue();
}
function playNextSong(song) {
  if (!state.queue.length) return playNow(song);
  const at = state.currentIndex >= 0 ? state.currentIndex + 1 : state.queue.length;
  state.queue.splice(at, 0, song);
  renderQueue();
  toast('已插入到下一曲播放', 'success');
}

/** 歌曲列表表头 (与行列对齐: 歌曲/歌手 · 专辑 · 时长 · 操作) */
function listHead(container) {
  const dir = container && container.dataset ? container.dataset.sort : '';
  const cls = dir === 'asc' ? 'asc' : dir === 'desc' ? 'desc' : '';
  const title = dir === 'asc' ? '当前：名称升序，点击改为降序' : dir === 'desc' ? '当前：名称降序，点击改为升序' : '按歌曲名称排序';
  const icon = dir === 'asc'
    ? '<path d="M12 19V5"/><path d="m6 11 6-6 6 6"/>'
    : dir === 'desc'
      ? '<path d="M12 5v14"/><path d="m6 13 6 6 6-6"/>'
      : '<path d="M8 18V6"/><path d="m5 9 3-3 3 3"/><path d="M16 6v12"/><path d="m13 15 3 3 3-3"/>';
  return `<div class="list-head"><span></span><span></span><span class="lh-main">歌曲 / 歌手<button class="sort-btn ${cls}" data-sort="1" title="${title}" aria-label="${title}"><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg></button></span><span>专辑</span><span class="lh-dur">时长</span><span></span><span></span></div>`;
}

/** 渲染前按容器记录的排序方向对数组排序 */
function applySort(container, songs) {
  const dir = container && container.dataset ? container.dataset.sort : '';
  if (dir !== 'asc' && dir !== 'desc') return;
  songs.sort((a, b) => {
    const r = String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hans-CN');
    return dir === 'asc' ? r : -r;
  });
}

/** 绑定表头排序按钮 */
function bindSort(container, rerender) {
  const btn = container.querySelector('.sort-btn');
  if (!btn) return;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    container.dataset.sort = container.dataset.sort === 'asc' ? 'desc' : 'asc';
    rerender();
  });
}

/* ============================================================
   专辑详情页
   ============================================================ */
let currentAlbum = null;

/** 专辑单曲行 (序号 / 收藏 / 歌曲 / 歌手 / 时长 / 更多) */
function albumSongRow(song, idx) {
  const isCurrent = state.currentIndex >= 0 && state.queue[state.currentIndex]
    && state.queue[state.currentIndex].id === song.id
    && state.queue[state.currentIndex].source === song.source;
  const fav = isFav(song);
  const key = `${song.source}:${song.id}`;
  const eq = isCurrent && state.playing
    ? '<div class="eq"><span></span><span></span><span></span></div>'
    : `<span class="idx">${String(idx + 1).padStart(2, '0')}</span>`;
  return `
    <div class="song-item ${isCurrent ? 'playing' : ''}" data-idx="${idx}">
      <div class="s-lead al-lead">${eq}</div>
      <button class="al-fav act-fav ${fav ? 'active' : ''}" data-key="${esc(key)}" title="${fav ? '取消收藏' : '收藏'}" aria-label="收藏"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg></button>
      <div class="s-main">
        <div class="s-name"><span class="s-title">${esc(song.name)}</span>${qualityBadgeHtml(song.quality)}</div>
      </div>
      <div class="al-artist-cell" title="${esc(song.artist || '未知歌手')}">${esc(song.artist || '未知歌手')}</div>
      <div class="s-duration">${song.duration && isFinite(song.duration) ? fmtTime(song.duration) : '--:--'}</div>
      <div class="s-actions">
        <button class="icon-btn act-more" title="更多" aria-label="更多"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.7" fill="currentColor" stroke="none"/></svg></button>
      </div>
    </div>`;
}

function renderAlbumSongs(songs) {
  els.alCount.textContent = songs.length;
  els.alEmpty.hidden = songs.length > 0;
  els.alSongs.innerHTML = songs.map((s, i) => albumSongRow(s, i)).join('');
  $$('.song-item', els.alSongs).forEach((item) => {
    const idx = parseInt(item.dataset.idx, 10);
    const song = songs[idx];
    item.addEventListener('click', (e) => {
      if (e.target.closest('.act-fav') || e.target.closest('.act-more')) return;
      playFromList(songs, idx);
    });
    const favBtn = $('.act-fav', item);
    if (favBtn) favBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleFav(song); });
    const moreBtn = $('.act-more', item);
    if (moreBtn) moreBtn.addEventListener('click', (e) => { e.stopPropagation(); openMoreMenu(moreBtn, song); });
  });
  fillDurations(songs, els.alSongs);
}

function setAlbumTab(tab) {
  $$('.atab', els.alTabs).forEach((t) => t.classList.toggle('active', t.dataset.atab === tab));
  els.alSongsPane.hidden = tab !== 'songs';
  els.alInfoPane.hidden = tab !== 'info';
}

/** 打开专辑详情: 有专辑 id 走接口, 否则回退为搜索 */
async function openAlbum(song) {
  if (!song || !song.album) return;
  if (!song.album_id) { doSearch(song.album); return; }

  switchView('album');
  setAlbumTab('songs');
  currentAlbum = null;
  // 加载态 (先用列表里已有的信息占位)
  els.alCover.src = song.pic || '';
  els.alCover.style.visibility = song.pic ? 'visible' : 'hidden';
  els.alName.textContent = song.album;
  els.alArtist.textContent = song.artist || '—';
  els.alDate.textContent = '加载中…';
  els.alSongs.innerHTML = '<p class="album-loading">正在加载专辑…</p>';
  els.alEmpty.hidden = true;
  els.alCount.textContent = '0';
  els.alMeta.innerHTML = '';
  els.alDesc.textContent = '';

  try {
    const q = new URLSearchParams({
      source: song.source,
      id: song.album_id,
      name: song.album || '',
      artist: song.artist || '',
    });
    const res = await fetchJSON('/api/album?' + q.toString());
    if (res.code !== 0 || !res.data) throw new Error(res.error || '专辑加载失败');
    renderAlbum(res.data);
  } catch (e) {
    els.alSongs.innerHTML = `<p class="album-loading">专辑加载失败：${esc(e.message)}</p>`;
    els.alDate.textContent = '';
    toast('专辑加载失败：' + e.message, 'error');
  }
}

function renderAlbum(data) {
  currentAlbum = data;
  const cover = data.cover || '';
  els.alCover.src = cover;
  els.alCover.style.visibility = cover ? 'visible' : 'hidden';
  els.alCover.onerror = () => { els.alCover.style.visibility = 'hidden'; };
  els.alName.textContent = data.name || '未知专辑';
  els.alArtist.textContent = data.artist || '未知歌手';
  els.alDate.textContent = [data.publishDate, data.company].filter(Boolean).join(' · ');

  const songs = data.songs || [];
  renderAlbumSongs(songs);

  // 专辑信息页
  const rows = [
    ['专辑名', data.name || '—'],
    ['歌手', data.artist || '—'],
    ['发行日期', data.publishDate || '—'],
    ['唱片公司', data.company || '—'],
    ['歌曲数', `${songs.length} 首`],
    ['来源', { netease: '网易云音乐', tencent: 'QQ音乐' }[data.source] || data.source || '—'],
  ];
  if (data.approximate) rows.push(['说明', '专辑详情接口不可用，以下为按专辑名匹配的歌曲']);
  els.alMeta.innerHTML = rows.map(([k, v]) =>
    `<div class="album-meta-row"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('');
  els.alDesc.textContent = data.desc || '暂无专辑简介';

  // 收藏专辑 = 收藏其中全部歌曲的快捷方式按当前专辑首曲判断
  syncAlbumFavBtn();
}

function syncAlbumFavBtn() {
  if (!els.alFav) return;
  const songs = (currentAlbum && currentAlbum.songs) || [];
  const allFav = songs.length > 0 && songs.every((s) => isFav(s));
  els.alFav.classList.toggle('active', allFav);
  els.alFav.querySelector('span').textContent = allFav ? '已收藏' : '收藏';
}

function renderSongList(container, songs, opts = {}) {
  applySort(container, songs);
  container.innerHTML = (songs.length ? listHead(container) : '') + songs.map((s, i) => songRow(s, i)).join('');
  bindSongList(container, songs, opts);
  bindSort(container, () => renderSongList(container, songs, opts));
  fillDurations(songs, container);
}

/* ---------------- 时长懒加载 ----------------
   搜索接口不返回时长, 这里按需请求后端探测音频头并回填单元格 */
const DUR_CONCURRENCY = 2;
let durRunning = 0;
const durQueue = [];
function pumpDuration() {
  while (durRunning < DUR_CONCURRENCY && durQueue.length) {
    const task = durQueue.shift();
    durRunning++;
    task().catch(() => {}).finally(() => { durRunning--; pumpDuration(); });
  }
}
/** 由探测结果得到品质标签: FLAC / 320K / 192K … */
function qualityFromMeta(meta) {
  if (!meta) return '';
  if (meta.format === 'flac') return 'FLAC';
  if (meta.bitrate) return Math.round(meta.bitrate / 1000) + 'K';
  return '';
}
/** 由实际解析结果得出真实档位: flac=999, mp3 按码率 */
function actualBrFromMeta(meta) {
  if (!meta) return 0;
  if (meta.format === 'flac') return 999;
  if (meta.bitrate) return Math.round(meta.bitrate / 1000);
  return 0;
}

/** 歌曲名称后的品质小徽标 */
function qualityBadgeHtml(q) {
  if (!q) return '';
  const cls = q === 'FLAC' ? 'lossless' : parseInt(q, 10) >= 320 ? 'high' : 'normal';
  return `<span class="s-q ${cls}" title="音质：${q}">${q}</span>`;
}

/** 实测歌曲可用音质: 依次尝试 999(无损) → 320 → 128, 首次成功即最高可用档 */
async function probeQuality(song) {
  if (song._probe) return song._probe;
  song._probe = (async () => {
    for (const br of [999, 320, 128]) {
      const q = new URLSearchParams({
        source: song.source,
        id: song.id,
        br: String(br),
        name: song.name || '',
        artist: song.artist || '',
      });
      try {
        // eslint-disable-next-line no-await-in-loop
        const res = await fetchJSON('/api/duration?' + q.toString());
        const d = res && res.data;
        if (d && d.duration) {
          return { br, duration: d.duration, format: d.format, bitrate: d.bitrate };
        }
      } catch (e) {
        /* 换下一档 */
      }
    }
    return null;
  })();
  return song._probe;
}

function fillDurations(songs, container) {
  if (!songs || !songs.length || !container) return;
  songs
    .filter((s) => s && s.source !== 'local' && !(s.duration > 0 && s.quality) && !s._durBusy)
    .slice(0, 14)
    .forEach((song) => {
      song._durBusy = true;
      durQueue.push(async () => {
        try {
          const data = await probeQuality(song);
          if (!data) return;
          song.duration = data.duration;
          song._maxBr = actualBrFromMeta(data) || data.br;
          song.quality = qualityFromMeta(data) || song.quality || '';
          const idx = songs.indexOf(song);
          if (idx < 0 || !container.isConnected) return;
          const row = container.querySelector(`.song-item[data-idx="${idx}"]`);
          if (!row) return;
          const cell = row.querySelector('.s-duration');
          if (cell) cell.textContent = fmtTime(data.duration);
          const nameEl = row.querySelector('.s-name');
          if (nameEl && song.quality && !nameEl.querySelector('.s-q')) {
            nameEl.insertAdjacentHTML('beforeend', qualityBadgeHtml(song.quality));
          }
        } finally {
          song._durBusy = false;
        }
      });
    });
  pumpDuration();
}

/* ============================================================
   播放
   ============================================================ */
function playFromList(list, idx) {
  state.queue = list.slice();
  state.currentIndex = idx;
  state.playing = true;
  queueSelected.clear();
  const song = state.queue[idx];
  saveRecent(song);
  loadAndPlay(song);
  renderQueue();
}

/* 播放令牌: 快速切歌时丢弃过期的异步结果 */
let playToken = 0;
/** 已提示过"音源回退"的组合, 每源只提示一次 */
const degradedNotified = new Set();
/** 宽松规范化: 仅用于比较两段文字是否相同 */
function normLoose(s) {
  return String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

async function loadAndPlay(song) {
  setPlayerVisible(true);
  els.progressFill.style.width = '0%';
  els.progressThumb.style.left = '0%';
  els.progressBuffered.style.width = '0%';
  els.pbTitle.textContent = song.name;
  els.pbArtist.textContent = song.artist || '未知歌手';
  els.pbCoverImg.src = song.pic || '';
  els.pbCoverImg.style.visibility = song.pic ? 'visible' : 'hidden';
  els.lyricsTitle.textContent = song.name;
  els.lyricsArtist.textContent = song.artist || '';
  els.lyricsCover.src = song.pic || '';
  els.loTitle.textContent = song.name;
  els.loArtist.textContent = song.artist || '';
  els.loCoverImg.src = song.pic || '';
  els.loBg.style.backgroundImage = song.pic ? `url(${song.pic})` : 'none';
  els.btnLike.classList.toggle('active', isFav(song));

  // 播放地址 (本地文件 / 跨源回退由后端处理)
  if (song.source === 'local') {
    const file = localFiles.get(song.localKey);
    if (file) { audio.src = URL.createObjectURL(file); audio.play().catch(() => {}); }
    else toast('本地文件已失效，请重新添加', 'error');
  } else {
    const token = ++playToken;

    // 立即切换音频源: /api/stream 内部自行解析并流式返回, 不等预检, 消除切歌空窗
    const streamUrl = `/api/stream?source=${encodeURIComponent(song.source)}&id=${encodeURIComponent(song.id)}&br=${state.playBr}&name=${encodeURIComponent(song.name)}&artist=${encodeURIComponent(song.artist || '')}&duration=${song.duration || ''}`;
    audio.src = streamUrl;
    audio.play().catch(() => {});

    // 预检异步进行, 仅用于「跨源匹配 / 音源降级 / 无音源」提示, 不再阻塞播放
    const q = new URLSearchParams({
      source: song.source,
      id: song.id,
      br: String(state.playBr),
      name: song.name || '',
      artist: song.artist || '',
      duration: song.duration ? String(song.duration) : '',
    });
    fetchJSON('/api/url?' + q.toString())
      .then((res) => {
        if (token !== playToken) return;
        const data = res && res.data;
        if (!data || !data.url) {
          // 后端确认无音源: 停止并给出更精确的原因 (stream 侧也会触发 error)
          const msg = (data && data.message) || '该歌曲暂无可用音源，请尝试切换音乐源';
          toast(msg, 'error');
          state.playing = false;
          updatePlayIcon();
          audio.pause();
          audio.removeAttribute('src');
          return;
        }
        if (data.matched && data.matched.artist && data.matched.name) {
          // 跨源成功: 告知实际使用的版本, 便于用户确认不是翻唱
          const origin = `${song.name} - ${song.artist || ''}`;
          const got = `${data.matched.name} - ${data.matched.artist}`;
          if (normLoose(origin) !== normLoose(got)) {
            toast(`已跨源匹配：${got}`, 'info');
          } else if (data.approximateVersion) {
            toast('未找到完全一致的录音版本，已改用该歌手的其他版本', 'info');
          }
        }
        // 音源被静默替换: 每个源只提示一次, 避免反复打扰
        if (data.degraded && data.actualSource) {
          const flag = `${data.requestedSource || song.source}>${data.actualSource}`;
          if (!degradedNotified.has(flag)) {
            degradedNotified.add(flag);
            toast(
              `${sourceName(data.requestedSource || song.source)} 源当前不可用，已用 ${sourceName(data.actualSource)} 播放`,
              'info'
            );
          }
        }
      })
      .catch(() => {});
  }
  updatePlayIcon();
  loadLyrics(song);
  applyNowPlayingGlow(song.pic);
  updateQualityBadge(song);
}

function updatePlayIcon() {
  els.iPlay.style.display = state.playing ? 'none' : 'block';
  $('.i-pause', els.btnPlay).style.display = state.playing ? 'block' : 'none';
  els.pbCover.classList.toggle('spinning', state.playing);
}

function qualityLabel(br) {
  if (br >= 999) return 'Hi-Res';
  if (br >= 740) return 'FLAC';
  return `${br}K`;
}

function updateQualityBadge(song) {
  els.pbQualityText.textContent = qualityLabel(state.playBr);
  const tip = song && song.source === 'tencent' ? 'QQ音乐自动跨源解析' : '点击切换播放音质';
  els.pbQuality.title = tip;
  renderQualityMenu();
}

/* ---------- 音质下拉选择 ---------- */
const PLAY_QUALITIES = [
  { br: 999, label: 'Hi-Res 无损', desc: '最高可用音质' },
  { br: 740, label: '无损 FLAC', desc: 'CD 级无损' },
  { br: 320, label: '超高品质 320K', desc: 'MP3 · 高保真' },
  { br: 192, label: '高品质 192K', desc: 'MP3 · 均衡' },
  { br: 128, label: '标准 128K', desc: 'MP3 · 体积小' },
];

function renderQualityMenu() {
  els.qualityMenu.innerHTML = PLAY_QUALITIES.map((q) => `
    <button data-br="${q.br}" class="${state.playBr === q.br ? 'active' : ''}">
      ${q.label}<small>${q.desc}</small>
    </button>`).join('');
  $$('.quality-menu button', els.qualityMenu).forEach((b) =>
    b.addEventListener('click', () => {
      const br = parseInt(b.dataset.br, 10);
      if (br === state.playBr) { els.qualityMenu.hidden = true; return; }
      state.playBr = br;
      savePersist();
      updateQualityBadge();
      toast(`播放音质已切换为 ${qualityLabel(br)}`, 'success');
      // 若正在播放, 用新音质重新加载当前歌曲
      const song = state.queue[state.currentIndex];
      if (song && audio.src) loadAndPlay(song);
      els.qualityMenu.hidden = true;
    })
  );
}

els.pbQuality.addEventListener('click', (e) => {
  e.stopPropagation();
  els.modeMenu.hidden = true;
  els.qualityMenu.hidden = !els.qualityMenu.hidden;
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('.quality-wrap')) els.qualityMenu.hidden = true;
});

function playNext(auto = true) {
  if (state.queue.length === 0) return;
  let next = state.currentIndex;
  if (state.mode === 'shuffle') {
    next = Math.floor(Math.random() * state.queue.length);
  } else if (state.mode === 'one' && auto) {
    next = state.currentIndex;
  } else {
    next = state.currentIndex + 1;
    if (next >= state.queue.length) {
      if (state.mode === 'list') next = 0;
      else { next = 0; }
    }
  }
  state.currentIndex = next;
  const song = state.queue[next];
  saveRecent(song);
  loadAndPlay(song);
  renderQueue();
}

function playPrev() {
  if (state.queue.length === 0) return;
  if (audio.currentTime > 3) {
    audio.currentTime = 0;
    return;
  }
  let prev = state.currentIndex - 1;
  if (prev < 0) prev = state.queue.length - 1;
  state.currentIndex = prev;
  const song = state.queue[prev];
  saveRecent(song);
  loadAndPlay(song);
  renderQueue();
}

function saveRecent(song) {
  state.recent = [song, ...state.recent.filter((s) => !(s.id === song.id && s.source === song.source))].slice(0, 30);
  savePersist();
  renderRecent();
}

/* ---------------- 播放器事件 ---------------- */
audio.addEventListener('play', () => { state.playing = true; updatePlayIcon(); });
audio.addEventListener('pause', () => { state.playing = false; updatePlayIcon(); });
audio.addEventListener('error', () => {
  if (!audio.currentSrc && !audio.src) return;
  // 切歌 / 进度拖动导致的中止 (MEDIA_ERR_ABORTED=1) 属正常现象, 不提示
  if (audio.error && audio.error.code === 1) return;
  state.playing = false;
  updatePlayIcon();
  toast('音频加载失败：该歌曲可能已下架或受版权限制', 'error');
});
audio.addEventListener('ended', () => playNext(true));
audio.addEventListener('timeupdate', () => {
  if (audio.duration) {
    const pct = (audio.currentTime / audio.duration) * 100;
    els.progressFill.style.width = pct + '%';
    els.progressThumb.style.left = pct + '%';
    if (audio.buffered.length) {
      els.progressBuffered.style.width = (audio.buffered.end(audio.buffered.length - 1) / audio.duration) * 100 + '%';
    }
  }
  els.pbCur.textContent = fmtTime(audio.currentTime);
  syncLyrics(audio.currentTime);
});
audio.addEventListener('loadedmetadata', () => {
  els.pbDur.textContent = fmtTime(audio.duration);
  const dur = audio.duration;
  if (isFinite(dur) && dur > 0) {
    const song = state.queue[state.currentIndex];
    if (song) applySongDuration(song, dur);
  }
});

/** 播放后记录时长, 回填到队列/最近/收藏/歌单/搜索列表 */
function applySongDuration(song, dur) {
  const match = (s) => s && s.id === song.id && s.source === song.source;
  let changed = false;
  if (song.duration !== dur) { song.duration = dur; changed = true; }
  [state.queue, state.recent, state.favs].forEach((arr) => {
    arr.forEach((s) => { if (match(s) && s.duration !== dur) { s.duration = dur; changed = true; } });
  });
  state.playlists.forEach((p) => p.songs.forEach((s) => {
    if (match(s) && s.duration !== dur) { s.duration = dur; changed = true; }
  }));
  if (!changed) return;
  savePersist();
  renderRecent();
  if (currentView === 'favorites') renderFavorites();
  if (currentView === 'playlists') { if (currentPlaylistId) openPlaylist(currentPlaylistId); else renderPlaylists(); }
  if (currentView === 'search' && state.lastSearch) renderSongList(els.resultList, state.lastSearch, { detailOnClick: true });
}
audio.addEventListener('volumechange', () => {
  updateVolumeUI();
});

els.btnPlay.addEventListener('click', () => {
  if (!audio.src) { if (state.queue.length) playFromList(state.queue, 0); return; }
  if (state.playing) audio.pause();
  else audio.play().catch(() => {});
});
els.btnNext.addEventListener('click', () => playNext(false));
els.btnPrev.addEventListener('click', playPrev);

const MODES = [
  { id: 'list', label: '列表循环', icon: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>' },
  { id: 'one', label: '单曲循环', icon: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/><path d="M12 9.5v5"/><path d="M10.3 11.2l1.7-1.5"/>' },
  { id: 'shuffle', label: '随机播放', icon: '<path d="M16 3h5v5"/><path d="M4 20 21 3"/><path d="M21 16v5h-5"/><path d="m15 15 6 6"/><path d="M4 4l5 5"/>' },
];

function renderModeMenu() {
  els.modeMenu.innerHTML = MODES.map((m) => `
    <button data-mode="${m.id}" class="${state.mode === m.id ? 'active' : ''}">
      <svg viewBox="0 0 24 24">${m.icon}</svg><span>${m.label}</span>
    </button>`).join('');
  $$('.mode-menu button', els.modeMenu).forEach((b) =>
    b.addEventListener('click', () => {
      state.mode = b.dataset.mode;
      updateModeIcon();
      savePersist();
      toast(MODES.find((m) => m.id === state.mode).label, 'info');
      els.modeMenu.hidden = true;
    })
  );
}

els.btnMode.addEventListener('click', (e) => {
  e.stopPropagation();
  els.qualityMenu.hidden = true;
  renderModeMenu();
  els.modeMenu.hidden = !els.modeMenu.hidden;
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('.mode-wrap')) els.modeMenu.hidden = true;
});

function updateModeIcon() {
  $('.m-loop', els.btnMode).style.display = state.mode === 'list' ? 'block' : 'none';
  $('.m-one', els.btnMode).style.display = state.mode === 'one' ? 'block' : 'none';
  $('.m-shuffle', els.btnMode).style.display = state.mode === 'shuffle' ? 'block' : 'none';
}

/* 进度条拖动 */
function seekFromEvent(e) {
  const rect = els.progressTrack.getBoundingClientRect();
  const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
  if (audio.duration) audio.currentTime = pct * audio.duration;
  els.progressFill.style.width = pct * 100 + '%';
  els.progressThumb.style.left = pct * 100 + '%';
}
let seeking = false;
els.progressTrack.addEventListener('mousedown', (e) => { seeking = true; seekFromEvent(e); });
window.addEventListener('mousemove', (e) => { if (seeking) seekFromEvent(e); });
window.addEventListener('mouseup', () => { seeking = false; });

/* 音量: 静音切换 + 竖向滑块 + 百分比 */
let lastVolume = 0.8;

function updateVolumeUI() {
  const v = audio.volume;
  const pct = Math.round(v * 100);
  els.volPct.textContent = pct + '%';
  els.volVfill.style.height = (v * 100) + '%';
  els.volVthumb.style.bottom = (v * 100) + '%';
  const muted = v === 0;
  const low = v > 0 && v < 0.5;
  const high = v >= 0.5;
  $('.v-mute', els.volBtn).style.display = muted ? 'block' : 'none';
  $('.v-low', els.volBtn).style.display = low ? 'block' : 'none';
  $('.v-high', els.volBtn).style.display = high ? 'block' : 'none';
  els.volBtn.title = muted ? '取消静音' : '静音';
}

function setVolume(v) {
  v = Math.min(1, Math.max(0, v));
  audio.volume = v;
  state.volume = v;
  savePersist();
}

els.volBtn.addEventListener('click', () => {
  if (audio.volume > 0) { lastVolume = audio.volume; setVolume(0); }
  else setVolume(lastVolume || 0.8);
});

function setVolumeFromEvent(e) {
  const rect = els.volVertical.getBoundingClientRect();
  const v = 1 - Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
  setVolume(v);
}
let volDragging = false;
els.volVertical.addEventListener('mousedown', (e) => { volDragging = true; setVolumeFromEvent(e); });
window.addEventListener('mousemove', (e) => { if (volDragging) setVolumeFromEvent(e); });
window.addEventListener('mouseup', () => { volDragging = false; });

/* 收藏 */
els.btnLike.addEventListener('click', () => {
  const song = state.queue[state.currentIndex];
  if (!song) { toast('请先播放一首歌', 'info'); return; }
  toggleFav(song);
});

function toggleFav(song) {
  if (!song) return;
  const i = state.favs.findIndex((f) => f.id === song.id && f.source === song.source);
  if (i >= 0) { state.favs.splice(i, 1); toast('已取消收藏', 'info'); }
  else { state.favs.unshift(song); toast('已收藏到「我的收藏」', 'success'); }
  els.btnLike.classList.toggle('active', isFav(song));
  // 同步列表里所有同曲目的收藏按钮
  const key = `${song.source}:${song.id}`;
  const on = isFav(song);
  $$(`.act-fav[data-key="${key}"]`).forEach((b) => {
    b.classList.toggle('active', on);
    b.title = on ? '取消收藏' : '收藏';
  });
  savePersist();
  updateFavBadge();
  if (currentView === 'favorites') renderFavorites();
}

function updateFavBadge() {
  els.navFavBadge.hidden = state.favs.length === 0;
  els.navFavBadge.textContent = state.favs.length;
}

function renderFavorites() {
  els.favCount.textContent = state.favs.length ? `${state.favs.length} 首` : '';
  els.favEmpty.hidden = state.favs.length > 0;
  applySort(els.favList, state.favs);
  els.favList.innerHTML = (state.favs.length ? listHead(els.favList) : '') + state.favs.map((s, i) => songRow(s, i, { deletable: true })).join('');
  bindSongList(els.favList, state.favs, {
    onDelete: (idx) => { state.favs.splice(idx, 1); savePersist(); updateFavBadge(); renderFavorites(); },
  });
  bindSort(els.favList, () => renderFavorites());
  fillDurations(state.favs, els.favList);
}

/* ============================================================
   歌单
   ============================================================ */
function playlistById(id) { return state.playlists.find((p) => p.id === id); }
function sourceLabel(s) {
  return { netease: '网易云', tencent: 'QQ音乐', kuwo: '酷我', joox: 'JOOX', migu: '咪咕', kugou: '酷狗', bilibili: 'B站', qianqian: '千千音乐', soda: '汽水音乐' }[s] || s;
}

function renderPlaylists() {
  currentPlaylistId = null;
  els.playlistDetail.hidden = true;
  els.playlistGrid.style.display = '';
  els.playlistGrid.innerHTML = state.playlists.map((p) => `
    <div class="playlist-card" data-id="${p.id}">
      <button class="pl-del" data-pid="${p.id}" title="删除歌单" aria-label="删除歌单">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
      <div class="pl-icon"><svg viewBox="0 0 24 24"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></div>
      <div class="pl-name">${esc(p.name)}</div>
      <div class="pl-count">${p.songs.length} 首</div>
    </div>`).join('');
  els.playlistEmpty.hidden = state.playlists.length > 0;
  $$('.playlist-card', els.playlistGrid).forEach((card) =>
    card.addEventListener('click', () => openPlaylist(card.dataset.id))
  );
  $$('.pl-del', els.playlistGrid).forEach((btn) =>
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      deletePlaylist(btn.dataset.pid);
    })
  );
  renderSidebarPlaylists();
}

/** 删除歌单 (统一入口: 列表卡片 / 详情页) */
async function deletePlaylist(id) {
  const pl = playlistById(id);
  if (!pl) return;
  const ok = await confirmDialog({
    title: '删除歌单',
    desc: `确定删除歌单「${pl.name}」？${pl.songs.length ? `其中的 ${pl.songs.length} 首歌曲会一并移除（不会删除本地文件）` : ''}`,
    okText: '删除',
    danger: true,
  });
  if (!ok) return;
  state.playlists = state.playlists.filter((p) => p.id !== id);
  if (currentPlaylistId === id) currentPlaylistId = null;
  savePersist();
  renderPlaylists();
  renderSidebarPlaylists();
  toast(`已删除歌单「${pl.name}」`, 'success');
}

/* ---------------- 通用输入弹窗 (替代 prompt, Electron 不支持 prompt) ---------------- */
let askResolve = null;
let askMode = 'text';

function askText(opts = {}) {
  const { title = '提示', desc = '', value = '', placeholder = '', okText = '确定' } = opts;
  return new Promise((resolve) => {
    askResolve = resolve;
    askMode = 'text';
    els.askTitle.textContent = title;
    els.askDesc.textContent = desc;
    els.askDesc.hidden = !desc;
    els.askInput.hidden = false;
    els.askInput.value = value || '';
    els.askInput.placeholder = placeholder || '';
    els.askOk.textContent = okText;
    els.askOk.classList.remove('danger');
    els.askModal.hidden = false;
    setTimeout(() => { els.askInput.focus(); els.askInput.select(); }, 30);
  });
}

/** 通用确认弹窗, 返回 Promise<boolean> */
function confirmDialog(opts = {}) {
  const { title = '确认', desc = '', okText = '确定', cancelText = '取消', danger = false } = opts;
  return new Promise((resolve) => {
    askResolve = resolve;
    askMode = 'confirm';
    els.askTitle.textContent = title;
    els.askDesc.textContent = desc;
    els.askDesc.hidden = !desc;
    els.askInput.hidden = true;
    els.askInput.value = '';
    els.askOk.textContent = okText;
    els.askOk.classList.toggle('danger', !!danger);
    els.askCancel.textContent = cancelText;
    els.askModal.hidden = false;
    setTimeout(() => els.askOk.focus(), 30);
  });
}
function closeAsk(val) {
  els.askModal.hidden = true;
  const r = askResolve;
  const mode = askMode;
  askResolve = null;
  askMode = 'text';
  if (!r) return;
  r(mode === 'confirm' ? val !== null : val);
}
els.askOk.addEventListener('click', () => closeAsk(els.askInput.value.trim()));
els.askCancel.addEventListener('click', () => closeAsk(null));
els.askClose.addEventListener('click', () => closeAsk(null));
els.askInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') closeAsk(els.askInput.value.trim());
  if (e.key === 'Escape') closeAsk(null);
});

async function createPlaylist() {
  const name = await askText({ title: '新建歌单', desc: '输入新歌单名称', value: '我的歌单', okText: '创建' });
  if (name === null) return;
  const nm = name.trim();
  if (!nm) { toast('歌单名称不能为空', 'error'); return; }
  state.playlists.unshift({ id: 'pl_' + Date.now(), name: nm, songs: [] });
  savePersist();
  renderPlaylists();
  toast(`已创建歌单「${nm}」`, 'success');
}

let pdFilter = '';
function openPlaylist(id, keepFilter = false) {
  const pl = playlistById(id);
  if (!pl) return;
  currentPlaylistId = id;
  if (!keepFilter) {
    pdFilter = '';
    if (els.pdSearch) els.pdSearch.value = '';
  }
  const pdClearBtn = document.getElementById('pd-search-clear');
  if (pdClearBtn && els.pdSearch) pdClearBtn.hidden = !els.pdSearch.value;
  els.playlistGrid.style.display = 'none';
  els.playlistEmpty.hidden = true;
  els.playlistDetail.hidden = false;

  // 歌单内搜索
  const kw = pdFilter.trim().toLowerCase();
  const list = kw
    ? pl.songs.filter((s) => `${s.name || ''} ${s.artist || ''} ${s.album || ''}`.toLowerCase().includes(kw))
    : pl.songs.slice();

  els.pdTitle.textContent = kw
    ? `${pl.name}（${list.length}/${pl.songs.length} 首）`
    : `${pl.name}（${pl.songs.length} 首）`;
  els.pdEmpty.hidden = list.length > 0;
  applySort(els.pdList, list);
  els.pdList.innerHTML = (list.length ? listHead(els.pdList) : '') + list.map((s, i) => songRow(s, i, { deletable: true })).join('');
  bindSongList(els.pdList, list, {
    onDelete: (idx) => {
      const target = list[idx];
      const real = pl.songs.findIndex((s) => s.id === target.id && s.source === target.source);
      if (real >= 0) pl.songs.splice(real, 1);
      savePersist();
      openPlaylist(id, true);
    },
  });
  bindSort(els.pdList, () => openPlaylist(id, true));
  fillDurations(list, els.pdList);
  renderSidebarPlaylists();
}

/* ---- 侧边栏歌单树 ---- */
function renderSidebarPlaylists() {
  const box = els.navSubPlaylists;
  if (!box) return;
  box.innerHTML = state.playlists
    .map((p) => `<button class="nav-sub-item ${p.id === currentPlaylistId && currentView === 'playlists' ? 'active' : ''}" data-pid="${esc(p.id)}" title="${esc(p.name)}">${esc(p.name)}</button>`)
    .join('');
  box.querySelectorAll('.nav-sub-item').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      switchView('playlists');
      openPlaylist(b.dataset.pid);
      setNavPlaylistsOpen(true);
    })
  );
  updatePlaylistCover();
}
function setNavPlaylistsOpen(open) {
  if (!els.navSubPlaylists || !els.navGroupPlaylists) return;
  els.navSubPlaylists.hidden = !open;
  els.navGroupPlaylists.classList.toggle('open', open);
}

function detectSourceFromInput(input) {
  const s = String(input || '');
  if (/y\.qq\.com|qq\.com\/n\/ryqq|tencent/i.test(s)) return 'tencent';
  if (/kuwo\.cn/i.test(s)) return 'kuwo';
  if (/kugou\.com/i.test(s)) return 'kugou';
  if (/music\.163\.com|163cn\.tv|netease/i.test(s)) return 'netease';
  if (/migu/i.test(s)) return 'migu';
  return state.source;
}
function extractPlaylistId(input, source) {
  const s = String(input || '').trim();
  let m;
  m = s.match(/[?&]id=([\w]+)/) || s.match(/disstid=(\d+)/) || s.match(/playlist\D*(\d+)/) || s.match(/^(\d+)$/);
  if (m) return m[1];
  return s;
}

async function importPlaylist() {
  const input = await askText({
    title: '导入歌单',
    desc: '粘贴歌单链接或 ID（支持网易云 / QQ音乐 / 酷我等），例如 https://music.163.com/playlist?id=123456789',
    placeholder: '链接或歌单 ID',
    okText: '解析',
  });
  if (!input) return;
  const source = detectSourceFromInput(input);
  const id = extractPlaylistId(input, source);
  if (!id) { toast('无法识别歌单 ID', 'error'); return; }
  toast('正在解析歌单…', 'info');
  try {
    const res = await fetchJSON(`/api/playlist?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}`);
    const songs = (res.data || []).map((s) => ({ ...s, source: s.source || source }));
    if (!songs.length) { toast('该歌单为空或解析失败（可能为私密歌单/受版权限制）', 'error'); return; }
    const name = await askText({
      title: '保存歌单',
      desc: `共 ${songs.length} 首，给歌单起个名字`,
      value: `${sourceLabel(source)}歌单 ${songs.length} 首`,
      okText: '保存',
    });
    if (name === null) return;
    const pl = { id: 'pl_' + Date.now(), name: (name || '').trim() || '导入歌单', songs };
    const lastWithPic = [...songs].reverse().find((x) => x.pic);
    if (lastWithPic) state.lastPlaylistCover = lastWithPic.pic;
    state.playlists.unshift(pl);
    savePersist();
    renderPlaylists();
    toast(`已导入 ${songs.length} 首到歌单「${pl.name}」`, 'success');
  } catch (e) {
    toast('导入失败：' + e.message, 'error');
  }
}

/* ---------------- 添加到歌单 (选择器弹窗, 支持单曲/批量) ---------------- */
let pickerSongs = [];

function openAddToPlaylist(song) {
  pickerSongs = song ? [song] : [];
  renderPickerList();
  els.pickerNewName.value = '';
  updatePickerSub();
  els.pickerModal.hidden = false;
  setTimeout(() => els.pickerNewName.focus(), 30);
}

/** 批量添加到歌单 */
function openAddManyToPlaylist(songs) {
  const list = (songs || []).filter(Boolean);
  if (!list.length) { toast('没有可添加的歌曲', 'info'); return; }
  pickerSongs = list;
  renderPickerList();
  els.pickerNewName.value = '';
  updatePickerSub();
  els.pickerModal.hidden = false;
  setTimeout(() => els.pickerNewName.focus(), 30);
}

function updatePickerSub() {
  const el = $('#picker-sub');
  if (!el) return;
  const n = (pickerSongs || []).length;
  if (n > 1) {
    const first = pickerSongs[0];
    const label = first && first.album ? `《${first.album}》` : '';
    el.textContent = `将批量添加 ${n} 首${label ? '（来自 ' + label + '）' : ''}到所选歌单，已存在的会自动跳过`;
    el.hidden = false;
  } else {
    el.hidden = true;
  }
}

function renderPickerList() {
  const list = state.playlists;
  els.pickerList.innerHTML = list.length
    ? list
        .map(
          (p) =>
            `<button class="picker-item" data-pid="${esc(p.id)}"><span>${esc(p.name)}</span><em>${p.songs.length} 首</em></button>`
        )
        .join('')
    : '<p class="picker-empty">还没有歌单，在下方新建一个吧</p>';

  els.pickerList.querySelectorAll('.picker-item').forEach((b) =>
    b.addEventListener('click', () => addToPlaylistById(b.dataset.pid))
  );
}

function addToPlaylistById(pid, createdName) {
  const pl = playlistById(pid);
  const songs = pickerSongs || [];
  if (!pl || !songs.length) return;

  let added = 0;
  let skipped = 0;
  songs.forEach((song) => {
    if (!song) return;
    if (pl.songs.some((s) => s.id === song.id && s.source === song.source)) { skipped++; return; }
    pl.songs.push(song);
    added++;
    if (song.pic) state.lastPlaylistCover = song.pic;
  });

  if (added === 0) {
    toast(songs.length > 1 ? '这些歌曲都已在歌单中' : '该歌曲已在歌单中', 'info');
  } else {
    savePersist();
    const msg = songs.length > 1
      ? `已添加 ${added} 首到「${pl.name}」${skipped ? `（${skipped} 首已存在）` : ''}`
      : `已添加到「${pl.name}」`;
    toast(msg, 'success');
  }

  els.pickerModal.hidden = true;
  if (currentView === 'playlists') {
    if (currentPlaylistId) openPlaylist(currentPlaylistId, true);
    else renderPlaylists();
  }
  renderSidebarPlaylists();
}

els.pickerClose.addEventListener('click', () => { els.pickerModal.hidden = true; });
els.pickerModal.addEventListener('click', (e) => {
  if (e.target === els.pickerModal) els.pickerModal.hidden = true;
});
els.pickerCreate.addEventListener('click', () => {
  const name = els.pickerNewName.value.trim();
  if (!name) { toast('请输入歌单名称', 'error'); els.pickerNewName.focus(); return; }
  const pl = { id: 'pl_' + Date.now(), name, songs: [] };
  state.playlists.unshift(pl);
  savePersist();
  addToPlaylistById(pl.id);
});
els.pickerNewName.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') els.pickerCreate.click();
});

/* ---- 本地音乐 (仅当前会话有效, 刷新后需重新添加) ---- */
const localFiles = new Map();

/* 本地音频元数据解析已拆分至 js/audio-meta.js (window.parseAudioMeta) */

function addLocalMusic(targetId) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'audio/*';
  input.multiple = true;
  input.onchange = async () => {
    const files = [...input.files];
    if (!files.length) return;
    const songs = files.map((f) => {
      const key = 'lf_' + Math.random().toString(36).slice(2) + Date.now();
      localFiles.set(key, f);
      if (window.LocalDB) window.LocalDB.put(key, f).catch(() => {});
      return {
        id: 'local_' + key,
        source: 'local',
        name: f.name.replace(/\.[^.]+$/, ''),
        artist: '本地音乐',
        album: '',
        pic: '',
        localKey: key,
      };
    });
    let pl = targetId ? playlistById(targetId) : null;
    if (!pl) {
      const name = await askText({ title: '新建歌单', desc: '为本地音乐新建一个歌单', value: '本地音乐', okText: '创建' });
      if (name === null) return;
      pl = { id: 'pl_' + Date.now(), name: (name || '').trim() || '本地音乐', songs: [] };
      state.playlists.unshift(pl);
    }
    pl.songs.push(...songs);
    savePersist();
    if (targetId && currentView === 'playlists') openPlaylist(pl.id);
    else renderPlaylists();
    toast(`已添加 ${songs.length} 首本地音乐，正在读取歌曲信息…`, 'info');

    // 异步解析元数据 (歌名/歌手/专辑/封面/歌词)
    (async () => {
      for (const song of songs) {
        try {
          const meta = await parseAudioMeta(localFiles.get(song.localKey));
          if (!meta) continue;
          if (meta.title) song.name = meta.title;
          if (meta.artist) song.artist = meta.artist;
          if (meta.album) song.album = meta.album;
          if (meta.picture && meta.picture.length > 0) {
            song.pic = URL.createObjectURL(new Blob([meta.picture], { type: meta.pictureMime || 'image/jpeg' }));
          }
          if (meta.lyrics) song.lyricsText = meta.lyrics;
        } catch (e) { /* 单个文件解析失败忽略 */ }
      }
      if (currentView === 'playlists') {
        if (currentPlaylistId) openPlaylist(currentPlaylistId);
        else renderPlaylists();
      }
      toast('本地音乐歌曲信息已读取', 'success');
    })();
  };
  input.click();
}

if (els.pdSearch) {
  const pdClear = $('#pd-search-clear');
  const syncPdClear = () => { if (pdClear) pdClear.hidden = !els.pdSearch.value; };
  els.pdSearch.addEventListener('input', () => {
    pdFilter = els.pdSearch.value;
    syncPdClear();
    if (currentPlaylistId) openPlaylist(currentPlaylistId, true);
  });
  els.pdSearch.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      els.pdSearch.value = '';
      pdFilter = '';
      syncPdClear();
      if (currentPlaylistId) openPlaylist(currentPlaylistId, true);
    }
  });
  if (pdClear) {
    pdClear.addEventListener('click', () => {
      els.pdSearch.value = '';
      pdFilter = '';
      pdClear.hidden = true;
      if (currentPlaylistId) openPlaylist(currentPlaylistId, true);
      els.pdSearch.focus();
    });
  }
}

els.btnNewPlaylist.addEventListener('click', createPlaylist);
els.btnAddLocal.addEventListener('click', () => addLocalMusic(null));
els.btnImportPlaylist.addEventListener('click', importPlaylist);
els.pdAddLocal.addEventListener('click', () => addLocalMusic(currentPlaylistId));
els.pdBack.addEventListener('click', renderPlaylists);
els.pdPlayall.addEventListener('click', () => {
  const pl = playlistById(currentPlaylistId);
  if (!pl || !pl.songs.length) { toast('歌单还没有歌曲', 'info'); return; }
  playFromList(pl.songs, 0);
});
els.pdDelete.addEventListener('click', () => {
  if (currentPlaylistId) deletePlaylist(currentPlaylistId);
});

/* ============================================================
   歌词
   ============================================================ */
function parseLrc(lrc) {
  if (!lrc) return [];
  const lines = lrc.split('\n');
  const result = [];
  const timeRe = /\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
  for (const line of lines) {
    const times = [...line.matchAll(timeRe)];
    if (!times.length) continue;
    const text = line.replace(timeRe, '').trim();
    if (!text) continue;
    for (const t of times) {
      const min = parseInt(t[1], 10);
      const sec = parseInt(t[2], 10);
      const ms = t[3] ? parseInt(t[3].padEnd(3, '0'), 10) : 0;
      result.push({ time: min * 60 + sec + ms / 1000, text });
    }
  }
  result.sort((a, b) => a.time - b.time);
  return result;
}

async function loadLyrics(song) {
  state.lyrics = null;
  state.currentLyric = -1;
  if (song.source === 'local') {
    const txt = song.lyricsText || '';
    if (txt) {
      const parsed = parseLrc(txt);
      if (parsed.length) { state.lyrics = parsed; renderLyrics(parsed); }
      else {
        const lines = txt.split('\n').map((s) => s.trim()).filter(Boolean);
        const html = lines.length ? lines.map((t) => `<p class="l-line">${esc(t)}</p>`).join('') : '<p class="l-line">暂无歌词</p>';
        els.lyricsLines.innerHTML = html;
        els.loLines.innerHTML = html;
        state.lyrics = [];
      }
    } else { state.lyrics = []; renderLyrics([]); }
    return;
  }
  els.lyricsLines.innerHTML = '<p class="l-line">歌词加载中…</p>';
  els.loLines.innerHTML = '<p class="l-line">歌词加载中…</p>';
  try {
    const res = await fetchJSON(`/api/lyric?source=${encodeURIComponent(song.source)}&id=${encodeURIComponent(song.lyric_id || song.id)}`);
    const lrc = (res.data && (res.data.lyric || res.data)) || '';
    state.lyrics = parseLrc(lrc);
    renderLyrics(state.lyrics);
  } catch (e) {
    state.lyrics = [];
    renderLyrics([]);
  }
}

function renderLyrics(lyrics) {
  if (!lyrics || !lyrics.length) {
    els.lyricsLines.innerHTML = '<p class="l-line">暂无歌词</p>';
    els.loLines.innerHTML = '<p class="l-line">暂无歌词</p>';
    return;
  }
  els.lyricsLines.innerHTML = lyrics.map((l, i) => `<p class="l-line" data-i="${i}">${esc(l.text)}</p>`).join('');
  els.loLines.innerHTML = lyrics.map((l, i) => `<p class="l-line" data-i="${i}">${esc(l.text)}</p>`).join('');
  $$('.l-line', els.lyricsLines).forEach((el) => el.addEventListener('click', () => {
    const i = parseInt(el.dataset.i, 10);
    if (state.lyrics[i]) audio.currentTime = state.lyrics[i].time;
  }));
}

function syncLyrics(time, force) {
  if (!state.lyrics || !state.lyrics.length) return;
  let idx = -1;
  for (let i = 0; i < state.lyrics.length; i++) {
    if (time >= state.lyrics[i].time) idx = i;
    else break;
  }
  if (idx === state.currentLyric && !force) return;
  state.currentLyric = idx;
  highlightLyric(els.lyricsLines, idx, force);
  highlightLyric(els.loLines, idx, force);
}
function highlightLyric(container, idx, immediate) {
  const lines = $$('.l-line', container);
  lines.forEach((l, i) => l.classList.toggle('active', i === idx));
  if (idx < 0 || !lines[idx]) return;
  const scrollParent = container.closest('.lyrics-scroll, .lo-scroll');
  if (!scrollParent) return;
  const line = lines[idx];
  const lr = line.getBoundingClientRect();
  const pr = scrollParent.getBoundingClientRect();
  const delta = lr.top + lr.height / 2 - (pr.top + pr.height / 2);
  scrollParent.scrollTo({ top: scrollParent.scrollTop + delta, behavior: immediate ? 'auto' : 'smooth' });
}

/** 打开歌词面板/全屏时, 立即定位到当前播放句 */
function focusCurrentLyric() {
  requestAnimationFrame(() => {
    // 强制重算并立即滚动 (无平滑动画, 避免"生硬地从头滚")
    syncLyrics(audio.currentTime, true);
    // 若歌词尚未渲染当前句, 兜底再定位一次
    const wrap = els.paneLyrics && !els.paneLyrics.hidden ? els.lyricsLines : els.loLines;
    const active = wrap && $('.l-line.active', wrap);
    if (active) {
      const sp = active.closest('.lyrics-scroll, .lo-scroll');
      if (sp) {
        const lr = active.getBoundingClientRect();
        const pr = sp.getBoundingClientRect();
        sp.scrollTop += lr.top + lr.height / 2 - (pr.top + pr.height / 2);
      }
    }
  });
}

/* ============================================================
   右侧面板
   ============================================================ */
function openPanel(pane) {
  els.rightPanel.hidden = false;
  $$('.ptab').forEach((t) => t.classList.toggle('active', t.dataset.ptab === pane));
  els.paneLyrics.hidden = pane !== 'lyrics';
  els.paneQueue.hidden = pane !== 'queue';
  if (pane === 'queue') renderQueue();
  if (pane === 'lyrics') focusCurrentLyric();
}
els.btnLyrics.addEventListener('click', () => {
  if (!els.rightPanel.hidden && !els.paneLyrics.hidden) { els.rightPanel.hidden = true; return; }
  openPanel('lyrics');
});
els.btnQueue.addEventListener('click', () => {
  if (!els.rightPanel.hidden && !els.paneQueue.hidden) { els.rightPanel.hidden = true; return; }
  openPanel('queue');
});
els.panelClose.addEventListener('click', () => { els.rightPanel.hidden = true; });
$$('.ptab').forEach((t) => t.addEventListener('click', () => openPanel(t.dataset.ptab)));

function renderQueue() {
  els.queueCount.textContent = state.queue.length;
  els.queueEmpty.hidden = state.queue.length > 0;
  els.queueList.innerHTML = state.queue.map((s, i) => songRow(s, i, {
    checkbox: true,
    checked: queueSelected.has(i),
    deletable: true,
  })).join('');
  bindSongList(els.queueList, state.queue, { onDelete: (idx) => removeFromQueue([idx]) });
  $$('.song-item .q-check', els.queueList).forEach((cb) => {
    cb.addEventListener('change', () => {
      const idx = parseInt(cb.dataset.idx, 10);
      if (cb.checked) queueSelected.add(idx); else queueSelected.delete(idx);
      updateQueueSelectAll();
    });
  });
  updateQueueSelectAll();
}

function updateQueueSelectAll() {
  if (!els.queueSelectAll) return;
  els.queueSelectAll.checked = state.queue.length > 0 && queueSelected.size === state.queue.length;
}

/** 从队列删除若干下标 (保持当前播放状态合理) */
function removeFromQueue(indexes) {
  const set = new Set(indexes);
  if (set.size === 0) return;
  const wasPlaying = state.playing;
  const currentSong = state.queue[state.currentIndex];
  const currentRemoved = set.has(state.currentIndex);
  // 记录删除后当前歌曲的新下标
  let newIndex = state.currentIndex;
  const kept = [];
  for (let i = 0; i < state.queue.length; i++) {
    if (set.has(i)) {
      if (i < state.currentIndex) newIndex--;
    } else {
      kept.push(state.queue[i]);
    }
  }
  state.queue = kept;
  queueSelected.clear();
  if (state.queue.length === 0) {
    state.currentIndex = -1;
    state.playing = false;
    audio.pause();
    audio.removeAttribute('src');
    setPlayerVisible(false);
  } else if (currentRemoved) {
    newIndex = Math.min(Math.max(newIndex, 0), state.queue.length - 1);
    state.currentIndex = newIndex;
    loadAndPlay(state.queue[newIndex]);
  } else {
    state.currentIndex = newIndex;
  }
  renderQueue();
  if (wasPlaying && state.queue.length && !currentRemoved) updatePlayIcon();
}

els.queueSelectAll.addEventListener('change', () => {
  if (els.queueSelectAll.checked) queueSelected = new Set(state.queue.map((_, i) => i));
  else queueSelected.clear();
  renderQueue();
});
els.queueDelSelected.addEventListener('click', () => {
  if (queueSelected.size === 0) { toast('请先勾选要删除的歌曲', 'info'); return; }
  removeFromQueue([...queueSelected]);
  toast('已删除选中歌曲', 'success');
});
els.queueClearAll.addEventListener('click', () => {
  if (!state.queue.length) return;
  state.queue = [];
  state.currentIndex = -1;
  state.playing = false;
  queueSelected.clear();
  audio.pause();
  audio.removeAttribute('src');
  setPlayerVisible(false);
  renderQueue();
  toast('已清空播放队列', 'info');
});

/* ============================================================
   歌词全屏
   ============================================================ */
$('#pb-cover').addEventListener('click', () => {
  els.lyricsOverlay.hidden = false;
  // 立即定位到当前播放句
  requestAnimationFrame(() => syncLyrics(audio.currentTime, true));
});
els.loClose.addEventListener('click', () => { els.lyricsOverlay.hidden = true; });

/* ============================================================
   下载
   ============================================================ */
function openDownloadModal(song) {
  if (song.source === 'local') { downloadLocal(song); return; }
  downloadTarget = song;
  selectedQuality = state.dl.br || 999;
  els.dlCover.src = song.pic || '';
  els.dlName.textContent = song.name;
  els.dlArtist.textContent = song.artist || '未知歌手';
  renderQualityList();
  els.downloadModal.hidden = false;
  // 异步实测可用音质, 完成后重绘(不可用档位置灰)
  detectMaxBr(song).then((br) => {
    song._maxBr = br;
    if (downloadTarget === song && !els.downloadModal.hidden) renderQualityList();
  });
}

function downloadLocal(song) {
  const file = localFiles.get(song.localKey);
  if (!file) { toast('本地文件已失效，请重新添加', 'error'); return; }
  saveBlob(file, file.name);
  toast('已保存：' + file.name, 'success');
}
els.downloadModalClose.addEventListener('click', () => { els.downloadModal.hidden = true; });
els.downloadModal.addEventListener('click', (e) => { if (e.target === els.downloadModal) els.downloadModal.hidden = true; });

const QUALITIES = [
  { br: 999, label: 'Hi-Res 无损', desc: '最高可用音质', badge: '推荐' },
  { br: 740, label: '无损 FLAC', desc: 'CD 级无损' },
  { br: 320, label: '超高品质 320K', desc: 'MP3 · 高保真' },
  { br: 192, label: '高品质 192K', desc: 'MP3 · 均衡' },
  { br: 128, label: '标准 128K', desc: 'MP3 · 体积小' },
];

function renderQualityList() {
  const max = downloadTarget ? downloadTarget._maxBr : undefined;
  const known = typeof max === 'number';
  const allowed = (br) => (known ? br <= max : true);

  els.qualityList.innerHTML = QUALITIES.map((q) => {
    const ok = allowed(q.br);
    return `
    <button class="quality-opt ${q.br >= 740 ? 'flac' : ''} ${selectedQuality === q.br ? 'selected' : ''} ${ok ? '' : 'disabled'}"
      data-br="${q.br}" ${ok ? '' : 'disabled'} title="${ok ? q.label : '该歌曲实测不支持此音质'}">
      ${q.badge ? `<span class="q-badge">${q.badge}</span>` : ''}
      <div class="q-name">${q.label}</div>
      <div class="q-desc">${ok ? q.desc : '该歌曲不支持'}</div>
    </button>`;
  }).join('');

  // 若当前选中档位不可用, 自动切到最高可用档
  if (known) {
    const pick = QUALITIES.find((q) => q.br <= max);
    if (pick && !QUALITIES.some((q) => q.br === selectedQuality && q.br <= max)) {
      selectedQuality = pick.br;
      $$('.quality-opt', els.qualityList).forEach((o) =>
        o.classList.toggle('selected', parseInt(o.dataset.br, 10) === selectedQuality)
      );
    }
  }

  // 提示文案
  if (els.dlHint) {
    if (!known) els.dlHint.textContent = '正在检测该歌曲可用的最高音质…';
    else if (max === 0) els.dlHint.textContent = '未能解析该歌曲音频（可能受版权限制），下载可能失败';
    else {
      const label = max >= 999 ? 'Hi-Res / FLAC 无损' : `${max}K`;
      els.dlHint.textContent = `实测最高可用音质：${label}，更高档位已置灰`;
    }
  }

  $$('.quality-opt:not([disabled])', els.qualityList).forEach((opt) =>
    opt.addEventListener('click', () => {
      selectedQuality = parseInt(opt.dataset.br, 10);
      $$('.quality-opt', els.qualityList).forEach((o) => o.classList.toggle('selected', o === opt));
    })
  );
}

/** 实测该歌曲可用的最高音质档位 (999/320/128, 0=不可用) */
async function detectMaxBr(song) {
  const r = await probeQuality(song);
  if (!r) return 0;
  return actualBrFromMeta(r) || r.br || 0;
}

function parseFilename(cd) {
  if (!cd) return '';
  const m = cd.match(/filename\*=UTF-8''([^;]+)/i);
  if (m) { try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; } }
  const m2 = cd.match(/filename="?([^";]+)"?/i);
  return m2 ? m2[1] : '';
}

function buildDownloadUrl(song, br) {
  const p = new URLSearchParams({
    source: song.source, id: song.id, br: String(br),
    name: song.name, artist: song.artist || '', album: song.album || '',
    lyric: state.dl.lyric || '1',
    namefmt: state.dl.namefmt || 'artist-name',
    duration: song.duration ? String(song.duration) : '',
  });
  if (song.source === 'tencent') p.set('pic_url', song.pic_url || '');
  else p.set('pic_id', song.pic_id || '');
  return '/api/download?' + p.toString();
}

const DL_CONCURRENCY = 2; // 同时下载数上限
const downloadQueue = [];
let activeDownloads = 0;

function startDownload(song, br, opts = {}) {
  const silent = !!opts.silent || !!opts.batch;

  // 去重: 同一首歌同一音质已在下载中则忽略
  const dup = state.downloads.find(
    (d) => (d.status === 'running' || d.status === 'queued') && d.name === song.name && d.artist === (song.artist || '未知歌手') && d.ext === (br >= 740 ? 'flac' : 'mp3')
  );
  if (dup) {
    if (!silent) toast('该歌曲已在下载队列中', 'info');
    return false;
  }

  // 已下载过: 给出提示, 由用户决定是否重新下载 (批量下载时跳过询问)
  const done = state.downloads.find(
    (d) => d.status === 'done' && d.name === song.name && d.artist === (song.artist || '未知歌手')
  );
  if (done && !opts.batch) {
    const ok = confirm(`「${song.name}」已下载过（${done.quality || ''}${done.filename ? '：' + done.filename : ''}），是否重新下载？`);
    if (!ok) return false;
  }

  const task = {
    id: Date.now() + Math.random(),
    name: song.name,
    artist: song.artist || '未知歌手',
    quality: (QUALITIES.find((q) => q.br === br) || QUALITIES[0]).label,
    ext: br >= 740 ? 'flac' : 'mp3',
    status: 'queued',
    progress: 0,
    size: 0,
    filename: '',
    pic: song.pic,
    time: Date.now(),
    batch: !!opts.batch,
    _song: song,
    _br: br,
  };
  state.downloads.unshift(task);
  downloadQueue.push(task);
  savePersist();
  updateDownloadBadge();
  renderDownloads();
  pumpDownloads();
  return true;
}

/** 批量下载 (专辑/歌单): 按设置里的下载音质整批入队 */
function downloadMany(songs, title = '专辑') {
  const list = (songs || []).filter((s) => s && s.source !== 'local');
  if (!list.length) { toast('没有可下载的歌曲', 'info'); return; }
  const br = state.dl.br || 999;
  const label = (QUALITIES.find((q) => q.br === br) || QUALITIES[0]).label;
  const ok = confirm(`将按「${label}」下载${title}共 ${list.length} 首歌曲，是否继续？`);
  if (!ok) return;
  let n = 0;
  list.forEach((song) => { if (startDownload(song, br, { batch: true })) n++; });
  if (n) {
    toast(`已加入下载队列 ${n} 首，可在「下载管理」查看进度`, 'success');
  } else {
    toast('这些歌曲都已在下载队列中', 'info');
  }
}

/** 批量加入播放队列: mode = 'end' 追加到末尾 / 'next' 插到当前之后 */
function addManyToQueue(songs, mode = 'end') {
  const list = (songs || []).filter(Boolean);
  if (!list.length) { toast('没有可添加的歌曲', 'info'); return; }
  if (mode === 'next') {
    const at = state.currentIndex >= 0 ? state.currentIndex + 1 : state.queue.length;
    state.queue.splice(at, 0, ...list);
    toast(`已将 ${list.length} 首插入到下一曲播放`, 'success');
  } else {
    state.queue.push(...list);
    toast(`已将 ${list.length} 首加入播放队列`, 'success');
  }
  renderQueue();
}

function pumpDownloads() {
  while (activeDownloads < DL_CONCURRENCY && downloadQueue.length) {
    const task = downloadQueue.shift();
    activeDownloads++;
    processDownload(task).finally(() => {
      activeDownloads--;
      pumpDownloads();
    });
  }
}

async function processDownload(task) {
  task.status = 'running';
  renderDownloads();
  const song = task._song;
  const br = task._br;
  try {
    const res = await fetch(buildDownloadUrl(song, br));
    if (!res.ok) {
      let msg = '下载失败';
      try { msg = (await res.json()).error || msg; } catch (e) {}
      throw new Error(msg);
    }
    const total = parseInt(res.headers.get('Content-Length') || '0', 10);
    task.filename = parseFilename(res.headers.get('Content-Disposition')) ||
      `${state.dl.namefmt === 'name-artist' ? song.name + '-' + (song.artist || '') : (song.artist || '') + '-' + song.name}.${task.ext}`;
    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
      if (total) {
        task.progress = Math.round((received / total) * 100);
        renderDownloads();
      }
    }
    const blob = new Blob(chunks, { type: res.headers.get('Content-Type') || 'application/octet-stream' });
    await saveBlob(blob, task.filename);
    task.status = 'done';
    task.progress = 100;
    task.size = received;
    delete task._song;
    delete task._br;
    if (!task.batch) toast(`已下载：${task.filename}`, 'success');
  } catch (e) {
    task.status = 'error';
    task.error = e.message;
    toast('下载失败：' + e.message, 'error');
  }
  delete task._song;
  delete task._br;
  savePersist();
  updateDownloadBadge();
  renderDownloads();
}

function saveBlob(blob, filename) {
  return saveBlobToDir(blob, filename).catch(() => {});
}

/** 若已选择下载目录则写入该目录, 否则退回浏览器默认下载 */
async function saveBlobToDir(blob, filename) {
  if (downloadDirHandle) {
    try {
      const fh = await downloadDirHandle.getFileHandle(filename, { create: true });
      const w = await fh.createWritable();
      await w.write(blob);
      await w.close();
      return;
    } catch (e) {
      toast('写入所选目录失败，已改用浏览器默认下载', 'info');
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/* 下载目录选择 (File System Access API) */
async function pickDownloadDir() {
  if (!window.showDirectoryPicker) {
    toast('当前浏览器不支持选择目录，请使用 Chrome / Edge', 'error');
    return;
  }
  try {
    const dir = await window.showDirectoryPicker();
    downloadDirHandle = dir;
    updateDirHint();
    toast(`下载目录已设为「${dir.name}」`, 'success');
  } catch (e) {
    /* 用户取消, 忽略 */
  }
}
function updateDirHint() {
  if (!els.dlDirHint) return;
  els.dlDirHint.classList.toggle('ok', !!downloadDirHandle);
  if (downloadDirHandle) {
    els.dlDirHint.textContent = `✅ 当前目录：${downloadDirHandle.name}（浏览器出于安全不显示完整路径，文件将保存到该文件夹）`;
  } else if (!window.showDirectoryPicker) {
    els.dlDirHint.textContent = '当前浏览器不支持选择目录，请使用 Chrome / Edge 浏览器';
  } else {
    els.dlDirHint.textContent = '选择一个文件夹，下载将直接保存到该目录（需 Chrome / Edge 浏览器支持）';
  }
}
els.btnPickDir.addEventListener('click', pickDownloadDir);

els.downloadConfirm.addEventListener('click', () => {
  if (!downloadTarget) return;
  els.downloadModal.hidden = true;
  startDownload(downloadTarget, selectedQuality);
});
els.btnDownload.addEventListener('click', () => {
  const song = state.queue[state.currentIndex];
  if (song) openDownloadModal(song);
});

function updateDownloadBadge() {
  const running = state.downloads.filter((d) => d.status === 'running' || d.status === 'queued').length;
  els.navDownloadBadge.hidden = running === 0;
  els.navDownloadBadge.textContent = running;
}

function fmtSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}

function renderDownloads() {
  const running = state.downloads.filter((d) => d.status === 'running' || d.status === 'queued');
  const done = state.downloads.filter((d) => d.status === 'done' || d.status === 'error');
  const list = state.currentTab === 'running' ? running : done;
  $('#d-running-count').textContent = running.length;
  $('#d-done-count').textContent = done.length;
  els.downloadEmpty.hidden = list.length > 0;
  els.downloadList.innerHTML = list.map((d) => {
    const isQueued = d.status === 'queued';
    const isRunning = d.status === 'running';
    const icon = isQueued ? '⋯' : (isRunning ? '<span style="color:var(--accent)">↓</span>' : (d.status === 'done' ? '✓' : '✕'));
    const statusText = isQueued ? '排队中' : (isRunning ? d.progress + '%' : (d.status === 'done' ? fmtSize(d.size) : '失败'));
    const bar = (isRunning || isQueued) ? `<div class="dl-progress-wrap"><div class="dl-progress-fill" style="width:${isRunning ? d.progress : 0}%"></div></div>` : '';
    return `
    <div class="song-item dl-item">
      <div class="idx">${icon}</div>
      <img class="s-cover" src="${esc(d.pic)}" onerror="this.style.visibility='hidden'" alt="" />
      <div class="s-main">
        <div class="s-name">${esc(d.name)}</div>
        <div class="s-artist">${esc(d.artist)} · ${esc(d.quality)}</div>
        ${bar}
      </div>
      <div class="s-album">${d.status === 'done' ? esc(d.filename) : esc(d.error || '')}</div>
      <span class="s-status">${statusText}</span>
      <div class="s-actions"></div>
    </div>`;
  }).join('');
}
$$('.dtab').forEach((t) => t.addEventListener('click', () => {
  state.currentTab = t.dataset.tab;
  $$('.dtab').forEach((x) => x.classList.toggle('active', x === t));
  renderDownloads();
}));

/* ============================================================
   最近播放
   ============================================================ */
let recentClickTimer = null;
function renderRecent() {
  els.recentSection.hidden = state.recent.length === 0;
  applySort(els.recentList, state.recent);
  els.recentList.innerHTML = (state.recent.length ? listHead(els.recentList) : '') + state.recent.map((s, i) => songRow(s, i, { deletable: true })).join('');
  // 单击看详情 / 双击播放, 其余操作(收藏·下载·添加·更多·删除)统一由 bindSongList 处理
  bindSongList(els.recentList, state.recent, {
    detailOnClick: true,
    onDelete: (idx) => { state.recent.splice(idx, 1); savePersist(); renderRecent(); },
  });
  bindSort(els.recentList, () => renderRecent());
  fillDurations(state.recent, els.recentList);
}
els.clearRecent.addEventListener('click', () => { state.recent = []; savePersist(); renderRecent(); });

/* ============================================================
   歌曲详情弹窗
   ============================================================ */
let detailTarget = null;
function showSongDetail(song) {
  if (!song) return;
  detailTarget = song;
  els.dtCover.src = song.pic || '';
  els.dtName.textContent = song.name;
  els.dtArtist.textContent = song.artist || '未知歌手';
  els.dtAlbum.textContent = song.album || '未知专辑';
  const dtReal = song.actualSource && song.actualSource !== song.source ? sourceLabel(song.actualSource) : '';
  els.dtSource.textContent = dtReal
    ? `${sourceLabel(song.source)} → 实际 ${dtReal}`
    : sourceLabel(song.source);
  els.dtQuality.textContent = song.source === 'local' ? '本地文件' : qualityLabel(state.playBr);
  els.dtFav.textContent = isFav(song) ? '取消收藏' : '收藏';
  els.detailModal.hidden = false;
}
els.detailClose.addEventListener('click', () => { els.detailModal.hidden = true; });
els.detailModal.addEventListener('click', (e) => { if (e.target === els.detailModal) els.detailModal.hidden = true; });
els.dtAdd.addEventListener('click', () => {
  if (!detailTarget) return;
  els.detailModal.hidden = true;
  openAddToPlaylist(detailTarget);
});
els.dtPlay.addEventListener('click', () => {
  if (!detailTarget) return;
  els.detailModal.hidden = true;
  const idx = state.queue.findIndex((s) => s.id === detailTarget.id && s.source === detailTarget.source);
  if (idx >= 0) { state.currentIndex = idx; loadAndPlay(state.queue[idx]); renderQueue(); }
  else playFromList([detailTarget], 0);
});
els.dtDownload.addEventListener('click', () => {
  if (!detailTarget) return;
  els.detailModal.hidden = true;
  openDownloadModal(detailTarget);
});
els.dtFav.addEventListener('click', () => {
  if (!detailTarget) return;
  toggleFav(detailTarget);
  els.dtFav.textContent = isFav(detailTarget) ? '取消收藏' : '收藏';
});

/* ============================================================
   主题: 界面风格(皮肤) × 明暗模式
   - 明暗由左下角皮肤按钮切换, 风格由设置页选择
   ============================================================ */
const SKIN_FILES = {
  bamboo: 'css/skin-bamboo.css',
  sunset: 'css/skin-sunset.css',
};

function applyTheme() {
  document.documentElement.dataset.theme = state.theme;
  document.documentElement.dataset.skin = state.skin;
  applySkin();
  const sel = $('#setting-skin');
  if (sel && sel.value !== state.skin) sel.value = state.skin;
  if (window.refreshSelects) window.refreshSelects();
}

/** 按需加载皮肤样式; 默认(极光)不加载任何额外文件 */
function applySkin() {
  const ID = 'skin-css';
  const href = SKIN_FILES[state.skin] || null;
  let link = document.getElementById(ID);
  if (!href) {
    if (link) link.remove();
    return;
  }
  if (!link) {
    link = document.createElement('link');
    link.id = ID;
    link.rel = 'stylesheet';
    document.head.appendChild(link);
  }
  if (link.getAttribute('href') !== href) link.setAttribute('href', href);
}

els.themeToggle.addEventListener('click', () => {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  applyTheme();
  savePersist();
});
$('#setting-skin').addEventListener('change', (e) => {
  state.skin = e.target.value;
  applyTheme();
  savePersist();
});
$('#setting-play-br').addEventListener('change', (e) => {
  state.playBr = parseInt(e.target.value, 10);
  savePersist();
  updateQualityBadge();
  const song = state.queue[state.currentIndex];
  if (song && audio.src) loadAndPlay(song);
});

/* 下载设置绑定 */
function bindDlSettings() {
  els.setDlBr.value = String(state.dl.br);
  els.setDlLyric.value = state.dl.lyric;
  els.setDlName.value = state.dl.namefmt;
  updateDirHint();
}
els.setDlBr.addEventListener('change', (e) => { state.dl.br = parseInt(e.target.value, 10); savePersist(); });
els.setDlLyric.addEventListener('change', (e) => { state.dl.lyric = e.target.value; savePersist(); });
els.setDlName.addEventListener('change', (e) => { state.dl.namefmt = e.target.value; savePersist(); });

/* ============================================================
   播放封面柔光 (不改变整体背景, 仅播放栏封面呼应)
   ============================================================ */
function applyNowPlayingGlow(picUrl) {
  if (!picUrl) { els.pbCover.style.boxShadow = ''; return; }
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 24; canvas.height = 24;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, 24, 24);
      const data = ctx.getImageData(0, 0, 24, 24).data;
      let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < data.length; i += 16) {
        r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
      }
      r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
      els.pbCover.style.boxShadow = `0 0 18px rgba(${r},${g},${b},0.7), var(--shadow)`;
    } catch (e) { els.pbCover.style.boxShadow = ''; }
  };
  img.onerror = () => { els.pbCover.style.boxShadow = ''; };
  img.src = picUrl;
}

/* ============================================================
   初始化
   ============================================================ */
/* ============================================================
   本地音乐库恢复 + 无障碍
   ============================================================ */
async function restoreLocalLibrary() {
  if (!window.LocalDB) return;
  let records = [];
  try { records = await window.LocalDB.all(); } catch (e) { return; }
  records.forEach((r) => { if (r && r.key && r.file) localFiles.set(r.key, r.file); });
  const missing = (s) => s && s.source === 'local' && !localFiles.has(s.localKey);
  state.favs = state.favs.filter((s) => !missing(s));
  state.playlists.forEach((p) => { p.songs = p.songs.filter((s) => !missing(s)); });
  const locals = [];
  state.favs.forEach((s) => { if (s.source === 'local') locals.push(s); });
  state.playlists.forEach((p) => p.songs.forEach((s) => { if (s.source === 'local') locals.push(s); }));
  for (const song of locals) {
    if (song.pic) continue;
    const file = localFiles.get(song.localKey);
    if (!file || !window.parseAudioMeta) continue;
    try {
      const meta = await window.parseAudioMeta(file);
      if (!meta) continue;
      if (meta.picture && meta.picture.length) song.pic = URL.createObjectURL(new Blob([meta.picture], { type: meta.pictureMime || 'image/jpeg' }));
      if (meta.lyrics && !song.lyricsText) song.lyricsText = meta.lyrics;
      if (meta.title) song.name = meta.title;
      if (meta.artist) song.artist = meta.artist;
      if (meta.album) song.album = meta.album;
    } catch (e) { /* ignore */ }
  }
  if (currentView === 'playlists') renderPlaylists();
  if (currentView === 'favorites') renderFavorites();
}

function applyAriaLabels() {
  $$('button[title]').forEach((b) => {
    if (!b.getAttribute('aria-label')) b.setAttribute('aria-label', b.getAttribute('title'));
  });
}

/* ============================================================
   QQ音乐登录态
   ============================================================ */
async function loadQQConfig() {
  try {
    const res = await fetchJSON('/api/config/qq');
    const d = (res && res.data) || {};
    const on = !!d.configured;
    if (els.qqState) {
      els.qqState.textContent = on ? `已登录 ${d.uin || ''}`.trim() : '未配置';
      els.qqState.classList.toggle('on', on);
    }
    if (els.qqStateDesc) {
      els.qqStateDesc.textContent = on
        ? `已配置登录信息（${d.cookieMask || ''}），QQ音乐歌曲可直接播放与下载`
        : '配置登录 Cookie 后，QQ音乐的歌曲可直接播放与下载（会员账号可获取无损）';
    }
    if (els.btnQQClear) els.btnQQClear.hidden = !on;
    if (els.qqInput) {
      els.qqInput.value = '';
      els.qqInput.placeholder = on
        ? '已配置登录信息，如需更换请重新粘贴完整 Cookie'
        : '在此粘贴 Cookie，例如：uin=o0123456789; qm_keyst=...; qqmusic_key=...';
    }
  } catch (e) {
    /* 忽略, 不影响其他设置 */
  }
}

if (els.btnQQEdit) {
  els.btnQQEdit.addEventListener('click', () => {
    els.qqPanel.hidden = !els.qqPanel.hidden;
    if (!els.qqPanel.hidden) setTimeout(() => els.qqInput.focus(), 30);
  });
}
if (els.btnQQCancel) {
  els.btnQQCancel.addEventListener('click', () => { els.qqPanel.hidden = true; });
}
if (els.btnQQSave) {
  els.btnQQSave.addEventListener('click', async () => {
    const cookie = (els.qqInput.value || '').trim();
    if (!cookie) { toast('请先粘贴 Cookie', 'error'); els.qqInput.focus(); return; }
    els.btnQQSave.disabled = true;
    els.btnQQSave.textContent = '保存中…';
    try {
      const res = await fetch('/api/config/qq', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cookie }),
      });
      const j = await res.json();
      if (!res.ok || j.code !== 0) throw new Error(j.error || '保存失败');
      toast(j.message || '已保存 QQ音乐登录信息', 'success');
      els.qqPanel.hidden = true;
      els.qqInput.value = '';
      await loadQQConfig();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      els.btnQQSave.disabled = false;
      els.btnQQSave.textContent = '保存';
    }
  });
}
if (els.btnQQClear) {
  els.btnQQClear.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: '清除 QQ音乐登录信息',
      desc: '清除后将无法直接播放 QQ音乐的歌曲，只能走跨源匹配。确定清除？',
      okText: '清除',
      danger: true,
    });
    if (!ok) return;
    try {
      await fetch('/api/config/qq', { method: 'DELETE' });
      toast('已清除 QQ音乐登录信息', 'info');
      els.qqPanel.hidden = true;
      await loadQQConfig();
    } catch (e) {
      toast('清除失败：' + e.message, 'error');
    }
  });
}

/* ---------------- 桌面端自定义标题栏 ---------------- */
function initTitlebar() {
  const win = window.auroraWindow;
  const tb = document.getElementById('titlebar');
  if (!win || !tb) return; // 非 Electron 环境不显示标题栏
  tb.hidden = false;
  document.body.classList.add('desktop');

  const minBtn = document.getElementById('tb-min');
  const maxBtn = document.getElementById('tb-max');
  const closeBtn = document.getElementById('tb-close');
  if (minBtn) minBtn.addEventListener('click', () => win.minimize());
  if (closeBtn) closeBtn.addEventListener('click', () => win.close());
  if (maxBtn) maxBtn.addEventListener('click', () => win.toggleMaximize());

  // 双击标题栏空白区域: 最大化 / 还原
  tb.addEventListener('dblclick', (e) => {
    if (e.target.closest('.tb-controls')) return;
    win.toggleMaximize();
  });

  function setMaximized(v) {
    document.body.classList.toggle('maximized', v);
    if (maxBtn) maxBtn.title = v ? '还原' : '最大化';
  }
  if (win.onMaximizeChange) win.onMaximizeChange(setMaximized);
  if (win.isMaximized) win.isMaximized().then(setMaximized).catch(() => {});
}

async function init() {
  initTitlebar();
  loadPersist();
  applyTheme();
  applyCollapse();
  updateModeIcon();
  audio.volume = state.volume;
  updateVolumeUI();
  updateQualityBadge();
  updatePlayIcon();
  updateFavBadge();
  bindDlSettings();
  applyAriaLabels();
  $('#setting-play-br').value = String(state.playBr);
  if (window.refreshSelects) window.refreshSelects();
  renderHotTags();
  renderRecent();
  renderSidebarPlaylists();
  setNavPlaylistsOpen(true);
  updateBackBtn();
  updateDownloadBadge();
  renderDownloads();
  restoreLocalLibrary(); // 异步恢复本地音乐库
  loadQQConfig(); // 异步读取 QQ音乐登录态
  try { await loadSources(); } catch (e) { toast('加载音源失败：' + e.message, 'error'); }
}

init();
