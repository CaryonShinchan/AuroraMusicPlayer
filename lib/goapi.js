/**
 * go-music-api 本地服务 (sidecar) 客户端 + 进程管理
 * 上游项目: https://github.com/guohuiyuan/go-music-api (music-lib)
 *
 * 作用: 作为本地聚合后端, 提供 咪咕 / JOOX / 千千 / B站 / 酷狗 / 酷我 等平台的
 *       搜索、取址、歌词能力。其中咪咕/JOOX 可免登录播放周杰伦等 QQ 独占歌曲。
 *
 * 端口: 上游固定 8080; 若 8080 已有 go-music-api 实例则直接复用。
 *       可用环境变量 GO_MUSIC_API_URL 指向外部实例, 或 GO_MUSIC_API=off 关闭。
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const EXTERNAL = (process.env.GO_MUSIC_API_URL || '').replace(/\/+$/, '');
const PORT = 8080;
const BASE = EXTERNAL || `http://127.0.0.1:${PORT}`;
const DISABLED = /^(off|0|false|no)$/i.test(String(process.env.GO_MUSIC_API || ''));

/** 走 go-music-api 的音源 (tencent 用官方接口更准, netease 用官方接口) */
const SUPPORTED = new Set(['migu', 'joox', 'qianqian', 'bilibili', 'kugou', 'kuwo', 'soda']);

let child = null;
let starting = null;
let ready = false;
let lastFailAt = 0;
let lastWarnAt = 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function warn(msg) {
  const now = Date.now();
  if (now - lastWarnAt < 60000) return; // 1 分钟内不重复刷日志
  lastWarnAt = now;
  console.warn('[go-music-api] ' + msg);
}

/** 定位可执行文件: 开发环境 vendor/ ; 打包后 extraResources 根目录 */
function exePath() {
  const rel = 'go-music-api.exe';
  const candidates = [
    path.join(__dirname, '..', 'vendor', 'go-music-api', rel),
    process.resourcesPath ? path.join(process.resourcesPath, 'go-music-api', rel) : '',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || '';
}

async function ping(ms = 1500) {
  try {
    const r = await fetch(`${BASE}/api/v1/system/qr_login/sources`, { signal: AbortSignal.timeout(ms) });
    if (!r.ok) return false;
    const j = await r.json();
    return !!(j && j.code === 200);
  } catch (e) {
    return false;
  }
}

/** 启动 sidecar (幂等)。返回是否可用 */
function start() {
  if (DISABLED) return Promise.resolve(false);
  if (ready) return Promise.resolve(true);
  if (starting) return starting;

  starting = (async () => {
    // 1) 外部实例或 8080 已有实例: 直接复用
    if (await ping()) {
      ready = true;
      return true;
    }
    if (EXTERNAL) return false; // 指定了外部地址但不可达, 不再自行拉起

    // 2) 拉起本地 exe
    const exe = exePath();
    if (!exe) {
      warn('未找到 go-music-api.exe (vendor/go-music-api), 相关音源不可用');
      lastFailAt = Date.now();
      return false;
    }
    try {
      child = spawn(exe, [], {
        cwd: path.dirname(exe),
        env: { ...process.env, GIN_MODE: 'release' },
        stdio: 'ignore',
        windowsHide: true,
      });
      child.on('exit', () => {
        child = null;
        ready = false;
      });
      child.on('error', (e) => {
        warn('进程启动失败: ' + e.message);
        child = null;
        ready = false;
      });
      if (child.unref) child.unref();
    } catch (e) {
      warn('进程启动异常: ' + e.message);
      lastFailAt = Date.now();
      return false;
    }

    // 3) 等待就绪 (最多 ~9 秒)
    for (let i = 0; i < 36; i++) {
      await sleep(250);
      if (await ping()) {
        ready = true;
        return true;
      }
    }
    warn(`启动超时 (${BASE} 无响应), 相关音源本次不可用`);
    lastFailAt = Date.now();
    return false;
  })().finally(() => {
    starting = null;
  });

  return starting;
}

/** 请求时确保可用: 未就绪时最多每 20 秒重试一次 */
async function ensure() {
  if (DISABLED) return false;
  if (ready) return true;
  if (starting) return starting;
  if (lastFailAt && Date.now() - lastFailAt < 20000) return false;
  return start();
}

function stop() {
  if (child) {
    try { child.kill(); } catch (e) { /* ignore */ }
    child = null;
  }
  ready = false;
}

function status() {
  return { ready, base: BASE, external: !!EXTERNAL, disabled: DISABLED, supported: [...SUPPORTED] };
}

/* ---------------- HTTP ---------------- */

async function req(pathname, ms = 20000) {
  const r = await fetch(BASE + pathname, { signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  if (!j || j.code !== 200) throw new Error((j && j.msg) || 'unknown error');
  return j.data;
}

/* ---------------- 业务接口 ---------------- */

/** 搜索歌曲 (返回我们内部统一的歌曲结构) */
async function search(name, source, count = 30) {
  if (!SUPPORTED.has(source)) return [];
  if (!(await ensure())) return [];
  try {
    const d = await req(
      `/api/v1/music/search?q=${encodeURIComponent(name)}&type=song&sources=${encodeURIComponent(source)}&limit=${count}`,
      20000
    );
    const songs = (d && d.songs) || [];
    return songs
      .filter((s) => s && s.id && s.source === source)
      .map((s) => ({
        id: String(s.id),
        name: s.name || '',
        artist: s.artist || '',
        album: s.album || '',
        album_id: s.album_id || '',
        pic: s.cover || '',
        duration: s.duration || 0,
        lyric_id: String(s.id),
        actualSource: source,
      }));
  } catch (e) {
    return [];
  }
}

/** 把 go-music-api 的 quality 名称换算成内部 br */
function brFromQuality(quality, bitrate, fallback) {
  const q = String(quality || '').toLowerCase();
  if (/master|hires|hi-res|lossless|sq|flac/.test(q)) return 999;
  if (/320|high|exhigh/.test(q)) return 320;
  if (/192/.test(q)) return 192;
  if (/128|standard/.test(q)) return 128;
  if (bitrate) return Number(bitrate) > 1000 ? 999 : Number(bitrate);
  return fallback;
}

/** 获取播放/下载地址 */
async function getUrl(source, id, br = 320) {
  if (!SUPPORTED.has(source)) return null;
  if (!(await ensure())) return null;
  const quality = br >= 999 ? 'lossless' : br >= 320 ? '320k' : br >= 192 ? '192k' : '128k';
  try {
    const d = await req(
      `/api/v1/music/url?id=${encodeURIComponent(id)}&source=${encodeURIComponent(source)}&quality=${quality}`,
      25000
    );
    if (!d || !d.url) return null;
    return {
      url: d.url,
      br: brFromQuality(d.quality, d.bitrate, br),
      size: d.size || 0,
      quality: d.quality || '',
      ext: d.ext || '',
      actualSource: source,
    };
  } catch (e) {
    return null;
  }
}

/** 获取歌词 (LRC) */
async function getLyric(source, id) {
  if (!SUPPORTED.has(source)) return { lyric: '', tlyric: '' };
  if (!(await ensure())) return { lyric: '', tlyric: '' };
  try {
    const d = await req(`/api/v1/music/lyric?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}`, 15000);
    return { lyric: (d && d.lyric) || '', tlyric: (d && d.tlyric) || '' };
  } catch (e) {
    return { lyric: '', tlyric: '' };
  }
}

module.exports = {
  SUPPORTED,
  start,
  stop,
  ensure,
  ping,
  status,
  search,
  getUrl,
  getLyric,
};
