'use strict';
// 맥 전용 실시간 차트. 봉 = [한국 벽시계 초, 시, 고, 저, 종, 거래량]
const E = globalThis.Engine, LC = globalThis.LightweightCharts, $ = id => document.getElementById(id);
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const api = async (name, symbol) => {
  const r = await fetch(`/api/${name}${symbol ? '?symbol=' + encodeURIComponent(symbol) : ''}`), d = await r.json();
  if (d.error) throw new Error(d.error);
  return d;
};
const FRAMES = [['1분', 60], ['5분', 300]], KST = 32400;
const IND = { chan: '분봉 추세선', trend: '일봉 추세선', bb: '볼린저밴드', rsi: 'RSI', macd: 'MACD' };
// 분봉 추세선이 생기기 전에 저장한 선택에는 그것을 켜서 더한다
const saved = () => { try { const v = JSON.parse(localStorage.getItem('live:inds2')) || [...(JSON.parse(localStorage.getItem('live:inds')) || ['trend']), 'chan']; return Array.isArray(v) ? v : ['trend', 'chan']; } catch { return ['trend', 'chan']; } };
const S = { inds: saved(), list: [], sym: null, name: '', secs: 60, m1: new Map(), info: null, shown: [], ok: 0, run: 0 };
let chart, candle, volume, overlays = [], trendLines = [], chanSeries = [], chanKey = ''; // overlays = [그림, 종가 목록으로 값을 구하는 함수, 색]
const money = x => S.info.krw ? Math.round(x).toLocaleString('ko-KR') : x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const clock = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

function build() {
  if (chart) chart.remove();
  const up = css('--up'), down = css('--down'), ink = css('--dim'), grid = css('--grid');
  chart = LC.createChart($('chart'), { autoSize: true, layout: { background: { color: css('--card') }, textColor: ink, fontSize: 12, attributionLogo: true, panes: { separatorColor: css('--line') } },
    grid: { vertLines: { color: grid }, horzLines: { color: grid } }, rightPriceScale: { borderVisible: false }, crosshair: { mode: 0 },
    timeScale: { borderVisible: false, timeVisible: true, rightOffset: 6 }, localization: { locale: 'ko-KR' } });
  candle = chart.addSeries(LC.CandlestickSeries, { upColor: up, downColor: down, wickUpColor: up, wickDownColor: down, borderVisible: false, priceFormat: { type: 'custom', minMove: S.info.krw ? 1 : 0.01, formatter: money } });
  const on = k => S.inds.includes(k), plain = { lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };
  const digits = d => ({ priceFormat: { type: 'custom', minMove: 10 ** -d, formatter: x => x.toFixed(d) } });
  const line = (calc, color, pane = 0, o = {}) => { const s = chart.addSeries(LC.LineSeries, { ...plain, color, ...o }, pane); overlays.push([s, calc]); return s; };
  overlays = []; trendLines = []; chanSeries = []; chanKey = '';
  [[5, '#e08a00'], [20, '#0f9d8a'], [60, '#9b51e0']].forEach(([n, color]) => line(C => E.sma(C, n), color));
  if (on('bb')) for (const k of ['upper', 'mid', 'lower']) line(C => E.bollinger(C)[k], ink, 0, { lineStyle: k === 'mid' ? 2 : 0 });
  volume = chart.addSeries(LC.HistogramSeries, { priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false }, 1);
  let pane = 2;
  if (on('rsi')) { const s = line(C => E.rsi(C), '#9b51e0', pane++, { title: 'RSI', lastValueVisible: true, ...digits(1) });
    for (const price of [70, 30]) s.createPriceLine({ price, color: ink, lineWidth: 1, lineStyle: 2, axisLabelVisible: false }); }
  if (on('macd')) { const d = digits(S.info.krw ? 0 : 3);
    overlays.push([chart.addSeries(LC.HistogramSeries, { priceLineVisible: false, lastValueVisible: false, ...d }, pane), C => E.macd(C).hist, v => (v >= 0 ? up : down) + '88']);
    line(C => E.macd(C).line, '#0f9d8a', pane, { title: 'MACD', lastValueVisible: true, ...d }); line(C => E.macd(C).signal, '#e08a00', pane, { title: '신호', lastValueVisible: true, ...d }); }
  chart.panes().forEach((p, i) => p.setStretchFactor(i ? 1 : 4));
  const p = S.info.plan;
  // 팀 가격선은 화면 범위를 늘리지 않는다: 멀면 보이지 않는다
  if (p) [['목표', p.target, up], ['진입', p.entry[1], ink], ['진입', p.entry[0], ink], ['손절', p.stop, down]].forEach(([title, price, color]) => candle.createPriceLine({ price, color, title, lineWidth: 1, lineStyle: 2 }));
  trend(); S.shown = []; paint();
  chart.timeScale().setVisibleLogicalRange({ from: S.shown.length - 120, to: S.shown.length + 6 });
}

