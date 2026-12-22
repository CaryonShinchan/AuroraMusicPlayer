/* 音源健康检查: 逐源搜索 + 取播放地址, 输出可用性报告 */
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

async function get(path, ms = 20000) {
  const t0 = Date.now();
  const r = await fetch(BASE + path, { signal: AbortSignal.timeout(ms) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) {}
  return { status: r.status, json, text, ms: Date.now() - t0 };
}

const pad = (s, n) => String(s).padEnd(n, ' ');

(async () => {
  const rows = [];
  for (const [id, label] of SOURCES) {
    const row = { id, label, search: '', n: 0, first: '', play: '', ms: 0, note: '' };
    try {
      const s = await get(`/api/search?name=${encodeURIComponent(KEYWORD)}&source=${id}&count=5`);
      row.ms = s.ms;
      if (s.status !== 200 || !s.json || s.json.code !== 0) {
        row.search = 'FAIL';
        row.note = (s.json && (s.json.error || s.json.code)) || `HTTP ${s.status}`;
        row.note = String(row.note).slice(0, 90);
        rows.push(row);
        continue;
      }
      const list = s.json.data || [];
      row.n = list.length;
      row.search = list.length ? 'OK' : 'EMPTY';
      if (!list.length) { rows.push(row); continue; }

      const first = list[0];
      row.first = `${first.name} - ${first.artist}`.slice(0, 34);
      const u = await get(
        `/api/url?source=${id}&id=${encodeURIComponent(first.id)}&br=320` +
        `&name=${encodeURIComponent(first.name)}&artist=${encodeURIComponent(first.artist)}` +
        `&duration=${first.duration || ''}`
      );
      const d = u.json && u.json.data;
      if (u.status === 200 && d && d.url) {
        row.play = 'OK';
        const real = d.actualSource && d.actualSource !== id ? ` → 实际${d.actualSource}` : '';
        row.note = `${d.format || '?'} ${d.br || ''}${real}${d.approximateVersion ? ' (近似版本)' : ''}`;
      } else {
        row.play = 'FAIL';
        row.note = (d && (d.reason || d.message)) || (u.json && u.json.error) || `HTTP ${u.status}`;
        row.note = String(row.note).slice(0, 90);
      }
    } catch (e) {
      row.search = row.search || 'ERR';
      row.note = String(e.message).slice(0, 90);
    }
    rows.push(row);
    console.log(`${pad(row.label, 8)} 搜索:${pad(row.search, 6)} ${pad(row.n + '条', 5)} 播放:${pad(row.play, 5)} ${row.ms}ms  ${row.note}`);
  }

  const ok = rows.filter((r) => r.play === 'OK' && !/→ 实际/.test(r.note));
  const degraded = rows.filter((r) => r.play === 'OK' && /→ 实际/.test(r.note));
  const searchOnly = rows.filter((r) => r.search === 'OK' && r.play !== 'OK');
  console.log(`\n可用(能搜能播): ${ok.map((r) => r.label).join('、') || '无'}`);
  console.log(`仅能搜索: ${searchOnly.map((r) => r.label).join('、') || '无'}`);
  console.log(`完全不可用: ${rows.filter((r) => r.search !== 'OK').map((r) => r.label).join('、') || '无'}`);
})();
