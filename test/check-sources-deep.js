/* 深度音源体检: 搜索 -> 取地址(320K/无损) -> 真实拉取音频头, 校验是否可播、是否真无损 */
const BASE = 'http://127.0.0.1:3000';
const KEYWORD = process.argv[2] || '海阔天空';

const SOURCES = [
  ['netease', '网易云'],
  ['tencent', 'QQ音乐'],
  ['kuwo', '酷我'],
  ['joox', 'JOOX'],
  ['migu', '咪咕'],
  ['kugou', '酷狗'],
  ['bilibili', 'B站'],
  ['tidal', 'Tidal'],
  ['qobuz', 'Qobuz'],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJSON(path, ms = 25000) {
  const t0 = Date.now();
  const r = await fetch(BASE + path, { signal: AbortSignal.timeout(ms) });
  const txt = await r.text();
  let j = null;
  try { j = JSON.parse(txt); } catch (e) {}
  return { status: r.status, json: j, text: txt, ms: Date.now() - t0 };
}

function magic(buf) {
  if (!buf || buf.length < 4) return '空';
  const h = buf.subarray(0, 4).toString('hex');
  if (h.startsWith('664c6143')) return 'FLAC';
  if (h.startsWith('494433')) return 'MP3(ID3)';
  if (h.startsWith('fff')) return 'MP3';
  if (h.startsWith('4f676753')) return 'OGG';
  if (h.startsWith('00000018') || h.startsWith('00000020')) return 'M4A';
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') return 'M4A';
  return '?' + h.slice(0, 8);
}

/* 真实拉取音频头部, 判断能否播放 */
async function probeAudio(url) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, {
      headers: { Range: 'bytes=0-65535', 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(20000),
      redirect: 'follow',
    });
    const buf = Buffer.from(await r.arrayBuffer());
    let host = '';
    try { host = new URL(r.url).host; } catch (e) {}
    return {
      ok: r.ok && buf.length > 1000,
      status: r.status,
      type: (r.headers.get('content-type') || '').split(';')[0],
      len: r.headers.get('content-range') || r.headers.get('content-length') || '',
      fmt: magic(buf),
      host,
      bytes: buf.length,
      ms: Date.now() - t0,
    };
  } catch (e) {
    return { ok: false, status: 'ERR', err: e.message.slice(0, 60), ms: Date.now() - t0 };
  }
}

const pad = (s, n) => {
  const str = String(s == null ? '' : s);
  return str + ' '.repeat(Math.max(0, n - [...str].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 2 : 1), 0)));
};

(async () => {
  const rows = [];
  for (const [id, label] of SOURCES) {
    const row = { id, label, search: '-', n: 0, first: '', q320: '', q999: '', play: '', host: '', note: '' };
    try {
      const s = await getJSON(`/api/search?name=${encodeURIComponent(KEYWORD)}&source=${id}&count=5`);
      if (s.status !== 200 || !s.json || s.json.code !== 0) {
        row.search = 'FAIL';
        row.note = String((s.json && (s.json.error || s.json.code)) || `HTTP ${s.status}`).slice(0, 60);
        rows.push(row);
        console.log(`${pad(label, 8)} 搜索 FAIL  ${row.note}`);
        continue;
      }
      const list = s.json.data || [];
      row.n = list.length;
      row.search = list.length ? 'OK' : 'EMPTY';
      if (!list.length) { rows.push(row); console.log(`${pad(label, 8)} 搜索 EMPTY`); continue; }

      const f = list[0];
      row.first = `${f.name} - ${f.artist}`.slice(0, 30);

      const mk = (br) => `/api/url?source=${id}&id=${encodeURIComponent(f.id)}&br=${br}` +
        `&name=${encodeURIComponent(f.name)}&artist=${encodeURIComponent(f.artist)}&duration=${f.duration || ''}`;

      // 320K
      const u320 = await getJSON(mk(320));
      const d320 = u320.json && u320.json.data;
      if (d320 && d320.url) {
        const p = await probeAudio(d320.url);
        row.q320 = p.ok ? `OK(${p.fmt})` : `坏(${p.status})`;
        row.play = p.ok ? 'OK' : 'FAIL';
        row.host = p.host;
        row.note = p.ok ? `${p.type} ${p.bytes}B` : (p.err || '');
      } else {
        row.q320 = '无地址';
        row.play = 'FAIL';
        row.note = String((d320 && (d320.reason || d320.message)) || '').slice(0, 50);
      }

      await sleep(400);

      // 无损
      const u999 = await getJSON(mk(999));
      const d999 = u999.json && u999.json.data;
      if (d999 && d999.url) {
        const p9 = await probeAudio(d999.url);
        row.q999 = p9.ok ? `OK(${p9.fmt})` : `坏(${p9.status})`;
      } else {
        row.q999 = '无';
      }

      rows.push(row);
      console.log(
        `${pad(label, 8)} 搜索:${pad(row.search, 4)} ${pad(row.n + '条', 5)} ` +
        `320K:${pad(row.q320, 10)} 无损:${pad(row.q999, 10)} ${pad(row.host, 26)} ${row.note}`
      );
    } catch (e) {
      row.note = String(e.message).slice(0, 60);
      rows.push(row);
      console.log(`${pad(label, 8)} 异常 ${row.note}`);
    }
    await sleep(500);
  }

  console.log('\n—— 汇总 ——');
  for (const r of rows) {
    const flag = r.play === 'OK' ? '✅' : r.search === 'OK' ? '⚠️' : '❌';
    console.log(`${flag} ${pad(r.label, 8)} ${r.search === 'OK' ? '能搜' : '搜索失败'} / ${r.play === 'OK' ? '能播' : '不能播'} / 无损:${r.q999 || '无'}`);
  }
})();
