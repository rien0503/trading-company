// 확률표 검증: 지난 60일 중 하루하루를 "오늘"이라 치고 예측한 뒤 실제 결과와 비교한다
load('public/engine.js');
const E = globalThis.Engine, rows = {};
for (const { symbol } of JSON.parse(readFile('watchlist.json'))) {
  const d = JSON.parse(readFile(`public/data/${symbol}.json`)), days = {};
  if (d.kind === 'future') continue;
  d.m5.forEach(b => (days[Math.floor(b[0] / 86400)] ||= []).push(b));
  const keys = Object.keys(days).map(Number).slice(5, -1);
  for (const day of keys) for (const at of [0, 36]) for (const w of [15, 30, 60, 120]) {
    const bars = days[day].slice(at); if (bars.length < 30) continue;
    const hist = d.daily.filter(b => b[0] / 86400 < day), entry = bars[0][1];
    if (hist.length < w) continue; // 상장한 지 얼마 안 된 종목
    const sd = Math.sqrt(hist.slice(-w).reduce((a, b) => a + E.dayVar(b), 0) / w), stop = entry * (1 - 0.35 * sd), target = entry * (1 + 1.05 * sd);
    // 벽시계 시각을 실제 시각으로: 현지 정오 기준 시차를 찾는다
    let now = bars[0][0] * 1000; const off = [9, -4, -5].find(h => { const s = E.sessionInfo(d.tz, now - h * 3600e3); return s.day === day && Math.abs(s.startMin - (bars[0][0] % 86400) / 60) < 1 && s.live; });
    const r = E.simulate({ ...d, daily: hist }, { entry, target, stop, window: w, now: now - off * 3600e3, paths: 1000, seed: day });
    let res = 'none';
    for (const b of bars) { const u = b[2] >= target, l = b[3] <= stop; if (l) { res = 'stop'; break; } if (u) { res = 'target'; break; } }
    const c = rows[w] ||= { n: 0, p: [0, 0, 0], a: [0, 0, 0] };
    c.n++; ['target', 'stop', 'none'].forEach((k, i) => { c.p[i] += r[k]; c.a[i] += res === k; });
  }
}
const pc = x => (100 * x).toFixed(1) + '%';
for (const w in rows) { const c = rows[w]; print(`${w}일 (${c.n}건) 예측 목표/손절/미도달 ${c.p.map(x => pc(x / c.n)).join(' ')} | 실제 ${c.a.map(x => pc(x / c.n)).join(' ')}`); }
