/**
 * QQ音乐 (tencent) 音源客户端
 *
 * 背景说明: QQ音乐无面向个人开发者的公开 API, 免费无鉴权接口的播放直链普遍不可用
 * (VIP/付费歌曲需登录 Cookie + 播放票据, 无损更需绿钻)。
 *
 * 本客户端采用「真实数据 + 跨源回退」策略:
 *   - 搜索/封面/歌词: 使用「小通音乐 API」与 Meting 公开接口返回的 QQ音乐真实数据
 *   - 播放/下载:    QQ音乐直链不可用时, 由上层(server.js)自动跨源回退到网易云/酷我
 *
 * 免责声明: 仅供学习交流, 音乐版权归原作者所有, 请支持正版音乐。
 */

const METING_BASE = 'https://api.qijieya.cn/meting/';
const XT_BASE = 'https://hb.iosxt.online/qqmusic.php';
const config = require('./config');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const HEADERS = { 'User-Agent': UA };

const cache = new Map();
const CACHE_TTL = 10 * 60 * 1000;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchText(url, retries = 3) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, { headers: HEADERS, redirect: 'follow' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      lastErr = e;
      if (i < retries) await sleep(700 * (i + 1));
    }
  }
  throw lastErr || new Error('request failed');
}

function getCache(key) {
  const item = cache.get(key);
  if (item && Date.now() - item.ts < CACHE_TTL) return item.data;
  if (item) cache.delete(key);
  return null;
}

function setCache(key, data) {
  cache.set(key, { ts: Date.now(), data });
}

/**
 * 搜索 QQ音乐
 * 返回归一化结构: { id, name, artist, album, coverUrl, source: 'tencent' }
 */
