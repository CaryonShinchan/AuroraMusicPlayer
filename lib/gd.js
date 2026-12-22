/**
 * GD音乐台 API 客户端
 * 数据源: https://music-api.gdstudio.xyz/api.php (基于 Meting 开源项目)
 * 免责声明: 仅供学习交流使用, 音乐资源版权归原作者所有, 请支持正版音乐。
 *
 * 特性:
 *  1. 带正确的请求头 (规避 Cloudflare 拦截)
 *  2. 内存缓存 (规避 "5分钟50次请求" 的限流)
 *  3. 503 时自动退避重试
 */

const meting = require('./meting');

const API_BASE = 'https://music-api.gdstudio.xyz/api.php';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const HEADERS = {
  'User-Agent': UA,
  Referer: 'https://music.gdstudio.xyz/',
  'X-Requested-With': 'XMLHttpRequest',
  Accept: 'application/json, text/javascript, */*; q=0.01',
};

/** 稳定音乐源 */
const SOURCES = ['netease', 'kuwo', 'joox', 'tencent', 'migu', 'kugou', 'bilibili', 'tidal', 'qobuz', 'apple'];

/** 音质档位: 无损 / 超高品质 / 高品质 / 标准 */
const QUALITIES = [
  { br: 999, label: '无损 FLAC', ext: 'flac' },
  { br: 320, label: '超高品质 320K', ext: 'mp3' },
  { br: 192, label: '高品质 192K', ext: 'mp3' },
  { br: 128, label: '标准 128K', ext: 'mp3' },
];

/** 内存缓存 */
const cache = new Map();
const CACHE_TTL = {
  search: 10 * 60 * 1000, // 搜索结果缓存 10 分钟
  url: 8 * 60 * 1000, // 播放/下载地址缓存 8 分钟 (签名 URL 会过期)
  lyric: 60 * 60 * 1000, // 歌词缓存 1 小时
  pic: 24 * 60 * 60 * 1000, // 封面缓存 1 天
};

function cacheKey(type, params) {
  return type + ':' + JSON.stringify(params);
}

function getCache(type, params) {
  const key = cacheKey(type, params);
  const item = cache.get(key);
  if (item && Date.now() - item.ts < CACHE_TTL[type]) {
    return item.data;
  }
  if (item) cache.delete(key);
  return null;
}

function setCache(type, params, data) {
  const key = cacheKey(type, params);
  cache.set(key, { ts: Date.now(), data });
}

/** 全局请求节流: 保证相邻上游请求间隔, 规避突发限流 */
let lastRequestAt = 0;
const THROTTLE_MS = 350;

/** 短熔断: GD 失败后 20s 内跳过, 避免每次请求空等 ~1.5s; 任一成功即恢复 */
let gdDownUntil = 0;
function gdOk() { return Date.now() >= gdDownUntil; }
function gdFail() { gdDownUntil = Date.now() + 20000; }
function gdPass() { gdDownUntil = 0; }

async function throttle() {
  const wait = THROTTLE_MS - (Date.now() - lastRequestAt);
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();
}

/** 简单退避重试 (针对 503 限流); 已有多源熔断, 快速失败即可 */
async function request(url, retries = 1) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    await throttle();
    try {
      const res = await fetch(url, { headers: HEADERS, redirect: 'follow' });
      if (res.status === 503) {
        // Cloudflare 限流/挑战: 快速失败, 交由上层熔断切换备源
        throw new Error('HTTP 503 (Cloudflare)');
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const text = await res.text();
      // 若返回的是 HTML 而非 JSON, 视为被拦截
      if (/^\s*<(?!!DOCTYPE)/.test(text) && !text.trim().startsWith('{') && !text.trim().startsWith('[')) {
        throw new Error('non-JSON response (challenge)');
      }
      return text;
    } catch (e) {
      lastErr = e;
      if (i < retries) await sleep(600 * (i + 1));
    }
  }
  throw lastErr || new Error('request failed');
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function buildUrl(type, params) {
  const qs = new URLSearchParams({ types: type, ...params });
  return `${API_BASE}?${qs.toString()}`;
}

/* ---------------- 真实音源识别 ----------------
   GD 音乐台/祈杰 Meting 在源不可用时不会报错, 而是静默返回网易云数据。
   下面两个函数用于事后校验: 音频域名 + id 形态, 判断"实际用的是哪个源"。 */

const HOST_RULES = [
  [/(^|\.)music\.126\.net$|(^|\.)163\.com$|(^|\.)126\.net$|(^|\.)126\.net\./i, 'netease'],
  [/(^|\.)qq\.com$|stream\.qqmusic|ws\.stream\.qqmusic/i, 'tencent'],
  [/(^|\.)kugou\.com$|kgmusic|kglh/i, 'kugou'],
  [/(^|\.)kuwo\.cn$/i, 'kuwo'],
  [/(^|\.)joox\.com$/i, 'joox'],
  [/(^|\.)migu\.cn$|migucloud/i, 'migu'],
  [/bilivideo|(^|\.)bilibili\.com$|hdslb/i, 'bilibili'],
  [/(^|\.)tidal\.com$/i, 'tidal'],
  [/(^|\.)qobuz\.com$/i, 'qobuz'],
];