// 일봉 추세선은 하루에 값이 하나라 오늘 지나는 가격을 가로선으로만 보여준다
function trend() {
  trendLines.forEach(l => candle.removePriceLine(l)); trendLines = [];
  const t = S.info.trend, note = $('trend'); note.hidden = S.info.delayed || !S.inds.includes('trend');
  if (note.hidden) return;
  if (!t) { note.textContent = t === undefined ? '일봉 추세선: 실시간 프로그램을 껐다가 다시 켜면 볼 수 있어요.' : '이 종목에는 아직 그은 일봉 추세선이 없어요.'; return; }
  const day = t.date && Date.parse(t.date + 'T00:00:00Z') / 1000;
  const found = t.days ? t.lines.map(l => [l.label, E.lineAt(t.days, l, day)]).filter(x => x[1] !== null) : [];
  if (!found.length) { note.textContent = '일봉 추세선: 오늘 지나는 가격을 확인하지 못해 표시하지 않았어요.'; return; }
  trendLines = found.map(([label, price]) => candle.createPriceLine({ price, color: css('--ink'), title: label.replace(/ \(.*/, ''), lineWidth: 2, lineStyle: 0 }));
  note.textContent = `일봉 추세선이 ${+t.date.slice(5, 7)}월 ${+t.date.slice(8)}일에 지나는 가격: ${found.map(([l, p]) => `${l} ${money(p)}`).join(', ')}. 하루에 한 번 바뀌어요. 현재가와 멀면 차트에는 보이지 않아요.`;
}

// 분봉 추세선(1분·5분): 다 끝난 봉으로 긋고 오른쪽으로 길게 늘인다. 깨진 선은 점선으로 남긴다(역할이 바뀔 수 있음)
const EXT = 60, hhmm = t => new Date(t * 1000).toISOString().slice(11, 16);
function chan(B) {
  const note = $('chan'), done = B.slice(0, -1), key = done.length ? `${S.secs}:${done.length}:${done[done.length - 1].join()}` : '';
  note.hidden = S.info.delayed || !S.inds.includes('chan');
  if (key === chanKey) return;
  chanKey = key; chanSeries.forEach(s => chart.removeSeries(s)); chanSeries = [];
  if (note.hidden) return;
  const lines = E.channels(done), last = done.length - 1;
  if (!lines.length) { note.textContent = '분봉 추세선: 아직 그을 만한 고점·저점이 부족해요.'; return; }
  const ink = css('--ink'), dim = css('--dim'), t1 = done[last][0] + EXT * S.secs;
  const draw = (t0, p0, p1, color, style, width) => { const s = chart.addSeries(LC.LineSeries, { color, lineStyle: style, lineWidth: width, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: () => null }); s.setData([{ time: t0, value: p0 }, { time: t1, value: p1 }]); chanSeries.push(s); };
  for (const l of lines) {
    const live = l.state !== 'broken', color = live ? ink : dim;
    draw(l.p1.time, l.p1.price, l.at(last + EXT), color, live ? 0 : 2, live ? 2 : 1);
    if (l.channel) draw(l.p1.time, l.p1.price + l.channel.offset, l.at(last + EXT) + l.channel.offset, dim, 1, 1);
  }
  const why = E.channelReasons(done, lines), state = l => l.state === 'broken' ? `${hhmm(l.brokenAt)}에 깨짐` : l.state === 'out' ? `밖 ${l.outBars}봉째` : '유지';
  note.textContent = `분봉 추세선(${S.secs / 60}분봉, 다 끝난 봉 기준): ${lines.map(l => `${l.label} ${state(l)}`).join(', ')}. `
    + (why.length ? why.map(r => `${r.kind}: ${r.text}`).join(' / ') : '지금은 추세선 근거가 없어요.') + ' 실선=유지, 점선=깨짐, 가는 선=평행 채널.';
}

function paint() {
  const raw = [...S.m1.values()].sort((a, b) => a[0] - b[0]);
  const B = S.secs === 60 ? raw : E.aggregate(raw, t => Math.floor(t / S.secs)).map(b => [b[0] - b[0] % S.secs, ...b.slice(1)]);
  if (!B.length) return;
  const old = S.shown, same = (a, b) => a && b && a.every((x, i) => x === b[i]), up = css('--up'), down = css('--down');
  const bar = b => ({ time: b[0], open: b[1], high: b[2], low: b[3], close: b[4] }), vol = b => ({ time: b[0], value: b[5], color: (b[4] >= b[1] ? up : down) + '88' });
  const C = B.map(b => b[4]), lines = overlays.map(([s, calc, color]) => [s, calc(C), color]);
  const point = (t, value, color) => color ? { time: t, value, color: color(value) } : { time: t, value };
  let from = 0; while (from < old.length && same(old[from], B[from])) from++;
  if (old.length && from === B.length && old.length === B.length) return;
  if (old.length && from >= old.length - 1) { // 마지막 봉이 바뀌었거나 새 봉이 생겼다
    for (let i = from; i < B.length; i++) { candle.update(bar(B[i])); volume.update(vol(B[i])); for (const [s, v, c] of lines) if (v[i] !== null) s.update(point(B[i][0], v[i], c)); }
  } else {
    candle.setData(B.map(bar)); volume.setData(B.map(vol));
    for (const [s, v, c] of lines) s.setData(v.flatMap((x, i) => x === null ? [] : [point(B[i][0], x, c)]));
  }
  S.shown = B; chan(B);
}

function header() {
  const last = [...S.m1.values()].reduce((a, b) => b[0] > a[0] ? b : a, [0]);
  if (!last[0]) return;
  const ch = S.info.prev ? last[4] / S.info.prev - 1 : null;
  $('name').textContent = S.name; $('price').textContent = money(last[4]) + (S.info.krw ? '원' : ''); document.title = `${money(last[4])} ${S.name}`;
  $('chg').textContent = ch === null ? '' : `${ch > 0 ? '▲ +' : ch < 0 ? '▼ ' : ''}${(100 * ch).toFixed(2)}%`; $('chg').className = ch > 0 ? 'up' : ch < 0 ? 'down' : 'dim';
}

const session = now => S.info.sessions.find(s => now >= s[1] && now < s[2]);
function timer() {
  if (!S.info) return;
  const now = Date.now() / 1000, tag = $('tag'), left = $('left'), lost = S.ok && now - S.ok > (S.info.delayed ? 60 : 8), ses = session(now);
  const last = S.shown[S.shown.length - 1];
  tag.hidden = true; left.classList.remove('soon');
  if (S.info.delayed) { $('stamp').textContent = `${S.sym} · 약 10분 늦은 시세`; left.textContent = '늦은 시세라 봉 타이머를 쓸 수 없어요'; return; }
  $('stamp').textContent = `${S.sym} · ${ses ? ses[0] + ' · 실시간' : '장이 닫혀 있어요'}`;
  if (lost) { left.textContent = '시세가 끊겨 타이머를 멈췄어요'; return; }
  if (!ses) { const next = S.info.sessions.find(s => s[1] > now); left.textContent = next ? `다음 장: ${next[0]} ${new Date(next[1] * 1000).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}` : '장이 닫혀 있어요'; return; }
  const n = E.barLeft(now, S.secs), b = document.createElement('b');
  b.textContent = clock(n); left.replaceChildren('봉 마감까지', b); left.classList.toggle('soon', n <= 10);
  const y = last && candle ? candle.priceToCoordinate(last[4]) : null;
  if (y !== null && y > 0 && y < chart.panes()[0].getHeight() - 26) { tag.hidden = false; tag.textContent = clock(n); tag.style.top = `${y + 11}px`; tag.style.width = `${chart.priceScale('right').width()}px`; tag.style.background = css(last[4] >= last[1] ? '--up' : '--down'); }
}

const fail = m => { $('err').hidden = !m; $('err').textContent = m || ''; };
const put = bars => { for (const b of bars) S.m1.set(b[0], b); };
async function open(sym) {
  const run = ++S.run; if (chart) { chart.remove(); chart = candle = null; } S.info = null; S.ok = 0; $('tag').hidden = true; $('left').textContent = '';
  S.sym = sym; S.name = S.list.find(w => w.symbol === sym).name; $('name').textContent = '불러오는 중'; $('price').textContent = $('chg').textContent = $('stamp').textContent = ''; rail();
  try { localStorage.setItem('live:sym', sym); } catch { /* 비공개 창 */ }
  try {
    const [bars, info] = await Promise.all([api('bars', sym), api('info', sym)]);
    if (run !== S.run) return;
    S.m1 = new Map(); put(bars); S.info = info; S.ok = Date.now() / 1000; fail(''); build(); header(); timer(); loop(run); refreshInfo(run);
  } catch (e) { if (run === S.run) { fail(e.message + ' 5초 뒤 다시 시도해요.'); setTimeout(() => run === S.run && open(sym), 5000); } }
}
async function loop(run) {
  await new Promise(r => setTimeout(r, S.info.delayed ? 20000 : 1000));
  if (run !== S.run) return;
  if (!document.hidden) {
    try {
      let bars = await api('now', S.sym); if (run !== S.run) return;
      const newest = Math.max(...S.m1.keys());
      if (bars.length && bars[0][0] > newest) { bars = await api('bars', S.sym); if (run !== S.run) return; } // 화면을 가려 둔 동안 빠진 봉을 채운다
      put(bars); S.ok = Date.now() / 1000; fail(''); paint(); header();
    } catch (e) { if (run !== S.run) return; fail(e instanceof TypeError ? '실시간 프로그램이 꺼져 있어요. 다시 켜 주세요.' : e.message); }
  }
  loop(run);
}
async function refreshInfo(run) {
  await new Promise(r => setTimeout(r, 300000));
  if (run !== S.run) return;
  try { const i = await api('info', S.sym); if (run === S.run) { S.info = i; trend(); } } catch { /* 다음에 다시 */ }
  if (run === S.run) refreshInfo(run);
}
const button = (text, on, click) => { const b = document.createElement('button'); b.textContent = text; b.setAttribute('aria-pressed', on); b.onclick = click; return b; };
const rail = () => $('rail').replaceChildren(...S.list.map(w => button(w.name, w.symbol === S.sym, () => open(w.symbol))));
const frames = () => $('tfs').replaceChildren(...FRAMES.map(([t, s]) => button(t, s === S.secs, () => { S.secs = s; frames(); if (S.info) { build(); timer(); } })));
const inds = () => $('inds').replaceChildren(...Object.entries(IND).map(([k, t]) => button(t, S.inds.includes(k), () => {
  S.inds = S.inds.includes(k) ? S.inds.filter(x => x !== k) : [...S.inds, k]; inds();
  try { localStorage.setItem('live:inds2', JSON.stringify(S.inds)); } catch { /* 비공개 창 */ }
  if (S.info) { build(); timer(); }
})));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => S.info && build());
setInterval(timer, 200);
(async () => {
  frames(); inds();
  try { S.list = await api('watch'); } catch (e) { return fail(e.message); }
  let last = new URLSearchParams(location.search).get('symbol'); if (!last) try { last = localStorage.getItem('live:sym'); } catch { /* 비공개 창 */ }
  open(S.list.some(w => w.symbol === last) ? last : S.list[0].symbol);
})();
