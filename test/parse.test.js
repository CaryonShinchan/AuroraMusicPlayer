/**
 * 本地音频元数据解析单元测试 (自包含, 无需联网)
 * 运行: node test/parse.test.js
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

// 1) 加载浏览器脚本 (提供 window 垫片)
global.window = {};
const code = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'audio-meta.js'), 'utf8');
// eslint-disable-next-line no-eval
eval(code);
const parseAudioMeta = global.window.parseAudioMeta;
assert(typeof parseAudioMeta === 'function', 'parseAudioMeta 未导出');

function fileLike(buf) {
  return {
    size: buf.length,
    slice: (a, b) => {
      const s = buf.subarray(a, b === undefined ? buf.length : b);
      return { arrayBuffer: async () => s.buffer.slice(s.byteOffset, s.byteOffset + s.length) };
    },
  };
}

/* ---------- 构造 ID3v2.3 测试文件 ---------- */
function syncsafe(n) {
  return Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
}
function id3Frame(id, text) {
  const payload = Buffer.concat([Buffer.from([3]), Buffer.from(text, 'utf8')]); // enc=3 UTF-8
  const size = Buffer.alloc(4);
  size.writeUInt32BE(payload.length, 0);
  return Buffer.concat([Buffer.from(id, 'ascii'), size, Buffer.from([0, 0]), payload]);
}
function buildMp3() {
  const frames = Buffer.concat([
    id3Frame('TIT2', '测试歌曲'),
    id3Frame('TPE1', '测试歌手'),
    id3Frame('TALB', '测试专辑'),
  ]);
  const header = Buffer.concat([Buffer.from('ID3', 'ascii'), Buffer.from([3, 0, 0]), syncsafe(frames.length)]);
  return Buffer.concat([header, frames, Buffer.alloc(64)]); // 尾部填充模拟音频
}

/* ---------- 构造 FLAC 测试文件 ---------- */
function flacBlock(type, data, last) {
  const header = Buffer.alloc(4);
  header[0] = (last ? 0x80 : 0) | (type & 0x7f);
  header.writeUIntBE(data.length, 1, 3);
  return Buffer.concat([header, data]);
}
function vorbisComment(pairs) {
  const parts = [];
  const vendor = Buffer.from('test', 'utf8');
  const vl = Buffer.alloc(4); vl.writeUInt32LE(vendor.length, 0);
  const cnt = Buffer.alloc(4); cnt.writeUInt32LE(pairs.length, 0);
  parts.push(vl, vendor, cnt);
  for (const [k, v] of pairs) {
    const s = Buffer.from(`${k}=${v}`, 'utf8');
    const l = Buffer.alloc(4); l.writeUInt32LE(s.length, 0);
    parts.push(l, s);
  }
  return Buffer.concat(parts);
}
function pictureBlock(mime, data) {
  const ptype = Buffer.alloc(4); ptype.writeUInt32BE(3, 0);
  const mb = Buffer.from(mime, 'latin1');
  const mlen = Buffer.alloc(4); mlen.writeUInt32BE(mb.length, 0);
  const desc = Buffer.alloc(0);
  const dlen = Buffer.alloc(4); dlen.writeUInt32BE(0, 0);
  const zeros = Buffer.alloc(16); // width/height/depth/colors
  const dl = Buffer.alloc(4); dl.writeUInt32BE(data.length, 0);
  return Buffer.concat([ptype, mlen, mb, dlen, desc, zeros, dl, data]);
}
function buildFlac() {
  const vc = vorbisComment([['TITLE', 'FLAC歌名'], ['ARTIST', 'FLAC歌手'], ['ALBUM', 'FLAC专辑'], ['LYRICS', '[00:00.00]hi']]);
  const bogusJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9, 0x00, 0x01, 0x02, 0x03]); // 8 字节假 JPEG
  const pic = pictureBlock('image/jpeg', bogusJpeg);
  return Buffer.concat([
    Buffer.from('fLaC', 'ascii'),
    flacBlock(4, vc, false),
    flacBlock(6, pic, true),
    Buffer.alloc(32),
  ]);
}

(async () => {
  let pass = 0;
  async function run(name, buf, checks) {
    const m = await parseAudioMeta(fileLike(buf));
    checks(m);
    console.log('  ✓', name);
    pass++;
  }

  console.log('本地音频元数据解析测试:');
  await run('MP3 (ID3v2.3)', buildMp3(), (m) => {
    assert.strictEqual(m.title, '测试歌曲');
    assert.strictEqual(m.artist, '测试歌手');
    assert.strictEqual(m.album, '测试专辑');
  });
  await run('FLAC (Vorbis + PICTURE)', buildFlac(), (m) => {
    assert.strictEqual(m.title, 'FLAC歌名');
    assert.strictEqual(m.artist, 'FLAC歌手');
    assert.strictEqual(m.album, 'FLAC专辑');
    assert.ok(m.lyrics.includes('hi'), '歌词应含 hi');
    assert.ok(m.picture && m.picture.length === 8, '封面应为 8 字节');
    assert.strictEqual(m.pictureMime, 'image/jpeg');
  });

  console.log(`\n全部通过: ${pass} 项`);
})().catch((e) => {
  console.error('测试失败:', e.message);
  process.exit(1);
});