/** 由音频地址反推真实来源 */
function sourceFromUrl(u) {
  const str = String(u || '');
  if (!str) return '';
  // Meting 代理地址里带 server 参数时优先采用
  const m = str.match(/[?&]server=([^&]+)/);
  if (m && /^https?:\/\/api\.qijieya\.cn/i.test(str)) return decodeURIComponent(m[1]);
  let host = '';
  try { host = new URL(str).host; } catch (e) { return ''; }
  for (const [re, s] of HOST_RULES) if (re.test(host)) return s;
  return '';
}

/** 网易云 id 是纯数字; 其他源(酷狗 md5 / JOOX base64 / QQ 数字串但带字母)形态不同 */
function looksNeteaseId(id) {
  return /^\d{3,}$/.test(String(id || ''));
}

/** 给搜索结果打上 actualSource 标记 */
function markActualSource(items, requested) {
  return (items || []).map((it) => {
    let actual = it.actualServer || '';
    if (!actual) {
      actual = requested !== 'netease' && looksNeteaseId(it.id) ? 'netease' : requested;
    }
    return { ...it, actualSource: actual };
  });
}

/** 搜索 */
async function search(name, source = 'netease', page = 1, count = 30) {
  const params = { source, name, count: String(count), pages: String(page) };
  const cached = getCache('search', params);
  if (cached) return cached;

  let gdEmpty = null;
  if (gdOk()) {
    try {
      const raw = await request(buildUrl('search', params));
      let data = JSON.parse(raw);
      if (!Array.isArray(data)) data = [];
      gdPass();
      if (data.length) {
        const marked = markActualSource(data, source);
        setCache('search', params, marked);
        return marked;
      }
      gdEmpty = data;
    } catch (e) {
      gdFail();
    }
  }
  const data = await meting.search(name, source, count);
  if (data.length) {
    const marked = markActualSource(data, source);
    setCache('search', params, marked);
    return marked;
  }
  return gdEmpty || data;
}

/** 获取歌曲播放/下载地址 */
async function getUrl(source, id, br = 999) {
  const params = { source, id, br: String(br) };
  const cached = getCache('url', params);
  if (cached) return cached;

  if (gdOk()) {
    try {
      const raw = await request(buildUrl('url', params));
      let data;
      try { data = JSON.parse(raw); } catch (e) { data = { url: '', br: 0, size: 0 }; }
      gdPass();
      if (data && data.url) {
        const out = { ...data, actualSource: sourceFromUrl(data.url) || source };
        setCache('url', params, out);
        return out;
      }
    } catch (e) {
      gdFail();
    }
  }
  const data = await meting.getUrl(source, id, br);
  if (data.url) {
    const out = { ...data, actualSource: sourceFromUrl(data.url) || source };
    setCache('url', params, out);
    return out;
  }
  return data;
}

/** 获取歌词 (LRC 格式) */
async function getLyric(source, id) {
  const params = { source, id };
  const cached = getCache('lyric', params);
  if (cached) return cached;

  if (gdOk()) {
    try {
      const raw = await request(buildUrl('lyric', params));
      let data;
      try { data = JSON.parse(raw); } catch (e) { data = { lyric: '', tlyric: '' }; }
      gdPass();
      if (data && (data.lyric || data.tlyric)) { setCache('lyric', params, data); return data; }
    } catch (e) {
      gdFail();
    }
  }
  const data = await meting.getLyric(source, id);
  if (data.lyric || data.tlyric) setCache('lyric', params, data);
  return data;
}

/** 获取封面图片 URL */
async function getPicUrl(source, picId, size = 500) {
  const params = { source, id: picId, size: String(size) };
  const cached = getCache('pic', params);
  if (cached) return cached;

  if (gdOk()) {
    try {
      const raw = await request(buildUrl('pic', params));
      let url = '';
      try { const data = JSON.parse(raw); url = data.url || ''; } catch (e) { url = ''; }
      gdPass();
      if (url) { setCache('pic', params, url); return url; }
    } catch (e) {
      gdFail();
    }
  }
  const url = meting.getPicUrl(source, picId, size);
  if (url) setCache('pic', params, url);
  return url;
}

/** 获取歌单 (按 id 拉取全部歌曲) */
async function getPlaylist(source, id) {
  if (gdOk()) {
    try {
      const raw = await request(buildUrl('playlist', { source, id: String(id) }));
      const data = JSON.parse(raw);
      gdPass();
      if (Array.isArray(data) && data.length) return data;
      if (data && Array.isArray(data.data) && data.data.length) return data.data;
    } catch (e) {
      gdFail();
    }
  }
  return meting.getPlaylist(source, id);
}

module.exports = {
  SOURCES,
  QUALITIES,
  search,
  getUrl,
  getLyric,
  getPicUrl,
  getPlaylist,
  request,
  HEADERS,
};
