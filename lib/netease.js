/* ============================================================
   网易云音乐 · 官方接口客户端
   搜索 / 播放地址 / 歌词 / 歌单 直连官方 API (无需登录)
   ============================================================ */
const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
  Referer: 'https://music.163.com/',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'zh-CN,zh;q=0.9',
};

const cache = new Map();
const TTL = 10 * 60 * 1000;
function cGet(k) {
  const h = cache.get(k);
  if (!h) return null;
  if (Date.now() > h.exp) { cache.delete(k); return null; }
  return h.v;
}
function cSet(k, v, ttl = TTL) {
  if (cache.size > 500) cache.clear();
  cache.set(k, { v, exp: Date.now() + ttl });
}

async function fetchJson(url, timeout = 12000) {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

/* 搜索: 先取 id 列表, 再批量取详情(封面/时长) */
async function search(name, page = 1, count = 30) {
  const key = `s:${name}:${page}:${count}`;
  const hit = cGet(key);
  if (hit) return hit;

  const offset = (page - 1) * count;
  const j = await fetchJson(
    `https://music.163.com/api/search/get?s=${encodeURIComponent(name)}&type=1&limit=${count}&offset=${offset}`
  );
  const songs = (j.result && j.result.songs) || [];
  if (!songs.length) return [];

  const ids = songs.map((s) => s.id);
  const details = {};
  try {
    const d = await fetchJson(`https://music.163.com/api/song/detail?ids=[${ids.join(',')}]`);
    (d.songs || []).forEach((s) => { details[s.id] = s; });
  } catch (e) {
    /* 详情失败不影响搜索 */
  }

  const list = songs.map((s) => {
    const d = details[s.id] || {};
    const albumObj = d.album || s.album || {};
    const artistArr = d.artists || s.artists || [];
    return {
      id: String(s.id),
      name: d.name || s.name || '',
      artist: artistArr.map((a) => a.name).filter(Boolean).join(' / '),
      album: albumObj.name || '',
      album_id: albumObj.id ? String(albumObj.id) : '',
      pic: albumObj.picUrl || '',
      duration: d.duration ? Math.round(d.duration / 1000) : 0,
      fee: typeof s.fee === 'number' ? s.fee : -1,
      source: 'netease',
    };
  });

  // 排序优化: 原唱/正版优先, 翻唱·伴奏·DJ 版靠后
  const BAD = /(原唱|翻唱|cover|伴奏|dj|女声|男声|钢琴|吉他|纯音乐|铃声|抖音|改编|remix|inst)/i;
  const q = String(name).trim().toLowerCase();
  const scored = list.map((item, i) => {
    let score = 0;
    const nm = item.name.toLowerCase();
    if (nm === q) score += 5;
    else if (nm.includes(q)) score += 2;
    if (BAD.test(item.name)) score -= 4;
    if (item.duration && item.duration < 90) score -= 3; // 试听/片段
    return { item, score, i };
  });
  scored.sort((a, b) => (b.score - a.score) || (a.i - b.i));
  const ranked = scored.map((x) => x.item);

  cSet(key, ranked);
  return ranked;
}

/* 播放地址: 免费歌曲可直接取, VIP 返回空 */
const BR_MAP = { 128: 128000, 192: 192000, 320: 320000, 740: 999000, 999: 999000 };
async function getUrl(id, br = 320) {
  const key = `u:${id}:${br}`;
  const hit = cGet(key);
  if (hit) return hit;
  const target = BR_MAP[br] || 320000;
  try {
    const j = await fetchJson(
      `https://music.163.com/api/song/enhance/player/url?ids=[${id}]&br=${target}`
    );
    const item = (j.data || [])[0] || {};
    const data = { url: item.url || '', br: item.br || 0, size: item.size || 0 };
    if (data.url) cSet(key, data, 25 * 60 * 1000);
    return data;
  } catch (e) {
    return { url: '', br: 0, size: 0 };
  }
}

/* 歌词 */
async function getLyric(id) {
  const key = `l:${id}`;
  const hit = cGet(key);
  if (hit) return hit;
  try {
    const j = await fetchJson(
      `https://music.163.com/api/song/lyric?id=${id}&lv=1&kv=1&tv=-1`
    );
    const data = {
      lyric: (j.lrc && j.lrc.lyric) || '',
      tlyric: (j.tlyric && j.tlyric.lyric) || '',
    };
    cSet(key, data, 60 * 60 * 1000);
    return data;
  } catch (e) {
    return { lyric: '', tlyric: '' };
  }
}

/* 歌单详情 */
async function getPlaylist(id) {
  const key = `p:${id}`;
  const hit = cGet(key);
  if (hit) return hit;
  const j = await fetchJson(`https://music.163.com/api/v6/playlist/detail?id=${id}&n=1000`);
  const pl = (j.playlist) || {};
  const tracks = pl.tracks || [];
  const list = tracks.map((s) => {
    const albumObj = s.al || s.album || {};
    const artistArr = s.ar || s.artists || [];
    return {
      id: String(s.id),
      name: s.name || '',
      artist: artistArr.map((a) => a.name).filter(Boolean).join(' / '),
      album: albumObj.name || '',
      pic: albumObj.picUrl || '',
      duration: s.dt ? Math.round(s.dt / 1000) : 0,
      source: 'netease',
    };
  });
  cSet(key, list, 30 * 60 * 1000);
  return list;
}

/* 专辑详情: 专辑信息 + 全部歌曲 */
async function getAlbum(id) {
  const key = `al:${id}`;
  const hit = cGet(key);
  if (hit) return hit;
  const j = await fetchJson(`https://music.163.com/api/v1/album/${id}`);
  const al = j.album || {};
  const songs = (j.songs || []).map((s) => {
    const albumObj = s.al || s.album || {};
    const artistArr = s.ar || s.artists || [];
    return {
      id: String(s.id),
      name: s.name || '',
      artist: artistArr.map((a) => a.name).filter(Boolean).join(' / '),
      album: albumObj.name || al.name || '',
      pic: albumObj.picUrl || al.picUrl || '',
      duration: s.dt ? Math.round(s.dt / 1000) : 0,
      source: 'netease',
      album_id: String(albumObj.id || id),
    };
  });
  const data = {
    id: String(id),
    name: al.name || (songs[0] && songs[0].album) || '',
    artist: (al.artists || []).map((a) => a.name).filter(Boolean).join(' / '),
    cover: al.picUrl || al.blurPicUrl || (songs[0] && songs[0].pic) || '',
    publishDate: al.publishTime ? new Date(al.publishTime).toISOString().slice(0, 10) : '',
    desc: al.description || al.briefDesc || '',
    company: al.company || '',
    songs,
    source: 'netease',
  };
  cSet(key, data, 60 * 60 * 1000);
  return data;
}

module.exports = { search, getUrl, getLyric, getPlaylist, getAlbum };
