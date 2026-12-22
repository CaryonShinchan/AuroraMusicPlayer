/* ============================================================
   本地配置读写 (data/config.json)
   目前用于保存 QQ 音乐登录 Cookie 等需要用户自填的凭据
   ============================================================ */
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DIR, 'config.json');

let cache = null;

function ensureDir() {
  try {
    if (!fs.existsSync(DIR)) fs.mkdirSync(DIR, { recursive: true });
  } catch (e) {}
}

function readAll() {
  if (cache) return cache;
  try {
    const raw = fs.readFileSync(FILE, 'utf8');
    cache = JSON.parse(raw) || {};
  } catch (e) {
    cache = {};
  }
  return cache;
}

function writeAll(obj) {
  ensureDir();
  cache = obj || {};
  try {
    fs.writeFileSync(FILE, JSON.stringify(cache, null, 2), 'utf8');
    return true;
  } catch (e) {
    return false;
  }
}

function get(key, fallback = '') {
  const all = readAll();
  return all[key] === undefined ? fallback : all[key];
}

function set(key, value) {
  const all = readAll();
  if (value === null || value === undefined || value === '') delete all[key];
  else all[key] = value;
  return writeAll(all);
}

/** 把 Cookie 字符串解析成对象 */
function parseCookie(str) {
  const out = {};
  String(str || '')
    .split(';')
    .forEach((part) => {
      const i = part.indexOf('=');
      if (i < 0) return;
      const k = part.slice(0, i).trim();
      const v = part.slice(i + 1).trim();
      if (k) out[k] = v;
    });
  return out;
}

/** 从 Cookie 中取 QQ 号 (uin); 兼容 uin=123 / uin=o0123 / wxuin= */
function extractUin(cookieStr) {
  const c = parseCookie(cookieStr);
  let uin = c.uin || c.p_uin || c.wxuin || c.luin || '';
  uin = String(uin).trim();
  if (!uin) return '';
  // o0 开头的 openid 形式: 取数字部分
  const m = uin.match(/\d{5,}/);
  return m ? m[0] : uin;
}

/** 掩码显示, 用于前端回显 (不暴露完整 Cookie) */
function maskCookie(str) {
  const s = String(str || '');
  if (!s) return '';
  if (s.length <= 24) return s.slice(0, 4) + '****';
  return s.slice(0, 12) + '****' + s.slice(-8);
}

module.exports = { get, set, readAll, writeAll, parseCookie, extractUin, maskCookie };
