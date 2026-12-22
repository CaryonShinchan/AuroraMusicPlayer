/**
 * 极光音乐播放器 - 后端服务
 * 无广告、无损 FLAC 下载、歌词封面齐全
 *
 * 音源:
 *   - 网易云 / QQ音乐: 官方接口直连 (QQ 播放走跨源回退, 配 Cookie 可直连官方 vkey)
 *   - go-music-api 本地服务: 咪咕 / JOOX / 千千 / B站 / 酷狗 / 酷我
 *   - GD音乐台 / 祈杰 Meting: 备用兜底
 *
 * 免责声明: 本项目仅供学习交流使用, 音乐资源版权归原作者所有, 请支持正版音乐。
 */

const express = require('express');
const path = require('path');
const { Readable } = require('stream');
const gd = require('./lib/gd');
const goapi = require('./lib/goapi');
const config = require('./lib/config');
const qq = require('./lib/qq');
const netease = require('./lib/netease');
const duration = require('./lib/duration');
const { embedMeta, detectMime } = require('./lib/meta');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '64kb' }));
app.use(express.static(path.join(__dirname, 'public')));

const UA = gd.HEADERS['User-Agent'];

/** 音源列表 */
const SOURCES = [
  { id: 'netease', label: '网易云', note: '无损稳定' },
  { id: 'tencent', label: 'QQ音乐', note: '跨源解析' },
  { id: 'migu', label: '咪咕', note: '无损 / 可播周杰伦' },
  { id: 'joox', label: 'JOOX', note: '无损稳定' },
  { id: 'qianqian', label: '千千音乐', note: '补充源' },
  { id: 'kugou', label: '酷狗', note: '可能不稳定' },
  { id: 'bilibili', label: 'B站', note: '补充源' },
  { id: 'tidal', label: 'Tidal', note: '高解析' },
  { id: 'qobuz', label: 'Qobuz', note: '高解析' },
];

/** 品质档位 (高阶到低阶) */
const QUALITIES = [
  { br: 999, label: 'Hi-Res 无损', ext: 'flac', desc: '最高可用音质' },
  { br: 740, label: '无损 FLAC', ext: 'flac', desc: 'CD 级无损' },
  { br: 320, label: '超高品质 320K', ext: 'mp3', desc: 'MP3 高保真' },
  { br: 192, label: '高品质 192K', ext: 'mp3', desc: 'MP3 均衡' },
  { br: 128, label: '标准 128K', ext: 'mp3', desc: 'MP3 体积小' },
];

/** 清理文件名中的非法字符 (Windows/跨平台) */
function sanitizeFilename(name) {
  return String(name || '')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 构造符合 RFC 6266 / RFC 5987 的 Content-Disposition (支持中文文件名) */
function contentDisposition(filename) {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'download';
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (c) =>
    '%' + c.charCodeAt(0).toString(16).toUpperCase()
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/** 图片域名白名单 (防 SSRF: 仅允许已知音乐封面/图床域名) */
const ALLOWED_IMG_HOSTS = [
  '126.net', 'gtimg.cn', 'qq.com', 'kuwo.cn', 'kugou.com', 'joox.com', 'migu.cn',
  'bilibili.com', 'hdslb.com', 'qpic.cn', 'doubanio.com', 'tidal.com', 'qobuz.com',
  'gdstudio.xyz', 'qijieya.cn', 'itunes.apple.com', 'mzstatic.com',
  'dmhmusic.com', 'taihe.com', 'qishui.com', 'music.126.net',
];

/** 判断 URL 是否可安全抓取 (仅 http/https + 白名单域名 + 非内网) */
function isSafeImageUrl(raw) {
  let u;
  try { u = new URL(String(raw)); } catch (e) { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase();
  if (/^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|169\.254\.|::1|\[::1\])/.test(host)) return false;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)) return false; // 100.64.0.0/10 CGNAT
  return ALLOWED_IMG_HOSTS.some((h) => host === h || host.endsWith('.' + h));
}

