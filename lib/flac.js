/**
 * FLAC 元数据嵌入工具
 * 向 FLAC 音频文件写入 Vorbis Comment (标题/歌手/专辑/歌词) 与 PICTURE 块 (封面)。
 * 纯 JS 实现, 不依赖外部二进制 (metaflac 等), 兼容 Windows / macOS / Linux。
 *
 * FLAC 结构:
 *   "fLaC" + [metadata blocks] + [audio frames]
 * 每个 metadata block:
 *   [1 字节] bit7=是否最后一块, bit0-6=块类型
 *   [3 字节] 块长度 (大端)
 *   [N 字节] 数据
 * 块类型: 0=STREAMINFO 1=PADDING 2=APPLICATION 3=SEEKTABLE 4=VORBIS_COMMENT 5=CUESHEET 6=PICTURE
 */

const BLOCK_STREAMINFO = 0;
const BLOCK_PADDING = 1;
const BLOCK_SEEKTABLE = 3;
const BLOCK_VORBIS_COMMENT = 4;
const BLOCK_PICTURE = 6;

function isFlac(buf) {
  return buf && buf.length >= 4 && buf.toString('ascii', 0, 4) === 'fLaC';
}

/** 读取 uint32 大端 */
function readU32BE(buf, offset) {
  return buf.readUInt32BE(offset);
}

/** 写入 uint32 大端 */
function writeU32BE(value) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(value >>> 0, 0);
  return b;
}

/** 写入 uint32 小端 (Vorbis 用) */
function writeU32LE(value) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(value >>> 0, 0);
  return b;
}

/** 构造 Vorbis Comment 块数据 */
function buildVorbisComment(comments) {
  const vendor = 'Aurora Music Player';
  const parts = [];

  // vendor string
  const vendorBuf = Buffer.from(vendor, 'utf8');
  parts.push(writeU32LE(vendorBuf.length), vendorBuf);

  // comment list
  const list = [];
  for (const [key, value] of comments) {
    if (value == null || value === '') continue;
    const entry = Buffer.from(`${key}=${value}`, 'utf8');
    list.push(entry);
  }
  parts.push(writeU32LE(list.length));
  for (const entry of list) {
    parts.push(writeU32LE(entry.length), entry);
  }
  return Buffer.concat(parts);
}

/** 构造 PICTURE 块数据 (type=3 封面) */
function buildPicture(coverBuffer, mime, description = '') {
  const parts = [];
  parts.push(writeU32BE(3)); // picture type: 3 = front cover

  const mimeBuf = Buffer.from(mime || 'image/jpeg', 'ascii');
  parts.push(writeU32BE(mimeBuf.length), mimeBuf);

  const descBuf = Buffer.from(description, 'utf8');
  parts.push(writeU32BE(descBuf.length), descBuf);

  parts.push(writeU32BE(0)); // width (未知)
  parts.push(writeU32BE(0)); // height (未知)
  parts.push(writeU32BE(24)); // color depth
  parts.push(writeU32BE(0)); // indexed colors

  parts.push(writeU32BE(coverBuffer.length), coverBuffer);
  return Buffer.concat(parts);
}

/**
 * 向 FLAC 文件嵌入元数据
 * @param {Buffer} flacBuffer 原始 FLAC 文件
 * @param {Object} meta { title, artist, album, lyrics, coverBuffer, coverMime }
 * @returns {Buffer} 处理后的 FLAC 文件
 */
function embedFlacMeta(flacBuffer, meta) {
  if (!isFlac(flacBuffer)) {
    throw new Error('不是有效的 FLAC 文件');
  }

  const meta0 = meta || {};
  const offset = 4; // 跳过 "fLaC"
  const blocks = [];
  let pos = offset;
  let lastFlag = false;
  let hasStreaminfo = false;

  // 解析所有 metadata blocks
  while (pos + 4 <= flacBuffer.length) {
    const header = flacBuffer[pos];
    lastFlag = (header & 0x80) !== 0;
    const type = header & 0x7f;
    const length = flacBuffer.readUIntBE(pos + 1, 3);
    const dataStart = pos + 4;
    const dataEnd = dataStart + length;
    if (dataEnd > flacBuffer.length) break; // 防御

    const data = flacBuffer.subarray(dataStart, dataEnd);
    blocks.push({ type, data, last: lastFlag });

    if (type === BLOCK_STREAMINFO) hasStreaminfo = true;
    pos = dataEnd;
    if (lastFlag) break;
  }

  const audioStart = pos; // 音频帧起始位置

  // 保留的块: STREAMINFO + SEEKTABLE + APPLICATION (去掉旧的 VORBIS_COMMENT / PICTURE / PADDING)
  const kept = blocks.filter(
    (b) => b.type !== BLOCK_VORBIS_COMMENT && b.type !== BLOCK_PICTURE && b.type !== BLOCK_PADDING
  );

  // 构造注释
  const comments = [
    ['TITLE', meta.title],
    ['ARTIST', meta.artist],
    ['ALBUM', meta.album],
    ['LYRICS', meta.lyrics],
  ];
  const vorbisData = buildVorbisComment(comments);

  const newBlocks = [];
  // 先放 STREAMINFO (必须在最前)
  for (const b of kept) {
    if (b.type === BLOCK_STREAMINFO) newBlocks.push(b);
  }
  // 其余保留块
  for (const b of kept) {
    if (b.type !== BLOCK_STREAMINFO) newBlocks.push(b);
  }
  // VORBIS_COMMENT
  newBlocks.push({ type: BLOCK_VORBIS_COMMENT, data: vorbisData, last: false });
  // PICTURE (封面)
  if (meta.coverBuffer && meta.coverBuffer.length > 0) {
    const picData = buildPicture(meta.coverBuffer, meta.coverMime || 'image/jpeg');
    newBlocks.push({ type: BLOCK_PICTURE, data: picData, last: false });
  }

  // 组装
  const outParts = [Buffer.from('fLaC', 'ascii')];
  const n = newBlocks.length;
  for (let i = 0; i < n; i++) {
    const b = newBlocks[i];
    const isLast = i === n - 1;
    const headerByte = (isLast ? 0x80 : 0x00) | b.type;
    const header = Buffer.alloc(4);
    header[0] = headerByte;
    header.writeUIntBE(b.data.length, 1, 3);
    outParts.push(header, b.data);
  }
  // 音频帧
  outParts.push(flacBuffer.subarray(audioStart));

  return Buffer.concat(outParts);
}

module.exports = { embedFlacMeta, isFlac };
