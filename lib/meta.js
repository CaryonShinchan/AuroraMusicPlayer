/**
 * 音频元数据嵌入统一入口
 * FLAC -> 自定义 Vorbis Comment + PICTURE
 * MP3  -> node-id3 (ID3v2: APIC 封面 + USLT 歌词 + 文本帧)
 */

const NodeID3 = require('node-id3');
const { embedFlacMeta } = require('./flac');

/**
 * @param {Buffer} audioBuffer 音频文件
 * @param {string} ext 文件扩展名 ('flac' | 'mp3')
 * @param {Object} meta { title, artist, album, lyrics, coverBuffer, coverMime }
 * @returns {Buffer}
 */
function embedMeta(audioBuffer, ext, meta) {
  if (ext === 'flac') {
    return embedFlacMeta(audioBuffer, meta);
  }
  if (ext === 'mp3') {
    return embedMp3Meta(audioBuffer, meta);
  }
  return audioBuffer;
}

function embedMp3Meta(audioBuffer, meta) {
  const tags = {
    title: meta.title || '',
    artist: meta.artist || '',
    album: meta.album || '',
  };
  if (meta.coverBuffer && meta.coverBuffer.length > 0) {
    tags.image = {
      mime: meta.coverMime || 'image/jpeg',
      type: { id: 3, name: 'front cover' },
      description: 'cover',
      imageBuffer: meta.coverBuffer,
    };
  }
  if (meta.lyrics) {
    tags.unsynchronisedLyrics = {
      language: 'zho',
      text: meta.lyrics,
    };
  }
  try {
    return NodeID3.write(tags, audioBuffer);
  } catch (e) {
    // 写入失败时回退为原始音频
    return audioBuffer;
  }
}

/** 根据字节判断图片 MIME 类型 */
function detectMime(buf) {
  if (!buf || buf.length < 12) return 'image/jpeg';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf[0] === 0x47 && buf[1] === 0x49) return 'image/gif';
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) return 'image/webp';
  return 'image/jpeg';
}

module.exports = { embedMeta, detectMime };