/** 获取任意 URL 的二进制内容 */
async function fetchBuffer(url, { safeOnly = false } = {}) {
  if (!url) return null;
  if (safeOnly && !isSafeImageUrl(url)) return null;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA },
      redirect: 'follow',
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch (e) {
    return null;
  }
}

/**
 * 解析音频地址 (含 QQ音乐跨源回退)
 * @returns { url, br, size, actualSource, actualId }
 */
/* ---------- 跨源匹配: 严格校验歌名 + 歌手, 宁可提示不可播错 ---------- */
/** 只保留文字与数字 (去掉空格/标点/emoji/符号), 便于比较 */
function normText(s) {
  return String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/** 拆分多艺人 */
function splitArtists(s) {
  return String(s || '')
    .split(/[/、,&，;；]/)
    .map((x) => normText(x))
    .filter(Boolean);
}

/** 判断两条歌名是否可视为同一首 */
function nameMatches(targetName, resultName) {
  const t = normText(targetName);
  const r = normText(resultName);
  if (!t || !r) return false;
  if (t === r) return true;
  // 名称很短时(如 "I Do"/"晴天")要求完全相等, 避免 "I Don't Care" 之类误判
  if (t.length <= 5 || r.length <= 5) return false;
  // 允许包含关系, 但长度差不能过大
  if (r.includes(t) && r.length - t.length <= Math.max(4, t.length * 0.5)) return true;
  if (t.includes(r) && t.length - r.length <= Math.max(4, r.length * 0.5)) return true;
  return false;
}

/** 判断歌手是否可视为同一人 (拒绝 "周董" 冒充 "周杰伦") */
function artistMatches(targetArtist, resultArtist) {
  const targets = splitArtists(targetArtist);
  if (!targets.length) return true; // 原曲没有歌手信息时不限制
  const got = splitArtists(resultArtist);
  if (!got.length) return false;
  return targets.some((t) =>
    got.some((g) => {
      if (g === t) return true;
      // "周杰伦JayChou" / "周杰伦官方" 这类以原名开头的写法
      if (g.startsWith(t) && g.length - t.length <= Math.max(3, t.length)) return true;
      if (t.startsWith(g) && t.length - g.length <= Math.max(3, g.length)) return true;
      return false;
    })
  );
}

/** 时长差 (秒); 任一缺失返回 0 */
function durationDiff(target, cand) {
  const t = Number(target) || 0;
  const c = Number(cand) || 0;
  if (!t || !c) return 0;
  return Math.abs(t - c);
}

/** 时长是否接近: 避免 326s 原版匹配到 240s 剪辑版 */
function durationClose(target, cand) {
  const t = Number(target) || 0;
  const c = Number(cand) || 0;
  if (!t || !c) return true; // 没有时长信息时不做限制
  const diff = Math.abs(t - c);
  return diff <= Math.max(15, t * 0.08);
}

async function resolveAudioUncached(source, id, name, artist, br, targetDuration) {
  // 网易云: 官方接口优先, 失败再走备用源
  if (source === 'netease') {
    const n = await netease.getUrl(id, br);
    if (n && n.url) return { ...n, actualSource: 'netease', actualId: id };
    try {
      const g = await gd.getUrl('netease', id, br);
      if (g && g.url) return { ...g, actualSource: 'netease', actualId: id };
    } catch (e) {}
    return { url: '', br: 0, size: 0, actualSource: 'netease', actualId: id, reason: 'no_url' };
  }

  if (source === 'tencent') {
    // 1. 尝试 QQ音乐直链 (通常因 VIP/票据限制为空)
    const qqInfo = await qq.getUrl(id);
    if (qqInfo && qqInfo.url) {
      return { ...qqInfo, actualSource: 'tencent', actualId: id };
    }

    // 2. 跨源回退: 必须「同名 + 同歌手」, 优先时长一致的原版
    const firstArtist = String(artist || '').split(/[/、,&，]/)[0].trim();
    const kw = `${name} ${firstArtist}`.trim();
    const tried = new Set();
    let foundOriginal = false; // 找到了同名同歌手的版本, 但可能拿不到免费地址

    /** 依次尝试网易云官方与备用源, 拿到可用地址即返回 */
    const tryCandidate = async (c, approximate) => {
      if (!c || !c.id || tried.has(c.id)) return null;
      tried.add(c.id);
      let info = null;
      try { info = await netease.getUrl(c.id, br); } catch (e) {}
      if (!info || !info.url) {
        try { info = await gd.getUrl('netease', c.id, br); } catch (e) {}
      }
      if (info && info.url) {
        return {
          ...info,
          actualSource: 'netease',
          actualId: c.id,
          matched: { name: c.name, artist: c.artist },
          approximateVersion: !!approximate,
        };
      }
      return null;
    };

    try {
      const results = await netease.search(kw, 1, 20);
      const same = (results || []).filter(
        (r) => nameMatches(name, r.name) && artistMatches(artist, r.artist)
      );
      if (same.length) foundOriginal = true;

      // 2.1 时长一致的原版 (最可能是同一录音)
      const exact = same
        .filter((r) => durationClose(targetDuration, r.duration))
        .sort((a, b) => durationDiff(targetDuration, a.duration) - durationDiff(targetDuration, b.duration));
      for (const c of exact.slice(0, 3)) {
        const hit = await tryCandidate(c, false);
        if (hit) return hit;
      }

      // 2.2 同艺人同名的其他版本 (时长不同, 会明确告知用户)
      const near = same
        .filter((r) => !durationClose(targetDuration, r.duration))
        .sort((a, b) => durationDiff(targetDuration, a.duration) - durationDiff(targetDuration, b.duration));
      for (const c of near.slice(0, 2)) {
        const hit = await tryCandidate(c, true);
        if (hit) return hit;
      }
    } catch (e) {}

    // 3. 仍失败: 备用源搜索 (同样要求同名同歌手)
    try {
      const results = await gd.search(kw, 'netease', 1, 20);
      const candidate = (results || []).find(
        (r) => nameMatches(name, r.name) && artistMatches(artist, r.artist)
      );
      if (candidate && !tried.has(candidate.id)) {
        foundOriginal = true;
        const hit = await tryCandidate(candidate, true);
        if (hit) return hit;
      }
    } catch (e) {}

    if (foundOriginal) {
      return {
        url: '',
        br: 0,
        size: 0,
        actualSource: 'tencent',
        actualId: id,
        reason: 'vip_only',
        message: '已找到该歌曲的原版，但暂无免费播放地址（可能需要会员），已避免播放翻唱版本',
      };
    }

    return {
      url: '',
      br: 0,
      size: 0,
      actualSource: 'tencent',
      actualId: id,
      reason: 'no_original',
      message: '未找到该歌曲的原版音频（QQ音乐版权受限），为避免播放到翻唱版本已停止播放',
    };
  }

  // 1) go-music-api 优先 (咪咕/JOOX/千千/B站/酷狗/酷我)
  const g = await goapi.getUrl(source, id, br);
  if (g && g.url) {
    return {
      ...g,
      actualSource: source,
      actualId: id,
      requestedSource: source,
      degraded: false,
    };
  }

  // 2) GD / Meting 兜底
  const info = await gd.getUrl(source, id, br);
  const actual = info.actualSource || source;
  const out = {
    ...info,
    actualSource: actual,
    actualId: id,
    requestedSource: source,
    degraded: !!info.url && actual !== source,
  };
  // 第三方源整体失效时给出明确指引, 而不是笼统的"暂无可用音源"
  if (!info.url && source !== 'netease' && source !== 'tencent') {
    const label = { kuwo: '酷我', kugou: '酷狗', joox: 'JOOX', migu: '咪咕', bilibili: 'B站', qianqian: '千千', tidal: 'Tidal', qobuz: 'Qobuz' }[source] || source;
    out.reason = 'source_unavailable';
    out.message = `${label} 源当前取不到播放地址，建议切换到「网易云」或「咪咕」再搜索这首歌`;
  }
  return out;
}

/* ---------- 音频解析结果缓存 ----------
 * 播放时 /api/url 预检与 /api/stream 会各自调用一次 resolveAudio,
 * 尤其 go-music-api / 跨源回退较慢, 重复解析会叠加成明显的切歌延迟。
 * 这里按 (源:id:音质:歌名:歌手:时长) 缓存结果, 让后到请求直接命中。
 */
const audioCache = new Map(); // key -> { at, ttl, data }
const AUDIO_CACHE_TTL = 60 * 1000;      // 成功结果缓存 60s (直链通常有效)
const AUDIO_CACHE_FAIL_TTL = 8 * 1000;  // 失败结果短缓存, 避免反复失败请求
const AUDIO_CACHE_MAX = 300;

function audioCacheKey(source, id, name, artist, br, targetDuration) {
  return `${source}:${id}:${br}:${normText(name)}:${normText(artist)}:${Math.round(targetDuration || 0)}`;
}

async function resolveAudio(source, id, name, artist, br, targetDuration) {
  const key = audioCacheKey(source, id, name, artist, br, targetDuration);
  const hit = audioCache.get(key);
  if (hit) {
    if (Date.now() - hit.at < hit.ttl) return hit.data;
    audioCache.delete(key);
  }

  const data = await resolveAudioUncached(source, id, name, artist, br, targetDuration);
  const ok = !!(data && data.url);
  audioCache.set(key, {
    at: Date.now(),
    ttl: ok ? AUDIO_CACHE_TTL : AUDIO_CACHE_FAIL_TTL,
    data,
  });

  // 控制内存: 超出上限时淘汰最旧条目
  if (audioCache.size > AUDIO_CACHE_MAX) {
    const first = audioCache.keys().next().value;
    if (first) audioCache.delete(first);
  }
  return data;
}

// ---------- 音乐源列表 ----------
app.get('/api/sources', (req, res) => {
  res.json({ code: 0, data: SOURCES });
});

// ---------- QQ音乐登录态 (Cookie) 配置 ----------
app.get('/api/config/qq', (req, res) => {
  const cookie = config.get('qqCookie', '');
  res.json({
    code: 0,
    data: {
      configured: !!cookie,
      cookieMask: cookie ? config.maskCookie(cookie) : '',
      uin: cookie ? config.extractUin(cookie) : '',
    },
  });
});

app.post('/api/config/qq', (req, res) => {
  try {
    const raw = (req.body && req.body.cookie) || '';
    const cookie = String(raw).trim().replace(/^Cookie:\s*/i, '').replace(/[\r\n]+/g, ' ');
    if (!cookie) {
      config.set('qqCookie', '');
      return res.json({ code: 0, data: { configured: false }, message: '已清除 QQ音乐登录信息' });
    }

    const parsed = config.parseCookie(cookie);
    const uin = config.extractUin(cookie);
    const hasKey = !!(parsed.qqmusic_key || parsed.qm_keyst || parsed.qqmusic_key2);
    if (!uin || !hasKey) {
      return res.status(400).json({
        code: -1,
        error: 'Cookie 不完整：需要包含 uin 和 qm_keyst（或 qqmusic_key）。请按页面说明重新复制',
      });
    }

    config.set('qqCookie', cookie);
    res.json({
      code: 0,
      data: { configured: true, cookieMask: config.maskCookie(cookie), uin },
      message: '已保存 QQ音乐登录信息',
    });
  } catch (e) {
    res.status(500).json({ code: -1, error: '保存失败: ' + e.message });
  }
});

app.delete('/api/config/qq', (req, res) => {
  config.set('qqCookie', '');
  res.json({ code: 0, data: { configured: false }, message: '已清除 QQ音乐登录信息' });
});

// ---------- 品质列表 ----------
app.get('/api/qualities', (req, res) => {
  res.json({ code: 0, data: QUALITIES });
});

// ---------- 导入歌单 (跨平台) ----------
app.get('/api/playlist', async (req, res) => {
  try {
    const { source = 'netease', id } = req.query;
    if (!id) return res.status(400).json({ error: '缺少歌单 id' });
    const raw = source === 'netease' ? await netease.getPlaylist(id) : await gd.getPlaylist(source, id);
    const data = raw.map((s) => ({
      id: s.id,
      name: s.name,
      artist: Array.isArray(s.artist) ? s.artist.join(' / ') : (s.artist || ''),
      album: s.album || s.album_name || s.albumName || '',
      pic: s.pic_id ? `/api/pic?source=${encodeURIComponent(source)}&id=${s.pic_id}` : '',
      pic_id: s.pic_id || '',
      lyric_id: s.lyric_id || s.id,
      source,
    }));
    res.json({ code: 0, data, source, count: data.length });
  } catch (e) {
    res.status(500).json({ code: -1, error: '歌单解析失败: ' + e.message });
  }
});

// ---------- 搜索 ----------
app.get('/api/search', async (req, res) => {
  try {
    const { name, source = 'netease', page = '1', count = '30' } = req.query;
    if (!name) return res.status(400).json({ error: '缺少关键字 name' });

    if (source === 'tencent') {
      const list = await qq.search(name, parseInt(count, 10));
      const data = list.map((s) => ({
        id: s.id,
        name: s.name,
        artist: s.artist,
        album: s.album || s.album_name || '',
        album_id: s.album_id || '',
        pic: s.coverUrl ? `/api/pic-proxy?url=${encodeURIComponent(s.coverUrl)}` : '',
        pic_url: s.coverUrl || '',
        duration: s.duration || 0,
        lyric_id: s.id,
        source: 'tencent',
        fallback: true,
      }));
      return res.json({
        code: 0,
        data,
        source,
        note: 'QQ音乐播放将自动跨源解析',
        sourceInfo: { requested: 'tencent', actual: 'tencent', degraded: false, mixed: false },
      });
    }

    let raw;
    if (source === 'netease') {
      raw = await netease.search(name, parseInt(page, 10), parseInt(count, 10));
    } else {
      // 优先 go-music-api (本地聚合后端), 拿不到结果再回退 GD / Meting
      raw = await goapi.search(name, source, parseInt(count, 10));
      if (!raw.length) raw = await gd.search(name, source, parseInt(page, 10), parseInt(count, 10));
    }
    const data = raw.map((s) => {
      // actualSource: 后端校验出的真实来源(第三方源常被静默替换成网易云)
      const actualSource = s.actualSource || source;
      const pic = s.pic
        ? (/^https?:\/\//i.test(s.pic) ? `/api/pic-proxy?url=${encodeURIComponent(s.pic)}` : s.pic)
        : (s.pic_id ? `/api/pic?source=${encodeURIComponent(source)}&id=${s.pic_id}` : '');
      return {
        id: s.id,
        name: s.name,
        artist: Array.isArray(s.artist) ? s.artist.join(' / ') : (s.artist || ''),
        album: s.album || s.album_name || s.albumName || '',
        album_id: s.album_id || '',
        pic,
        pic_id: s.pic_id || '',
        duration: s.duration || 0,
        lyric_id: s.lyric_id || s.id,
        source,
        actualSource,
        degraded: actualSource !== source,
      };
    });

    // 汇总本次搜索的真实来源: 大多数条目实际来自哪个源
    const tally = {};
    data.forEach((d) => { tally[d.actualSource] = (tally[d.actualSource] || 0) + 1; });
    const topActual = Object.keys(tally).sort((a, b) => tally[b] - tally[a])[0] || source;
    const sourceInfo = {
      requested: source,
      actual: topActual,
      degraded: data.length > 0 && topActual !== source,
      mixed: Object.keys(tally).length > 1,
    };

    res.json({ code: 0, data, source, sourceInfo });
  } catch (e) {
    res.status(500).json({ code: -1, error: '搜索失败, 请稍后重试: ' + e.message });
  }
});

// ---------- 获取歌曲播放地址 ----------
app.get('/api/url', async (req, res) => {
  try {
    const { source = 'netease', id, br = '320', name = '', artist = '', duration: dur = '' } = req.query;
    if (!id) return res.status(400).json({ error: '缺少歌曲 id' });
    const data = await resolveAudio(source, id, name, artist, parseInt(br, 10), parseFloat(dur) || 0);
    res.json({ code: 0, data });
  } catch (e) {
    res.status(500).json({ code: -1, error: e.message });
  }
});

// ---------- 探测歌曲时长 / 品质 (读取音频头, 带缓存) ----------
app.get('/api/duration', async (req, res) => {
  const { source = 'netease', id, br = '320', name = '', artist = '', duration: dur = '' } = req.query;
  if (!id) return res.status(400).json({ code: -1, error: '缺少歌曲 id' });
  const key = `${source}:${id}:${br}`;
  const cached = duration.getCached(key);
  if (cached) return res.json({ code: 0, data: { ...cached, cached: true } });
  try {
    const info = await resolveAudio(source, id, name, artist, parseInt(br, 10), parseFloat(dur) || 0);
    if (!info || !info.url) return res.json({ code: 0, data: { duration: 0 } });
    const meta = await duration.probe(info.url);
    if (meta) duration.setCached(key, meta);
    res.json({
      code: 0,
      data: {
        ...(meta || { duration: 0 }),
        actualSource: info.actualSource || source,
        degraded: !!info.degraded,
      },
    });
  } catch (e) {
    res.json({ code: 0, data: { duration: 0 } });
  }
});

// ---------- 专辑详情 (专辑信息 + 全部歌曲) ----------
app.get('/api/album', async (req, res) => {
  try {
    const { source = 'netease', id, name = '', artist = '' } = req.query;
    if (!id) return res.status(400).json({ code: -1, error: '缺少专辑 id' });

    let data = null;
    try {
      data = source === 'tencent' ? await qq.getAlbum(id) : await netease.getAlbum(id);
    } catch (e) {
      data = null;
    }

    // 兜底: 专辑详情不可用时, 用「专辑名 歌手」搜索近似返回
    if (!data || !data.songs || !data.songs.length) {
      const kw = [name, artist].filter(Boolean).join(' ');
      if (!kw) return res.status(404).json({ code: -1, error: '专辑不存在或暂不可用' });
      const list = source === 'tencent'
        ? await qq.search(kw, 40)
        : await netease.search(kw, 1, 40);
      const songs = (list || []).map((s) => ({
        id: s.id,
        name: s.name,
        artist: s.artist,
        album: s.album || name,
        pic: s.pic || s.coverUrl || '',
        pic_url: s.coverUrl || '',
        pic_id: s.pic_id || '',
        duration: s.duration || 0,
        source: s.source || source,
      }));
      data = {
        id: String(id),
        name: name || (songs[0] && songs[0].album) || '未知专辑',
        artist,
        cover: (songs[0] && songs[0].pic) || '',
        publishDate: '',
        desc: '',
        songs,
        source,
        approximate: true,
      };
    }

    res.json({ code: 0, data });
  } catch (e) {
    res.status(500).json({ code: -1, error: '专辑加载失败: ' + e.message });
  }
});

// ---------- 获取歌词 ----------
app.get('/api/lyric', async (req, res) => {
  try {
    const { source = 'netease', id } = req.query;
    if (!id) return res.status(400).json({ error: '缺少歌词 id' });
    if (source === 'tencent') {
      const lrc = await qq.getLyric(id);
      return res.json({ code: 0, data: { lyric: lrc, tlyric: '' } });
    }
    if (source === 'netease') {
      const data = await netease.getLyric(id);
      return res.json({ code: 0, data });
    }
    // go-music-api 音源优先取歌词, 拿不到再回退 GD / Meting
    const gl = await goapi.getLyric(source, id);
    if (gl && gl.lyric) return res.json({ code: 0, data: gl });
    const data = await gd.getLyric(source, id);
    res.json({ code: 0, data });
  } catch (e) {
    res.status(500).json({ code: -1, error: e.message });
  }
});

// ---------- 获取封面 (GD 源, 代理二进制) ----------
app.get('/api/pic', async (req, res) => {
  try {
    const { source = 'netease', id, size = '500' } = req.query;
    if (!id) return res.status(400).json({ error: '缺少封面 id' });
    const url = await gd.getPicUrl(source, id, size);
    if (!url) return res.status(404).json({ error: '封面不存在' });
    const buf = await fetchBuffer(url);
    if (!buf) return res.status(404).json({ error: '封面加载失败' });
    res.setHeader('Content-Type', detectMime(buf));
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(buf);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ---------- 任意图片代理 (QQ音乐等直链封面, 带域名白名单) ----------
app.get('/api/pic-proxy', async (req, res) => {
  try {
    const { url } = req.query;
    if (!url) return res.status(400).json({ error: '缺少 url' });
    if (!isSafeImageUrl(url)) return res.status(400).json({ error: '不允许的图片来源' });
    const buf = await fetchBuffer(url, { safeOnly: true });
    if (!buf) return res.status(404).json({ error: '图片加载失败' });
    res.setHeader('Content-Type', detectMime(buf));
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(buf);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ---------- 音频流 (支持 Range 拖动进度, 含跨源回退) ----------
app.get('/api/stream', async (req, res) => {
  try {
    const { source = 'netease', id, br = '320', name = '', artist = '', duration: dur = '' } = req.query;
    if (!id) return res.status(400).json({ error: '缺少歌曲 id' });
    const info = await resolveAudio(source, id, name, artist, parseInt(br, 10), parseFloat(dur) || 0);
    if (!info || !info.url) {
      return res.status(404).json({ error: (info && info.message) || '该歌曲暂无免费音源, 请尝试切换音乐源', reason: info && info.reason });
    }

    const headers = { 'User-Agent': UA };
    if (req.headers.range) headers['Range'] = req.headers.range;
    const upstream = await fetch(info.url, { headers, redirect: 'follow' });

    const ct = upstream.headers.get('content-type');
    if (ct) res.setHeader('Content-Type', ct);
    const cl = upstream.headers.get('content-length');
    if (cl) res.setHeader('Content-Length', cl);
    const cr = upstream.headers.get('content-range');
    if (cr) res.setHeader('Content-Range', cr);
    res.setHeader('Accept-Ranges', 'bytes');
    res.status(upstream.status);

    if (upstream.body) {
      const stream = Readable.fromWeb(upstream.body);
      // 客户端拖动进度/断连会中止上游流, 必须捕获错误避免进程崩溃
      stream.on('error', (err) => {
        if (!res.headersSent) {
          res.status(500).json({ error: '音频流错误: ' + (err && err.message ? err.message : err) });
        } else {
          res.destroy();
        }
      });
      res.on('close', () => {
        try { stream.destroy(); } catch (e) {}
      });
      stream.pipe(res);
    } else {
      res.send(Buffer.from(await upstream.arrayBuffer()));
    }
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ---------- 下载 (品质/格式/歌词/命名 可选 + 元数据嵌入) ----------
app.get('/api/download', async (req, res) => {
  try {
    const {
      source = 'netease',
      id,
      br = '999',
      name = '',
      artist = '',
      album = '',
      pic_id = '',
      pic_url = '',
      fmt = 'auto', // auto | flac | mp3
      lyric = '1', // 1 下载歌词 | 0 不下载
      namefmt = 'artist-name', // artist-name | name-artist
      duration: dur = '',
    } = req.query;
    if (!id) return res.status(400).json({ error: '缺少歌曲 id' });

    // 根据「格式偏好」调整请求码率
    let reqBr = parseInt(br, 10) || 999;
    if (fmt === 'mp3') reqBr = Math.min(reqBr, 320);
    if (fmt === 'flac') reqBr = Math.max(reqBr, 740);

    // 1. 解析音频地址 (含跨源回退)
    const info = await resolveAudio(source, id, name, artist, reqBr, parseFloat(dur) || 0);
    if (!info || !info.url) {
      return res.status(404).json({ error: (info && info.message) || '该品质暂不可用, 请尝试其它音质或音乐源', reason: info && info.reason });
    }

    // 2. 判断实际格式 (以真实 URL 为准, 不被参数误导)
    let ext = /\.flac(\?|$)/i.test(info.url) || reqBr >= 740 ? 'flac' : 'mp3';
    if (/\.(mp3|m4a|aac)(\?|$)/i.test(info.url)) ext = 'mp3';

    // 3. 下载音频
    const audioBuf = await fetchBuffer(info.url);
    if (!audioBuf || audioBuf.length === 0) {
      return res.status(500).json({ error: '音频下载失败' });
    }

    // 4. 获取封面 (QQ音乐用直链, 其它用 pic_id)
    let coverBuf = null;
    if (source === 'tencent' && pic_url) {
      coverBuf = await fetchBuffer(pic_url, { safeOnly: true });
    } else if (pic_id) {
      const picUrl = await gd.getPicUrl(source, pic_id, 500);
      coverBuf = await fetchBuffer(picUrl);
    }

    // 5. 获取歌词 (可按设置跳过)
    let lyricText = '';
    if (lyric !== '0') {
      try {
        if (source === 'tencent') {
          lyricText = await qq.getLyric(id);
        } else if (source === 'netease') {
          const lrc = await netease.getLyric(id);
          const main = lrc.lyric || '';
          const trans = lrc.tlyric || '';
          lyricText = trans ? `${main}\n${trans}` : main;
        } else {
          const lrc = await gd.getLyric(source, id);
          const main = lrc.lyric || '';
          const trans = lrc.tlyric || '';
          lyricText = trans ? `${main}\n${trans}` : main;
        }
      } catch (e) {
        lyricText = '';
      }
    }

    // 6. 嵌入元数据
    const coverMime = coverBuf ? detectMime(coverBuf) : 'image/jpeg';
    const processed = embedMeta(audioBuf, ext, {
      title: name,
      artist,
      album,
      lyrics: lyricText,
      coverBuffer: coverBuf,
      coverMime,
    });

    // 7. 文件名: 可选手「歌手-歌名」或「歌名-歌手」
    let base;
    if (namefmt === 'name-artist') base = `${name || '未知歌曲'}-${artist || '未知歌手'}`;
    else base = `${artist || '未知歌手'}-${name || '未知歌曲'}`;
    const filename = sanitizeFilename(`${base}.${ext}`);

    // 8. 返回下载
    res.setHeader('Content-Type', ext === 'flac' ? 'audio/flac' : 'audio/mpeg');
    res.setHeader('Content-Length', processed.length);
    res.setHeader('Content-Disposition', contentDisposition(filename));
    res.send(processed);
  } catch (e) {
    res.status(500).json({ error: '下载失败: ' + e.message });
  }
});

/** 启动 HTTP 服务: 绑定成功才 resolve, 失败抛出 EADDRINUSE 等错误 */
function startServer(port = PORT) {
  return new Promise((resolve, reject) => {
    const srv = app.listen(port, () => {
      console.log('====================================================');
      console.log('  极光音乐播放器 已启动');
      console.log(`  本地访问:  http://localhost:${port}`);
      console.log('  音源: 网易云 / QQ音乐(跨源) / 咪咕 / JOOX / 千千 / 酷狗 / B站');
      console.log('  免责声明: 仅供学习交流, 请支持正版音乐');
      console.log('====================================================');
      // 后台拉起 go-music-api 本地服务 (不阻塞启动, 失败自动降级)
      goapi.start().then((ok) => {
        if (ok) console.log('[go-music-api] 本地聚合服务已就绪');
      });
      resolve(srv);
    });
    srv.on('error', reject);
  });
}

// 退出时回收 go-music-api 子进程
process.on('exit', () => goapi.stop());
process.on('SIGINT', () => { goapi.stop(); process.exit(0); });
process.on('SIGTERM', () => { goapi.stop(); process.exit(0); });

module.exports = { app, startServer, goapi };

// 直接用 node server.js 启动时才自动监听 (被 Electron 引入时不自动启动)
if (require.main === module) {
  startServer().catch((e) => {
    console.error('服务启动失败:', e.message);
    process.exit(1);
  });
}
