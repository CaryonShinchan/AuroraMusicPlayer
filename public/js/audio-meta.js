/* ============================================================
   本地音频元数据解析 (MP3 ID3v2/ID3v1 + FLAC Vorbis/PICTURE)
   暴露 window.parseAudioMeta(fileLike) -> {title,artist,album,picture,pictureMime,lyrics}
   ============================================================ */
(function () {
  "use strict";
/* 本地文件元数据解析: 支持 MP3(ID3v2/ID3v1) 与 FLAC(Vorbis Comment + Picture) */
function readSyncsafe(b, o) { return ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f); }
function readU32BE(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }
function readU32LE(b, o) { return ((b[o]) | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
function decodeTextBytes(bytes, encoding) {
  try {
    bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (encoding === 1) {
      if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2)).replace(/\0+$/g, '').trim();
      if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2)).replace(/\0+$/g, '').trim();
      return new TextDecoder('utf-16le').decode(bytes).replace(/\0+$/g, '').trim();
    }
    if (encoding === 2) return new TextDecoder('utf-16be').decode(bytes).replace(/\0+$/g, '').trim();
    if (encoding === 3) return new TextDecoder('utf-8').decode(bytes).replace(/\0+$/g, '').trim();
    // 0 = ISO-8859-1, 中文标签常见 GBK
    try { return new TextDecoder('gbk', { fatal: false }).decode(bytes).replace(/\0+$/g, '').trim(); }
    catch (e) { return new TextDecoder('utf-8').decode(bytes).replace(/\0+$/g, '').trim(); }
  } catch (e) { return ''; }
}
async function parseId3v2(file) {
  const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
  if (head[0] !== 0x49 || head[1] !== 0x44 || head[2] !== 0x33) return null;
  const minor = head[3];
  const tagSize = readSyncsafe(head, 6);
  const total = Math.min(tagSize + 10, 8 * 1024 * 1024);
  const buf = new Uint8Array(await file.slice(0, total).arrayBuffer());
  const out = { title: '', artist: '', album: '', picture: null, pictureMime: '', lyrics: '' };
  let pos = 10;
  while (pos + 10 <= buf.length) {
    const id = String.fromCharCode(buf[pos], buf[pos + 1], buf[pos + 2], buf[pos + 3]);
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const fsize = minor >= 4 ? readSyncsafe(buf, pos + 4) : readU32BE(buf, pos + 4);
    const dstart = pos + 10;
    if (fsize <= 0 || dstart + fsize > buf.length) break;
    const data = buf.subarray(dstart, dstart + fsize);
    try {
      if (id === 'TIT2') out.title = decodeTextBytes(data.subarray(1), data[0]);
      else if (id === 'TPE1') out.artist = decodeTextBytes(data.subarray(1), data[0]);
      else if (id === 'TALB') out.album = decodeTextBytes(data.subarray(1), data[0]);
      else if (id === 'APIC') {
        const enc = data[0];
        let p = 1, me = p;
        while (me < data.length && data[me] !== 0) me++;
        const mime = new TextDecoder('latin1').decode(data.subarray(p, me)); p = me + 1;
        p++; // picture type
        if (enc === 1 || enc === 2) { while (p + 1 < data.length && !(data[p] === 0 && data[p + 1] === 0)) p += 2; p += 2; }
        else { while (p < data.length && data[p] !== 0) p++; p++; }
        out.picture = data.subarray(p);
        out.pictureMime = mime || 'image/jpeg';
      } else if (id === 'USLT') {
        const enc = data[0];
        let p = 4; // encoding + 3 字节语言
        if (enc === 1 || enc === 2) { while (p + 1 < data.length && !(data[p] === 0 && data[p + 1] === 0)) p += 2; p += 2; }
        else { while (p < data.length && data[p] !== 0) p++; p++; }
        out.lyrics = decodeTextBytes(data.subarray(p), enc);
      }
    } catch (e) { /* 跳过异常帧 */ }
    pos = dstart + fsize;
  }
  return out;
}
async function parseFlacMeta(file) {
  const total = Math.min(file.size, 8 * 1024 * 1024);
  const buf = new Uint8Array(await file.slice(0, total).arrayBuffer());
  if (!(buf[0] === 0x66 && buf[1] === 0x4c && buf[2] === 0x61 && buf[3] === 0x43)) return null;
  const out = { title: '', artist: '', album: '', picture: null, pictureMime: '', lyrics: '' };
  let pos = 4;
  while (pos + 4 <= buf.length) {
    const header = buf[pos];
    const last = (header & 0x80) !== 0;
    const type = header & 0x7f;
    const len = (buf[pos + 1] << 16) | (buf[pos + 2] << 8) | buf[pos + 3];
    const dstart = pos + 4;
    if (dstart + len > buf.length) break;
    const data = buf.subarray(dstart, dstart + len);
    try {
      if (type === 4) {
        let p = 0;
        const vlen = readU32LE(data, p); p += 4 + vlen;
        const count = readU32LE(data, p); p += 4;
        for (let i = 0; i < count && p + 4 <= data.length; i++) {
          const clen = readU32LE(data, p); p += 4;
          const s = new TextDecoder('utf-8').decode(data.subarray(p, p + clen)); p += clen;
          const eq = s.indexOf('=');
          if (eq < 0) continue;
          const k = s.slice(0, eq).toUpperCase();
          const v = s.slice(eq + 1);
          if (k === 'TITLE') out.title = v;
          else if (k === 'ARTIST') out.artist = v;
          else if (k === 'ALBUM') out.album = v;
          else if (k === 'LYRICS' || k === 'UNSYNCEDLYRICS') out.lyrics = v;
        }
      } else if (type === 6) {
        let p = 4; // 跳过 picture type
        const mlen = readU32BE(data, p); p += 4;
        const mime = new TextDecoder('latin1').decode(data.subarray(p, p + mlen)); p += mlen;
        const dlen = readU32BE(data, p); p += 4;
        p += dlen; // 跳过描述
        p += 16; // width/height/depth/colors 各 4 字节
        const datalen = readU32BE(data, p); p += 4;
        out.picture = data.subarray(p, p + datalen);
        out.pictureMime = mime || 'image/jpeg';
      }
    } catch (e) { /* ignore */ }
    pos = dstart + len;
    if (last) break;
  }
  return out;
}
async function parseId3v1(file) {
  if (file.size < 128) return null;
  const tail = new Uint8Array(await file.slice(file.size - 128).arrayBuffer());
  if (!(tail[0] === 0x54 && tail[1] === 0x41 && tail[2] === 0x47)) return null;
  const dec = (b) => decodeTextBytes(b, 0);
  return { title: dec(tail.subarray(3, 33)), artist: dec(tail.subarray(33, 63)), album: dec(tail.subarray(63, 93)), picture: null, pictureMime: '', lyrics: '' };
}
async function parseAudioMeta(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (head[0] === 0x66 && head[1] === 0x4c && head[2] === 0x61 && head[3] === 0x43) {
      return (await parseFlacMeta(file)) || (await parseId3v1(file));
    }
    if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) {
      return (await parseId3v2(file)) || (await parseId3v1(file));
    }
    return await parseId3v1(file);
  } catch (e) { return null; }
}
  window.parseAudioMeta = parseAudioMeta;
})();