/** 官方搜索接口 (c.y.qq.com), 单次返回歌名/歌手/专辑/封面/时长 */
async function searchOfficial(keyword, limit) {
  const url =
    'https://c.y.qq.com/soso/fcgi-bin/client_search_cp?format=json&n=' + limit +
    '&p=1&w=' + encodeURIComponent(keyword);
  const res = await fetch(url, {
    headers: { ...HEADERS, Referer: 'https://y.qq.com/' },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const j = await res.json();
  const list = (j.data && j.data.song && j.data.song.list) || [];
  return list.map((s) => ({
    id: s.songmid,
    name: s.songname || '',
    artist: (s.singer || []).map((a) => a.name).join(' / '),
    album: s.albumname || '',
    album_id: s.albummid || '',
    coverUrl: s.albummid ? 'https://y.gtimg.cn/music/photo_new/T002R300x300M000' + s.albummid + '.jpg' : '',
    duration: s.interval || 0,
    source: 'tencent',
  }));
}

/** 搜索: 官方接口优先, 失败回退小通 */
async function search(keyword, limit = 30) {
  const key = 'search:' + keyword + ':' + limit;
  const cached = getCache(key);
  if (cached) return cached;

  let result = [];
  try {
    result = await searchOfficial(keyword, limit);
  } catch (e) {
    result = [];
  }

  if (!result.length) {
    try {
      const url = `${XT_BASE}?kw=${encodeURIComponent(keyword)}`;
      const raw = await fetchText(url);
      const json = JSON.parse(raw);
      if (json && Array.isArray(json.list)) {
        result = json.list
          .filter((s) => s.mid)
          .map((s) => ({
            id: s.mid,
            name: s.title || '',
            artist: s.singer || '',
            album: s.album || '',
            coverUrl: s.cover || '',
            source: 'tencent',
          }));
      }
    } catch (e) {
      result = [];
    }
  }

  result = result.slice(0, limit);
  if (result.length) setCache(key, result);
  return result;
}

/** 歌词: 走 Meting lrc 接口 */
async function getLyric(id) {
  try {
    const text = await fetchText(`${METING_BASE}?server=tencent&type=lrc&id=${encodeURIComponent(id)}`);
    const t = (text || '').trim();
    if (!t) return '';
    // 接口出错时会返回 JSON 数组/对象; 正常歌词也是以 [ 开头(LRC 时间轴), 需先尝试解析
    if (/^[\[{]/.test(t)) {
      try {
        const parsed = JSON.parse(t);
        if (parsed && typeof parsed === 'object') return '';
      } catch (e) {
        /* 不是合法 JSON, 说明就是 LRC 歌词 */
      }
    }
    return t;
  } catch (e) {
    return '';
  }
}

/** 播放地址: QQ 直链通常不可用, 返回空由上层跨源解析 */
/** 音质档位 → QQ 音乐 filename 前缀 */
const BR_PREFIX = { 128: 'M500', 192: 'M800', 320: 'M800', 740: 'F000', 999: 'F000' };
const PREFIX_EXT = { M500: 'mp3', M800: 'mp3', F000: 'flac' };
const PREFIX_BR = { M500: 128, M800: 320, F000: 999 };

/**
 * 用登录 Cookie 走官方 vkey 接口取播放地址
 * @param {string} id songmid
 * @param {number} br 期望音质
 * @param {string} cookie 完整 Cookie 字符串
 */
async function getUrlByCookie(id, br, cookie) {
  const uin = config.extractUin(cookie);
  if (!uin) return null;

  const want = BR_PREFIX[br] || 'M800';
  // 依次尝试: 期望音质 → 降级 (无损拿不到就退 320 → 128)
  const chain = want === 'F000' ? ['F000', 'M800', 'M500']
    : want === 'M800' ? ['M800', 'M500']
      : ['M500'];

  for (const prefix of chain) {
    const ext = PREFIX_EXT[prefix] || 'mp3';
    const filename = `${prefix}${id}${id}.${ext}`;
    const payload = {
      req_1: {
        module: 'vkey.GetVkeyServer',
        method: 'CgiGetVkey',
        param: {
          guid: '10000',
          songmid: [id],
          songtype: [0],
          uin,
          loginflag: 1,
          platform: '20',
          filename: [filename],
        },
      },
      comm: { uin, format: 'json', ct: 24, cv: 0 },
    };

    try {
      const url =
        'https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data=' +
        encodeURIComponent(JSON.stringify(payload));
      const res = await fetch(url, {
        headers: { ...HEADERS, Referer: 'https://y.qq.com/', Cookie: cookie },
        signal: AbortSignal.timeout(12000),
      });
      const j = await res.json();
      const data = (j.req_1 && j.req_1.data) || {};
      const info = (data.midurlinfo || [])[0] || {};
      const purl = info.purl || '';
      if (!purl) continue;
      const sip = (data.sip && data.sip[0]) || 'https://dl.stream.qqmusic.qq.com/';
      return {
        url: sip + purl,
        br: PREFIX_BR[prefix] || 320,
        size: 0,
        filename: info.filename || filename,
        fromCookie: true,
      };
    } catch (e) {
      /* 试下一个档位 */
    }
  }
  return null;
}

async function getUrl(id, br = 320) {
  // 1. 已配置登录 Cookie: 走官方 vkey, 可真正拿到 QQ 直链(含会员无损)
  const cookie = config.get('qqCookie', '');
  if (cookie) {
    const hit = await getUrlByCookie(id, br, cookie);
    if (hit && hit.url) return hit;
  }

  // 2. 无 Cookie 或取流失败: 尝试公开中转接口
  try {
    const url = `${METING_BASE}?server=tencent&type=url&id=${encodeURIComponent(id)}&br=${br}`;
    const res = await fetch(url, {
      headers: HEADERS,
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
    });
    const loc = res.headers.get('location') || '';
    if (loc && /^https?:/.test(loc)) return { url: loc, br: Number(br) || 320, size: 0 };
    if (res.ok) {
      const t = (await res.text()).trim();
      if (/^https?:\/\//.test(t)) return { url: t, br: Number(br) || 320, size: 0 };
    }
  } catch (e) {}
  return { url: '', br: 0, size: 0 };
}

/** 专辑详情 (albummid): 专辑信息 + 全部歌曲 */
async function getAlbum(albummid) {
  const key = 'al:' + albummid;
  const hit = getCache(key);
  if (hit) return hit;
  const url =
    'https://c.y.qq.com/v8/fcg-bin/fcg_v8_album_info_cp.fcg?albummid=' +
    encodeURIComponent(albummid) + '&format=json&g_tk=5381';
  const res = await fetch(url, {
    headers: { ...HEADERS, Referer: 'https://y.qq.com/' },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const j = await res.json();
  const d = j.data || {};
  if (!d || !d.name) throw new Error('专辑不存在');
  const songs = (d.list || []).map((s) => ({
    id: s.songmid,
    name: s.songname || '',
    artist: (s.singer || []).map((a) => a.name).filter(Boolean).join(' / '),
    album: d.name || '',
    pic: 'https://y.gtimg.cn/music/photo_new/T002R300x300M000' + albummid + '.jpg',
    duration: s.interval || 0,
    source: 'tencent',
    album_id: albummid,
  }));
  const data = {
    id: albummid,
    name: d.name,
    artist: d.singername || (songs[0] ? songs[0].artist : ''),
    cover: 'https://y.gtimg.cn/music/photo_new/T002R500x500M000' + albummid + '.jpg',
    publishDate: d.aDate || '',
    desc: d.desc || '',
    company: d.company || '',
    songs,
    source: 'tencent',
  };
  setCache(key, data, 60 * 60 * 1000);
  return data;
}

module.exports = { search, getLyric, getUrl, getAlbum };
