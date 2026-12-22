/* ============================================================
   音频时长 / 品质探测
   通过 Range 请求读取文件头部, 解析 FLAC / MP3 的时长与码率
   (搜索接口不返回这些信息, 这里按需探测并缓存)
   ============================================================ */
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const CACHE_TTL = 6 * 60 * 60 * 1000; // 6 小时
const cache = new Map(); // key -> { v, exp }

function getCached(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.exp) {
    cache.delete(key);
    return null;
  }
  return hit.v;
}

function setCached(key, v) {
  if (cache.size > 800) cache.clear();
  cache.set(key, { v, exp: Date.now() + CACHE_TTL });
}

/* ---------------- FLAC ---------------- */
function parseFlac(buf, totalBytes) {
  if (buf.length < 42 || buf.toString('ascii', 0, 4) !== 'fLaC') return null;
  const type = buf[4] & 0x7f;
  const len = buf.readUIntBE(5, 3);
  if (type !== 0 || len < 34) return null; // 第一个块必须是 STREAMINFO
  const b = buf.subarray(8, 8 + 34);
  const sampleRate = (b[10] << 12) | (b[11] << 4) | (b[12] >> 4);
  const totalSamples = (b[13] & 0x0f) * 4294967296 + b.readUInt32BE(14);
  if (!sampleRate || !totalSamples) return null;
  const duration = totalSamples / sampleRate;
  // FLAC 码率 = 文件大小 / 时长 (近似, 用于展示)
  const bitrate = totalBytes > 0 ? Math.round((totalBytes * 8) / duration) : 0;
  return { duration: Math.round(duration), format: 'flac', bitrate };
}

/* ---------------- MP3 ---------------- */
const MPEG1_L3_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MPEG2_L3_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const SAMPLE_RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

function parseFrameHeader(buf, i) {
  if (i + 4 > buf.length) return null;
  if (buf[i] !== 0xff || (buf[i + 1] & 0xe0) !== 0xe0) return null;
  const verBits = (buf[i + 1] >> 3) & 0x03; // 3=MPEG1, 2=MPEG2, 0=MPEG2.5
  const layerBits = (buf[i + 1] >> 1) & 0x03; // 1=Layer III
  if (verBits === 1 || layerBits !== 1) return null;
  const brIdx = (buf[i + 2] >> 4) & 0x0f;
  const srIdx = (buf[i + 2] >> 2) & 0x03;
  if (brIdx === 0 || brIdx === 15 || srIdx === 3) return null;
  const isV1 = verBits === 3;
  const bitrate = (isV1 ? MPEG1_L3_BITRATES : MPEG2_L3_BITRATES)[brIdx] * 1000;
  const sampleRate = (SAMPLE_RATES[verBits] || SAMPLE_RATES[3])[srIdx];
  if (!bitrate || !sampleRate) return null;
  return {
    bitrate,
    sampleRate,
    samplesPerFrame: isV1 ? 1152 : 576,
    channelMode: (buf[i + 3] >> 6) & 0x03, // 3 = 单声道
    isV1,
  };
}

function parseMp3(buf, totalBytes) {
  let off = 0;
  if (buf.toString('ascii', 0, 3) === 'ID3') {
    const size =
      ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
    off = 10 + size;
    if (buf[5] & 0x10) off += 10; // footer
  }
  const limit = Math.min(buf.length - 4, off + 200000);
  for (let i = Math.max(0, off); i < limit; i++) {
    if (buf[i] !== 0xff || (buf[i + 1] & 0xe0) !== 0xe0) continue;
    const h = parseFrameHeader(buf, i);
    if (!h) continue;
    // Xing / Info 帧: 首帧前有侧信息
    const sideInfo = h.isV1 ? (h.channelMode === 3 ? 17 : 32) : h.channelMode === 3 ? 9 : 17;
    const xingPos = i + 4 + sideInfo;
    const tag = buf.toString('ascii', xingPos, xingPos + 4);
    let duration = 0;
    if (tag === 'Xing' || tag === 'Info') {
      const flags = buf.readUInt32BE(xingPos + 4);
      if (flags & 0x0001) {
        const frames = buf.readUInt32BE(xingPos + 8);
        if (frames > 0) duration = (frames * h.samplesPerFrame) / h.sampleRate;
      }
    }
    // 无 Xing 头: 按 CBR 码率与文件大小估算
    if (!duration && totalBytes > off) duration = ((totalBytes - off) * 8) / h.bitrate;
    if (!duration || !isFinite(duration)) return null;
    return { duration: Math.round(duration), format: 'mp3', bitrate: h.bitrate };
  }
  return null;
}

/* ---------------- 探测入口 ---------------- */
async function probe(url, timeout = 12000) {
  if (!url) return null;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Range: 'bytes=0-262143' },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeout),
    });
    if (!res.ok && res.status !== 206) return null;

    let total = 0;
    const cr = res.headers.get('content-range') || '';
    const m = cr.match(/\/(\d+)$/);
    if (m) total = parseInt(m[1], 10);
    else total = parseInt(res.headers.get('content-length') || '0', 10) || 0;

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 16) return null;

    const head = buf.toString('ascii', 0, 4);
    let info = null;
    if (head === 'fLaC') info = parseFlac(buf, total);
    else if (buf.toString('ascii', 0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0))
      info = parseMp3(buf, total);

    if (!info || !info.duration || info.duration <= 0) return null;
    return info;
  } catch (e) {
    return null;
  }
}

module.exports = { probe, getCached, setCached };
