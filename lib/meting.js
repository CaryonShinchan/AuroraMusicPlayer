/**
 * Meting 兼容音乐 API 客户端 (多实例故障转移)
 *
 * 主实例: 祈杰 Meting-API (https://api.qijieya.cn/meting/)
 *   - 支持 server: netease(网易云) / tencent(QQ音乐)
 *   - 音质 br: 2000=FLAC无损 / 320 / 192 / 128
 *   - 作为 GD音乐台 的故障转移备源, 保证搜索/播放/下载的可用性
 *
 * 免责声明: 仅供学习交流, 音乐资源版权归原作者所有, 请支持正版音乐。
 */

const ENDPOINTS = [
  'https://api.qijieya.cn/meting/',
  // 可在此追加更多 Meting 公开实例, 任一可用即返回
];

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const HEADERS = { 'User-Agent': UA };

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** 请求节流: 规避祈杰接口的突发限流 */
let lastRequestAt = 0;
const THROTTLE_MS = 400;
async function throttle() {
  const wait = THROTTLE_MS - (Date.now() - lastRequestAt);
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();
}

/** 把「无损」档位映射到 Meting 的 FLAC 码率 (2000) */
function mapBr(br) {
  const n = parseInt(br, 10) || 320;
  if (n >= 999) return 2000;
  return n;
}

/** 拉取文本, 带重试 */
async function fetchText(url, retries = 2) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    await throttle();
    try {
      const res = await fetch(url, { headers: HEADERS, redirect: 'follow', signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      lastErr = e;
      if (i < retries) await sleep(600 * (i + 1));
    }
  }
  throw lastErr || new Error('request failed');
}

/** 从 URL 中提取 id 参数 */
function extractId(u) {
  const m = String(u || '').match(/[?&]id=([^&]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

/** 从返回的 url 里读出真实 server —— 该实例对不支持的 server 会静默返回网易云数据 */
function extractServer(u) {
  const m = String(u || '').match(/[?&]server=([^&]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

/** 归一化搜索结果 (兼容标准 Meting 格式与祈杰自定义格式) */
function normalizeSearchItem(s) {
  if (!s || typeof s !== 'object') return null;
  // 标准 Meting 格式: 含 id / pic_id / lyric_id
  if (s.id) {
    return {
      id: String(s.id),
      name: s.name || '',
      artist: Array.isArray(s.artist) ? s.artist.join(' / ') : (s.artist || ''),
      album: s.album || s.album_name || s.albumName || '',
      pic_id: s.pic_id || '',
      lyric_id: s.lyric_id || String(s.id),
      actualServer: extractServer(s.url),
    };
  }
  // 祈杰自定义格式: id 内嵌在 url / pic / lrc 中
  const id = extractId(s.url) || extractId(s.lrc) || '';
  if (!id) return null;
  return {
    id,
    name: s.name || '',
    artist: Array.isArray(s.artist) ? s.artist.join(' / ') : (s.artist || ''),
    album: s.album || s.album_name || s.albumName || '',
    pic_id: extractId(s.pic) || '',
    lyric_id: extractId(s.lrc) || id,
    actualServer: extractServer(s.url),
  };
}

/** 搜索 */
async function search(name, source = 'netease', count = 30) {
  for (const base of ENDPOINTS) {
    try {
      const url = `${base}?server=${encodeURIComponent(source)}&type=search&id=${encodeURIComponent(name)}&limit=${count}`;
      const text = await fetchText(url);
      const arr = JSON.parse(text);
      if (!Array.isArray(arr) || arr.length === 0) {
        // 可能是限流导致空结果, 稍等后重试一次
        await sleep(1200);
        const text2 = await fetchText(url);
        const arr2 = JSON.parse(text2);
        if (!Array.isArray(arr2) || arr2.length === 0) continue;
        const list2 = arr2.map(normalizeSearchItem).filter(Boolean);
        if (list2.length) return list2;
        continue;
      }
      const list = arr.map(normalizeSearchItem).filter(Boolean);
      if (list.length) return list;
    } catch (e) {
      continue;
    }
  }
  return [];
}

/** 获取播放/下载地址 (返回 { url, br, size }) */
async function getUrl(source, id, br = 320) {
  const target = mapBr(br);
  const brs = target >= 2000 ? [2000, 320] : [target]; // 无损失败时回退到 320
  for (const base of ENDPOINTS) {
    for (const b of brs) {
      try {
        const url = `${base}?server=${encodeURIComponent(source)}&type=url&id=${encodeURIComponent(id)}&br=${b}`;
        const res = await fetch(url, { headers: HEADERS, redirect: 'manual', signal: AbortSignal.timeout(15000) });
        const loc = res.headers.get('location');
        if (loc) return { url: loc, br: b, size: 0 };
      } catch (e) {
        continue;
      }
    }
  }
  return { url: '', br: 0, size: 0 };
}

/** 获取歌词 (返回 { lyric, tlyric }) */
async function getLyric(source, id) {
  for (const base of ENDPOINTS) {
    try {
      const url = `${base}?server=${encodeURIComponent(source)}&type=lrc&id=${encodeURIComponent(id)}`;
      const text = await fetchText(url);
      const t = text.trim();
      if (!t) continue;
      // 部分实例返回 JSON, 其余直接返回 LRC 文本
      if (t.startsWith('{')) {
        try {
          const j = JSON.parse(t);
          if (j.lyric || j.tlyric) return { lyric: j.lyric || '', tlyric: j.tlyric || '' };
        } catch (e) {
          /* fallthrough */
        }
      }
      return { lyric: text, tlyric: '' };
    } catch (e) {
      continue;
    }
  }
  return { lyric: '', tlyric: '' };
}

/** 获取封面图片 URL (返回可被 fetchBuffer 跟随重定向的地址) */
function getPicUrl(source, picId, size = 500) {
  const base = ENDPOINTS[0];
  return `${base}?server=${encodeURIComponent(source)}&type=pic&id=${encodeURIComponent(picId)}&cover=${size}`;
}

/** 获取歌单 (按 id 拉取全部歌曲) */
async function getPlaylist(source, id) {
  for (const base of ENDPOINTS) {
    try {
      const url = `${base}?server=${encodeURIComponent(source)}&type=playlist&id=${encodeURIComponent(id)}`;
      const text = await fetchText(url);
      const arr = JSON.parse(text);
      if (Array.isArray(arr) && arr.length) {
        return arr.map(normalizeSearchItem).filter(Boolean);
      }
    } catch (e) {
      continue;
    }
  }
  return [];
}

module.exports = {
  search,
  getUrl,
  getLyric,
  getPicUrl,
  getPlaylist,
  ENDPOINTS,
};
