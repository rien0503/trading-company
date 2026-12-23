'use strict';
const E = globalThis.Engine, LC = globalThis.LightweightCharts, $ = id => document.getElementById(id);
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem('tc:' + k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('tc:' + k, JSON.stringify(v)); } catch { /* 비공개 창 */ } },
};
const el = (tag, cls, text, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; n.append(...kids); return n; };
const getJSON = async p => { const r = await fetch(p, { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); return r.json(); };
const maybe = (p, d) => getJSON(p).catch(() => d);

const S = { items: [], data: null, report: null, drawings: [], tf: store.get('tf', 'D'), view: 'chart', bars: [], load: 0,
  mkt: store.get('mkt', '국장'), inds: store.get('inds', ['vol', 'ma', 'rsi', 'plan']), p: store.get('params', { ma: '5, 20, 60', rsi: '14', bb: '20', bbk: '2' }) };
const TF = { m5: '5분', m30: '30분', D: '일', W: '주' };
const IND = { vol: '거래량', ma: '이동평균', bb: '볼린저밴드', rsi: 'RSI', macd: 'MACD', plan: '팀 가격선' };
const MA_COL = ['#e08a00', '#0f9d8a', '#9b51e0', '#7b8492', '#c2568c'];
const future = () => S.data.kind === 'future';
const points = () => future() || S.data.kind === 'index'; // 선물·지수 가격은 원이나 달러가 아니라 포인트다
const won = () => S.data.currency === 'KRW' && !points();
// 실시간 1분봉은 이 맥에서만 돌기 때문에(토스 약관) 맥 컴퓨터에서만 버튼을 보인다
const onMac = /Mac/.test(navigator.platform) && navigator.maxTouchPoints < 2;
const MKT = ['국장', '미장', '지수'], groupOf = i => i.group || (i.currency === 'KRW' ? '국장' : '미장');
const TV = { 'NQ=F': 'CME_MINI:NQ1!', '^KS11': 'KRX:KOSPI', '^KQ11': 'KRX:KOSDAQ', '^IXIC': 'NASDAQ:IXIC', '^SOX': 'NASDAQ:SOX' };
const money = (x, unit = true, krw) => { if (krw === undefined) { krw = won(); unit = unit && !points(); } return krw ? Math.round(x).toLocaleString('ko-KR') + (unit ? '원' : '') : (unit ? '$' : '') + x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
const pct = (x, d = 1) => (100 * x).toFixed(d) + '%';
const signed = (x, d = 2) => (x > 0 ? '+' : '') + pct(x, d);
function tick(x) {
  if (!won()) return Math.round(x * 100) / 100;
  const t = x < 2000 ? 1 : x < 5000 ? 5 : x < 20000 ? 10 : x < 50000 ? 50 : x < 200000 ? 100 : x < 500000 ? 500 : 1000;
  return Math.round(x / t) * t;
}
function ask(title, desc, text) { $('ask-t').textContent = title; $('ask-d').textContent = desc; $('ask-c').textContent = text; $('ask-copy').textContent = '문구 복사'; $('ask').showModal(); }
$('ask-x').onclick = () => $('ask').close();
$('ask-copy').onclick = async () => { try { await navigator.clipboard.writeText($('ask-c').textContent); $('ask-copy').textContent = '복사됨'; } catch { $('ask-copy').textContent = '길게 눌러 복사하세요'; } };

/* 차트 */
let chart, candle, extra = [], drawing = null;
function bars() {
  const d = S.data;
  if (S.tf === 'D') return d.daily;
  if (S.tf === 'W') return E.aggregate(d.daily, t => Math.floor((t / 86400 + 3) / 7));
  return S.tf === 'm5' ? d.m5 : E.aggregate(d.m5, t => Math.floor(t / 1800));
}
const myKey = () => `lines:${S.data.symbol}`;
const allLines = () => [...S.drawings.map(l => ({ ...l, claude: true })), ...store.get(myKey(), [])].filter(l => (l.tf || 'D') === S.tf);
function num(k, lo, hi, d) { const n = parseFloat(S.p[k]); return n >= lo && n <= hi ? n : d; }

function drawChart(keep) {
  const range = keep && chart ? chart.timeScale().getVisibleLogicalRange() : null;
  if (chart) chart.remove();
  const ink = css('--dim'), grid = css('--grid'), up = css('--up'), down = css('--down'), on = k => S.inds.includes(k);
  chart = LC.createChart($('chart'), { autoSize: true,
    layout: { background: { color: css('--card') }, textColor: ink, fontSize: 11, attributionLogo: true, panes: { separatorColor: css('--line') } },
    grid: { vertLines: { color: grid }, horzLines: { color: grid } }, rightPriceScale: { borderVisible: false },
    timeScale: { borderVisible: false, timeVisible: S.tf[0] === 'm', rightOffset: 4 }, crosshair: { mode: 0 },
    localization: { locale: 'ko-KR' } });
  const B = S.bars = bars(), T = B.map(b => b[0]), C = B.map(b => b[4]);
  candle = chart.addSeries(LC.CandlestickSeries, { upColor: up, downColor: down, wickUpColor: up, wickDownColor: down, borderVisible: false, priceFormat: { type: 'custom', minMove: won() ? 1 : 0.01, formatter: p => money(p, false) } });
  candle.setData(B.map(b => ({ time: b[0], open: b[1], high: b[2], low: b[3], close: b[4] })));
  const line = (vals, color, pane = 0, title = '', w = 1) => {
    const s = chart.addSeries(LC.LineSeries, { color, lineWidth: w, priceLineVisible: false, lastValueVisible: pane > 0, crosshairMarkerVisible: false, title,
      ...(pane ? { priceFormat: { type: 'custom', minMove: 0.01, formatter: x => x.toFixed(won() && title !== 'RSI' ? 0 : 1) } } : {}) }, pane);
    s.setData(vals.flatMap((v, i) => v === null ? [] : [{ time: T[i], value: v }])); return s;
  };
  if (on('ma')) S.p.ma.split(',').map(x => parseInt(x, 10)).filter(n => n >= 2 && n <= 400).slice(0, 5).forEach((n, i) => line(E.sma(C, n), MA_COL[i]));
  if (on('bb')) { const b = E.bollinger(C, Math.round(num('bb', 2, 200, 20)), num('bbk', 0.5, 5, 2)); line(b.upper, ink); line(b.mid, ink); line(b.lower, ink); }
  let pane = 1;
  if (on('vol')) { const s = chart.addSeries(LC.HistogramSeries, { priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false }, pane++);
    s.setData(B.map(b => ({ time: b[0], value: b[5], color: (b[4] >= b[1] ? up : down) + '88' }))); }
  if (on('rsi')) { const s = line(E.rsi(C, Math.round(num('rsi', 2, 100, 14))), MA_COL[2], pane++, 'RSI');
    for (const v of [70, 30]) s.createPriceLine({ price: v, color: ink, lineWidth: 1, lineStyle: 2, axisLabelVisible: false }); }
  if (on('macd')) { const m = E.macd(C), s = chart.addSeries(LC.HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, pane);
    s.setData(m.hist.flatMap((v, i) => v === null ? [] : [{ time: T[i], value: v, color: (v >= 0 ? up : down) + '88' }]));
    line(m.line, MA_COL[1], pane, 'MACD'); line(m.signal, MA_COL[0], pane, '신호'); pane++; }
  chart.panes().forEach((p, i) => p.setStretchFactor(i ? 1 : 3.2));
  if (on('plan') && S.report) { const p = S.report.plan;
    [['목표', p.target, up], ['진입', p.entry[1], ink], ['진입', p.entry[0], ink], ['손절', p.stop, down]].forEach(([title, price, color]) => candle.createPriceLine({ price, color, title, lineWidth: 1, lineStyle: 2 })); }
  extra = []; paintLines();
  if (range) chart.timeScale().setVisibleLogicalRange(range);
  else chart.timeScale().setVisibleLogicalRange({ from: B.length - 90, to: B.length + 4 });
  chart.subscribeClick(onTap);
}
const idx = t => { let i = S.bars.findIndex(b => b[0] > t); return i < 0 ? S.bars.length - 1 : i - 1; };
function paintLines() {
  extra.forEach(s => chart.removeSeries(s)); extra = [];
  const ul = $('lines'); ul.replaceChildren();
  allLines().forEach(l => {
    const a = idx(l.p1.time), b = idx(l.p2.time), end = S.bars.length - 1;
    if (a < 0 || b <= a) return;
    const slope = (l.p2.price - l.p1.price) / (b - a), now = l.p1.price + slope * (end - a);
    const s = chart.addSeries(LC.LineSeries, { color: css('--ink'), lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: () => null });
    s.setData([{ time: S.bars[a][0], value: l.p1.price }, { time: S.bars[end][0], value: now }]); extra.push(s);
    const li = el('li', '', '', el('span', '', `${l.label} · 지금 ${money(tick(now))}`));
    if (l.claude) li.append(el('span', 'dim', 'Claude'));
    else { const x = el('button', '', '지우기'); x.onclick = () => { store.set(myKey(), store.get(myKey(), []).filter(m => m.id !== l.id)); paintLines(); }; li.append(x); }
    ul.append(li);
  });
  if (!ul.children.length) ul.append(el('li', 'dim', `${TF[S.tf]}봉에 그은 선이 아직 없어요.`));
}
const addLines = ls => { store.set(myKey(), [...store.get(myKey(), []), ...ls.map((l, i) => ({ ...l, tf: S.tf, id: Date.now() + i }))]); paintLines(); };
const say = t => { $('hint').hidden = !t; $('hint').textContent = t || ''; };
function setDrawing(on) { drawing = on ? [] : null; $('draw').setAttribute('aria-pressed', !!on); $('draw').textContent = on ? '긋기 취소' : '직접 긋기'; say(on ? '차트에서 첫 번째 점을 누르세요. 고점과 저점 가까이는 자동으로 붙어요.' : ''); }
function onTap(p) {
  if (!drawing || !p.point || p.logical == null || p.paneIndex > 0) return;
  const i = Math.max(0, Math.min(S.bars.length - 1, Math.round(p.logical))), b = S.bars[i];
  let price = candle.coordinateToPrice(p.point.y);
  for (const q of [b[2], b[3]]) if (Math.abs(candle.priceToCoordinate(q) - p.point.y) < 18) price = q;
  if (drawing.length && drawing[0].time === b[0]) return say('다른 봉을 두 번째 점으로 누르세요.');
  drawing.push({ time: b[0], price });
  if (drawing.length === 1) return say('이제 두 번째 점을 누르세요.');
  const [p1, p2] = drawing.sort((x, y) => x.time - y.time);
  addLines([{ label: p2.price >= p1.price ? '상승 추세선' : '하락 추세선', p1, p2 }]); setDrawing(false);
}
$('draw').onclick = () => { setDrawing(!drawing); if (drawing) $('chart').scrollIntoView({ block: 'nearest' }); };
$('auto').onclick = () => {
  const have = new Set(allLines().map(l => `${l.p1.time}/${l.p2.time}/${l.p1.price}`));
  const found = E.autoTrendlines(S.bars), ls = found.filter(l => !have.has(`${l.p1.time}/${l.p2.time}/${l.p1.price}`));
  if (ls.length) addLines(ls.map(({ label, p1, p2 }) => ({ label, p1, p2 })));
  say(ls.length ? '' : found.length ? '같은 추세선이 이미 있어요.' : '최근 구간에서 뚜렷한 추세선을 찾지 못했어요.');
};
function toggles(box, map, isOn, click) {
  box.replaceChildren(...Object.entries(map).map(([k, t]) => { const b = el('button', '', t); b.setAttribute('aria-pressed', isOn(k)); b.onclick = () => { click(k); toggles(box, map, isOn, click); }; return b; }));
}
for (const [id, k] of [['p-ma', 'ma'], ['p-rsi', 'rsi'], ['p-bb', 'bb'], ['p-bbk', 'bbk']]) { $(id).value = S.p[k]; $(id).onchange = e => { S.p[k] = e.target.value; store.set('params', S.p); if (S.data) drawChart(true); }; }

/* 리포트 */
const tone = v => /매수|긍정/.test(v) ? 'up' : /매도|부정/.test(v) ? 'down' : 'dim';
function drawReport() {
  const box = $('v-report'), r = S.report; box.replaceChildren();
  if (!r) {
    const b = el('button', 'go', '분석 요청 문구 보기');
    b.onclick = () => ask('Claude에게 요청하기', '이 문구를 Claude에 붙여 넣으면 팀이 토론하고 리포트를 올려요.', `${S.data.name}(${S.data.symbol}) 분석해줘`);
    box.append(el('h2', '', '아직 리포트가 없어요'), el('p', 'lead', `${S.data.name}은 팀 토론을 하지 않은 종목이에요.`), el('p', '', ' '), b); return;
  }
  const p = r.plan, mid = (p.entry[0] + p.entry[1]) / 2, rr = (p.target - mid) / (mid - p.stop), now = S.data.price;
  box.append(el('p', 'dim', `포트폴리오 매니저 결론 · ${r.asOf} 기준`), el('p', 'verdict ' + tone(r.verdict), r.verdict),
    el('p', '', `${r.pm.decision} · 확신도 ${r.conviction}/100 · ${r.horizon}`), el('p', 'lead', r.summary));
  const cell = (t, v, s) => el('div', '', null, el('span', '', t), el('b', '', v), el('span', '', s));
  box.append(el('div', 'plan', null, cell('진입 구간', `${money(p.entry[0], false)} ~ ${money(p.entry[1], false)}`, `현재가 대비 ${signed(mid / now - 1, 1)}`),
    cell('목표가', money(p.target), signed(p.target / mid - 1, 1)), cell('손절가', money(p.stop), signed(p.stop / mid - 1, 1))));
  if (p.condition) box.append(el('p', 'lead', `조건을 모두 확인한 뒤에만 쓰는 가격이에요. 조건: ${p.condition}`));
  const lo = Math.min(p.stop, now), hi = Math.max(p.target, now), at = x => 100 * (x - lo) / (hi - lo) + '%';
  const sc = el('div', 'scale'), bar = el('div', 'bar'), zone = el('i'), nw = el('div', 'now'), put = (t, x, top) => { const e = el('em', '', t); const f = (x - lo) / (hi - lo); e.style.top = top; e.style.left = 100 * f + '%'; e.style.transform = `translateX(${-100 * f}%)`; return e; };
  zone.style.left = at(p.entry[0]); zone.style.width = 100 * (p.entry[1] - p.entry[0]) / (hi - lo) + '%'; nw.style.left = at(now);
  sc.append(bar, zone, nw, put(`현재가 ${money(now)}`, now, '-6px'), put('손절', p.stop, '40px'), put('진입', mid, '40px'), put('목표', p.target, '40px'));
  box.append(sc, el('p', 'dim', `진입 구간 가운데 기준 손익비 1:${rr.toFixed(1)}`));
  if (now <= p.stop || now >= p.target) box.append(el('p', 'err', '현재가가 리포트의 손절가나 목표가를 벗어났어요. 다시 분석을 요청하세요.'));
  box.append(el('h2', '', '매니저의 판단'), el('p', '', r.pm.text), el('p', 'lead', `이 판단이 틀렸다고 볼 조건: ${r.pm.invalidation}`));
  const who = (name, tag, body) => el('div', 'who', null, el('header', '', null, el('h3', '', name), el('span', tone(tag || ''), tag || '')), body);
  box.append(el('h2', '', '분석팀 보고'), ...r.analysts.map(a => who(a.role, a.stance, el('ul', '', null, ...a.points.map(t => el('li', '', t))))));
  box.append(el('h2', '', '리서치팀 토론'), ...r.debate.map(d => el('div', 'say ' + (d.side === '매수' ? 'buy' : 'sell'), null, el('b', tone(d.side), `${d.side} 측`), el('p', '', d.text))));
  box.append(el('h2', '', '트레이더 제안'), el('p', '', r.trader), el('h2', '', '리스크팀 검토'), ...r.risk.map(a => who(a.role, '', el('p', '', a.text))));
  box.append(el('h2', '', '출처'), el('ul', 'src', null, ...r.sources.map(s => { const a = el('a', '', s.title); if (s.url.startsWith('https://')) a.href = s.url; a.target = '_blank'; a.rel = 'noopener'; return el('li', '', null, a); })));
  box.append(el('p', 'note', 'AI가 공개 정보로 만든 시나리오이며 개인 맞춤 투자 자문이 아니에요. 최종 판단과 주문은 직접 하세요.'));
}

/* 데이트레이딩 */
const val = id => parseFloat($(id).value.replace(/[,\s원$%]/g, ''));
const put = (id, x) => { $(id).value = Number.isFinite(x) ? (won() ? x.toLocaleString('ko-KR') : String(x)) : ''; };
const retarget = () => { const e = val('s-entry'), s = val('s-stop'), k = val('s-k'); if (e > s && s > 0 && k > 0) put('s-target', tick(e + k * (e - s))); };
function resetDay() {
  const now = S.data.price, d = S.report?.daytrade, near = d && Math.abs(d.entry / now - 1) < 0.03;
  put('s-entry', near ? d.entry : tick(now)); put('s-stop', near ? d.stop : tick(now * 0.99)); $('s-k').value = '3'; $('s-cost').value = won() ? '0.23' : '0.2'; $('s-trend').value = '';
  retarget(); $('simout').replaceChildren(); sess();
}
function sess() { $('sim').hidden = points(); if (points()) { $('sess').textContent = future() ? '선물은 거의 24시간 거래라 이 확률 계산을 쓸 수 없어요. 차트만 볼 수 있어요.' : '지수는 직접 사고팔 수 없어서 확률 계산을 쓰지 않아요. 차트만 볼 수 있어요.'; return; } const s = E.sessionInfo(S.data.tz, Date.now()); $('sess').textContent = s.live ? `장중 · 마감까지 ${Math.floor(s.leftMin / 60)}시간 ${Math.round(s.leftMin % 60)}분` : '지금은 정규장이 아니라서 다음 정규장 하루 전체로 계산해요.'; }
for (const id of ['s-entry', 's-stop', 's-k']) $(id).oninput = retarget;
for (const id of ['s-entry', 's-stop', 's-target']) $(id).onchange = () => put(id, val(id));
$('s-target').oninput = () => { const e = val('s-entry'), s = val('s-stop'), t = val('s-target'); if (t > e && e > s) $('s-k').value = String(Math.round(100 * (t - e) / (e - s)) / 100); };
$('sim').onsubmit = ev => {
  ev.preventDefault(); sess();
  const out = $('simout'), o = { entry: val('s-entry'), stop: val('s-stop'), target: val('s-target') }, cost = val('s-cost');
  const err = E.checkPrices(o) || (cost >= 0 && cost < 10 ? null : '왕복 비용은 0에서 10 사이로 입력하세요.');
  if (err) return out.replaceChildren(el('p', 'err', err));
  const kids = [], win = o.target / o.entry - 1 - cost / 100, loss = 1 - o.stop / o.entry + cost / 100;
  for (const w of [15, 30, 60, 120]) {
    let r; try { r = E.simulate(S.data, { ...o, cost: cost / 100, window: w, now: Date.now(), seed: w * 7919 + 1, trend: !!$('s-trend').value }); }
    catch (e) { kids.push(el('div', 'res', null, el('h3', '', `최근 ${w}일`), el('p', 'dim', e.message))); continue; }
    const seg = (c, f) => { const i = el('i', c); i.style.flex = f; return i; }, bar = el('div', 'stack', null, seg('k-t', r.target), seg('k-s', r.stop), seg('k-n', r.none));
    bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', `목표 먼저 ${pct(r.target)}, 손절 먼저 ${pct(r.stop)}, 둘 다 미도달 ${pct(r.none)}`);
    const c = (k, t, f, n) => el('div', '', null, el('s', k), t, el('b', '', pct(f)), `${n.toLocaleString()}번`);
    kids.push(el('div', 'res', null, el('h3', '', `최근 ${w}일 움직임`, el('span', '', `하루 변동 ${pct(r.dayVol)}`)), bar,
      el('div', 'cells', null, c('k-t', '목표가 먼저', r.target, r.nT), c('k-s', '손절가 먼저', r.stop, r.nS), c('k-n', '둘 다 미도달', r.none, r.nNone)),
      el('p', 'dim', `비용 뺀 평균 손익 ${signed(r.net)} · 미도달 시 마감 평균 ${signed(r.closeAvg)}`)));
  }
  out.replaceChildren(el('h2', '', '먼저 닿는 쪽'), ...kids, el('p', 'note',
    `목표나 손절로만 끝난다면, 이 가격에서 본전이 되려면 목표가 먼저 닿는 비율이 ${pct(Math.max(0, loss / (win + loss)))}는 되어야 해요. ` +
    '중립 가정에서는 평균 손익이 비용만큼 마이너스로 나오는 것이 정상이에요. 이 표는 방향을 맞히는 것이 아니라 변동성으로 도달 가능성을 재는 도구예요. 뉴스, 급등락, 호가 공백은 반영하지 않아요.'));
};

/* 성적표: 규칙은 docs/scoring-rules.md, 집계는 engine.js */
const FEW = 20, FEW_DAYS = 10; // 이보다 적으면 실력으로 해석하지 않는다. 확률표는 서로 다른 거래일도 10일 이상(2026-12-23 대표 결정)
const watch = (n, days = FEW_DAYS) => n < FEW || days < FEW_DAYS ? [el('span', 'watch', '관찰 중')] : [];
const dayText = s => { const [y, m, d] = s.split('-'); return `${+y === new Date().getFullYear() ? '' : y + '년 '}${+m}월 ${+d}일`; };
const RESULT = { target: ['목표 도달', 'up'], stop: ['손절', 'down'], none: ['둘 다 미도달', 'dim'], noentry: ['진입 안 함', 'dim'], void: ['판정 불가', 'dim'] };
function predCard({ entry: e, scores: { sim, plan, stance, view }, corrections, condition }) {
  const krw = /\.K[SQ]$/.test(e.symbol), cash = x => money(x, true, krw), r = e.report, name = e.name || (r || e.view).name, lines = [];
  const line = (t, c) => lines.push(el('p', c || '', t)), gain = s => s.net === undefined ? '' : ` · 비용 빼고 ${signed(s.net)}`;
  let tag = ['채점 전', 'dim'];
  if (e.type === 'sim') {
    line(`진입 ${cash(e.entry)} · 목표 ${cash(e.target)} · 손절 ${cash(e.stop)}`, 'dim');
    if (!sim) line(`${dayText(e.session.date)} 장 마감 뒤에 채점해요.`);
    else { tag = RESULT[sim.status]; line(sim.status === 'void' ? sim.reason : `${dayText(sim.date)} 시가 ${cash(sim.entry)}에 진입한 것으로 계산${gain(sim)}`); }
  } else if (e.type === 'view') {
    const v = e.view;
    line(`정리 입장 ${v.verdict} · ${v.analysts.map(a => `${a.role} ${a.stance}`).join(' · ')} · 기준가 ${cash(v.price)}(${dayText(v.asOf)} 종가)`, 'dim');
    if (!view) line(`직원 입장: ${dayText(e.deadline)} 기한에 채점해요.`);
    else if (view.status === 'void') line(`직원 입장: ${view.reason}`);
    else { tag = view.verdict.hit ? ['맞음', 'up'] : ['틀림', 'down']; line(`가격이 ${signed(view.change, 1)} 움직여 ‘${view.outcome}’이 맞았어요. 맞힌 직원: ${view.staff.filter(a => a.hit).map(a => a.role).join(', ') || '없음'}.`); }
    line(`작성 방식: ${e.method}. 토론과 가격 계획이 없어 리포트 탭에는 올리지 않아요.`, 'dim');
  } else {
    const p = r.plan;
    line(`${r.verdict} · 확신도 ${r.conviction} · 진입 ${money(p.entry[0], false, krw)}~${cash(p.entry[1])} · 목표 ${cash(p.target)} · 손절 ${cash(p.stop)}`, 'dim');
    if (plan) { tag = plan.status === 'none' ? ['기한 종료', 'dim'] : RESULT[plan.status]; line(`가격 계획: ${plan.reason || `${dayText(plan.entryDate)} ${cash(plan.entry)} 진입, ${dayText(plan.exitDate)} ${cash(plan.exit)} 매도`}${gain(plan)}`); }
    else if (p.condition && !condition) line(`조건부 계획: 조건을 확인한 뒤부터 채점해요. ${p.condition}`);
    else line(`가격 계획: 목표나 손절에 닿거나 ${dayText(e.deadline)} 기한이 되면 채점해요.`);
    if (condition) line(`조건 확인: ${condition.met ? '채움' : '못 채움'}. ${condition.reason}`);
    if (!stance) line(`직원 입장: ${dayText(e.deadline)} 기한에 채점해요.`);
    else if (stance.status === 'void') line(`직원 입장: ${stance.reason}`);
    else line(`직원 입장: 가격이 ${signed(stance.change, 1)} 움직여 ‘${stance.outcome}’이 맞았어요. 맞힌 직원: ${stance.staff.filter(a => a.hit).map(a => a.role).join(', ') || '없음'}. 최종 결론은 ${stance.verdict.hit ? '맞았어요' : '틀렸어요'}.`);
    line(`작성 방식: ${e.method}`, 'dim');
  }
  corrections.forEach(c => line(`정정: ${c}`));
  const at = new Date(e.at).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return el('div', 'pred', null, el('header', '', null, el('h3', '', `${name} ${{ sim: '확률표', view: '가벼운 분석' }[e.type] || '리포트'}`), el('span', tag[1], tag[0])), ...lines, el('p', 'dim', `장부 ${e.no}번 · ${at} 기록`));
}
async function drawScore() {
  const box = $('v-score'), n = S.scoreLoad = (S.scoreLoad || 0) + 1;
  if (!box.children.length) box.append(el('p', 'dim', '성적표를 불러오는 중이에요.'));
  let log;
  try { const r = await fetch('ledger/log.jsonl', { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); log = (await r.text()).split('\n').filter(Boolean).map(x => JSON.parse(x)); }
  catch { if (n === S.scoreLoad) box.replaceChildren(el('h2', '', '회사 성적표'), el('p', 'err', '예측 장부를 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.')); return; }
  if (n !== S.scoreLoad) return;
  const c = E.scorecard(log), out = [el('h2', '', '회사 성적표'), el('p', 'dim', `모든 종목 · 예측 ${c.items.length}건 · 채점 대기 ${c.pending}건`)];
  const title = (t, k) => el('h2', '', t, ...watch(k)), hits = o => `${o.n}번 중 ${o.hits}번${o.n < FEW ? '' : ` (${pct(o.hits / o.n, 0)})`}`;
  if (!c.scored) out.push(el('p', 'lead', '아직 채점한 예측이 없어요. 결과가 나오면 맞은 것과 틀린 것을 모두 여기에 보여드려요.'));
  if (c.sims.n) {
    const row = (cls, t, o, b) => el('tr', cls, null, el('th', '', t), ...['target', 'stop', 'none'].map(k => el('td', '', pct(o[k], 0))), el('td', '', b));
    out.push(el('h2', '', '확률표: 장 전에 기록한 것', ...watch(c.sims.n, c.sims.dates)), el('table', 'tally', null, el('thead', '', null, el('tr', '', null, ...['', '목표 먼저', '손절 먼저', '미도달', '오차'].map(t => el('th', '', t)))),
      el('tbody', '', null, row('real', `실제 ${c.sims.n}건`, c.sims.real, ''), ...c.sims.windows.map(w => row('', `${w.days}일 예측`, w, w.brier.toFixed(2))))),
      el('p', 'dim lead', `예측이 실제와 비슷할수록 좋아요. 오차는 낮을수록 좋아요. 비용 뺀 평균 손익 ${signed(c.sims.net)}`));
  }
  if (c.simsLive.n) {
    const L = c.simsLive, w = L.windows.find(x => x.days === 15) || L.windows[0];
    out.push(el('h2', '', '확률표: 장중에 기록한 것 (따로 셈)', ...watch(L.n, L.dates)), el('p', '', `실제 목표 ${pct(L.real.target, 0)} · 손절 ${pct(L.real.stop, 0)} · 미도달 ${pct(L.real.none, 0)}${w ? ` / ${w.days}일 예측 ${pct(w.target, 0)} · ${pct(w.stop, 0)} · ${pct(w.none, 0)}` : ''}`),
      el('p', 'dim lead', '장중에 기록하면 남은 시간이 짧아 ‘미도달’이 거의 정해져요. 맞아도 실력으로 보기 어려워서 위 표와 따로 셉니다.'));
  }
  const voids = c.sims.void + c.simsLive.void;
  if (voids) out.push(el('p', 'dim', `확률표 중 판정 불가 ${voids}건은 위 계산에서 뺐어요.`));
  for (const [g, p] of Object.entries(c.plans)) {
    const k = p.target + p.stop + p.none;
    out.push(title(g === '매수 계획' ? '리포트의 가격 계획' : '매도 우위 리포트의 다시 살 조건', k), el('p', '', `목표 도달 ${p.target} · 손절 ${p.stop} · 기한 종료 ${p.none} · 진입 안 함 ${p.noentry}${p.void ? ` · 판정 불가 ${p.void}` : ''}`));
    if (p.net !== null) out.push(el('p', 'dim', `진입한 ${k}건의 비용 뺀 평균 손익 ${signed(p.net)}`));
  }
  if (c.verdict.n) {
    const who = (name, o) => el('div', 'who', null, el('header', '', null, el('h3', '', name), el('span', '', hits(o))));
    out.push(title('직원별로 맞힌 횟수', c.verdict.n), ...c.staff.map(a => who(a.role, a)), who('포트폴리오 매니저의 결론', c.verdict),
      title('확신도와 실제', c.verdict.n), ...c.conviction.map(b => who(`확신도 ${b.band}대 (평균 ${Math.round(b.said)})`, b)));
  }
  if (c.views.n) {
    const who = (name, o) => el('div', 'who', null, el('header', '', null, el('h3', '', name), el('span', '', hits(o))));
    out.push(title('가벼운 분석 (따로 셈)', c.views.n), ...c.views.staff.map(a => who(a.role, a)), who('정리 입장', c.views),
      el('p', 'dim lead', '리서치팀과 분석가 몇 명만 본 분석이에요. 토론이 없어서 정식 리포트와 따로 셉니다.'));
  }
  out.push(el('h2', '', '예측 목록'), ...c.items.map(predCard));
  out.push(el('p', 'note', `한 번의 결과로는 운과 실력을 구분할 수 없어요. 같은 종류의 채점이 ${FEW}건보다 적으면(확률표는 서로 다른 거래일이 ${FEW_DAYS}일보다 적어도) ‘관찰 중’으로 표시해요. 손익은 규칙대로 계산한 가상의 결과이며 실제 매매가 아니에요.`));
  box.replaceChildren(...out);
}

/* 전광판: 같은 묶음 2개를 이어 붙여 끊김 없이 돈다 */
function drawTape() {
  if (!S.tape?.length) return;
  const at = new Date(S.updated).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const group = () => el('div', 'tape-g', null, ...S.tape.map(i => { const ch = i.price / i.prev - 1;
    return el('span', '', null, el('b', '', i.name), ` ${money(i.price, false, false)} `, el('span', ch > 0 ? 'up' : ch < 0 ? 'down' : 'dim', `${ch > 0 ? '▲' : ch < 0 ? '▼' : ''} ${signed(ch)}`)); }), el('span', 'dim', `${at}에 받은 시세`));
  const copy = group(); copy.setAttribute('aria-hidden', 'true');
  $('tape').replaceChildren(el('div', 'tape-t', null, group(), copy));
}

/* 화면 */
function show(v) { S.view = v; if (v === 'score') drawScore(); for (const k of ['chart', 'report', 'day', 'score']) $('v-' + k).hidden = k !== v; document.querySelectorAll('#tabs button').forEach(b => b.dataset.v === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')); scrollTo(0, 0); }
document.querySelectorAll('#tabs button').forEach(b => { b.onclick = () => show(b.dataset.v); });
$('live').addEventListener('click', () => say('새 창이 안 열리거나 빈 화면이면 바탕화면의 실시간차트를 먼저 켜 주세요.'));
// 위쪽 시장 탭(국장·미장·지수)과 그 시장의 종목 목록. 종목마다 전일 대비 등락을 함께 보여준다
function markets() {
  $('mkt').replaceChildren(...MKT.map(m => { const n = S.items.filter(i => groupOf(i) === m).length, b = el('button', '', null, m, el('span', 'n', ` ${n}`));
    b.setAttribute('aria-pressed', m === S.mkt); b.onclick = () => { if (m === S.mkt) return; S.mkt = m; store.set('mkt', m); const first = S.items.find(i => groupOf(i) === m && i.symbol === store.get('last:' + m)) || S.items.find(i => groupOf(i) === m); markets(); if (first) open(first.symbol); else rail(); };
    return b; }));
}
function rail() {
  const add = el('button', 'add', '+ 종목');
  add.onclick = () => ask('종목 추가', '종목 이름을 바꿔서 Claude에 붙여 넣으세요. 시세를 받아 목록에 넣어요.', '카카오를 관심종목에 추가해줘');
  $('rail').replaceChildren(...S.items.filter(i => groupOf(i) === S.mkt).map(i => { const ch = i.price / i.prev - 1, b = el('button', 'chip', null, el('b', '', i.name), el('span', ch > 0 ? 'up' : ch < 0 ? 'down' : 'dim', `${ch > 0 ? '+' : ''}${(100 * ch).toFixed(2)}%`));
    b.setAttribute('aria-pressed', i.symbol === S.data?.symbol); b.onclick = () => open(i.symbol); return b; }), add);
  const box = $('rail'), on = box.querySelector('[aria-pressed=true]'); // 고른 종목이 화면 밖이면 보이게 민다
  if (on && (on.offsetLeft < box.scrollLeft || on.offsetLeft + on.offsetWidth > box.scrollLeft + box.clientWidth)) box.scrollLeft = on.offsetLeft - 16;
}
// keep: 앱으로 돌아왔을 때 시세만 새로 받고 보던 화면과 입력값은 그대로 둔다
async function open(sym, keep) {
  const n = ++S.load; if (!keep) setDrawing(false);
  try {
    const [d, r, w] = await Promise.all([getJSON(`data/${encodeURIComponent(sym)}.json`), S.reports.has(sym) ? maybe(`reports/${encodeURIComponent(sym)}.json`, null) : null, S.drawn.includes(sym) ? maybe(`drawings/${encodeURIComponent(sym)}.json`, []) : []]);
    if (n !== S.load) return;
    Object.assign(S, { data: d, report: r, drawings: w }); store.set('sym', sym);
    const it = S.items.find(i => i.symbol === sym); if (it) { S.mkt = groupOf(it); store.set('mkt', S.mkt); store.set('last:' + S.mkt, sym); markets(); }
  } catch { if (n === S.load && !keep) $('name').textContent = '시세를 불러오지 못했어요. 새로고침해 주세요.'; return; }
  const d = S.data, prev = d.prev ?? d.daily[d.daily.length - 2][4], ch = d.price / prev - 1;
  $('name').textContent = d.name; $('price').textContent = money(d.price);
  $('chg').textContent = `${ch > 0 ? '▲' : ch < 0 ? '▼' : ''} ${signed(ch)}`; $('chg').className = ch > 0 ? 'up' : ch < 0 ? 'down' : 'dim';
  $('stamp').textContent = `${d.symbol} · ${new Date(d.priceTime * 1000).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 시세`;
  const code = d.symbol.split('.')[0];
  $('tv').href = `https://www.tradingview.com/chart/?symbol=${TV[d.symbol] || (won() ? 'KRX:' : '') + code}`; $('toss').hidden = points();
  $('live').href = `http://localhost:8770/?symbol=${encodeURIComponent(d.symbol)}`; $('live').hidden = !onMac; $('toss').href = won() ? `https://www.tossinvest.com/stocks/A${code}` : 'https://www.tossinvest.com/';
  rail(); drawChart(keep); drawReport(); if (keep) sess(); else resetDay();
}
toggles($('tfs'), TF, k => k === S.tf, k => { S.tf = k; store.set('tf', k); setDrawing(false); if (S.data) drawChart(); });
toggles($('inds'), IND, k => S.inds.includes(k), k => { S.inds = S.inds.includes(k) ? S.inds.filter(x => x !== k) : [...S.inds, k]; store.set('inds', S.inds); if (S.data) drawChart(true); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => S.data && drawChart(true));
async function loadIndex() {
  const [i, r, w] = await Promise.all([maybe('data/index.json', { items: [] }), maybe('reports/index.json', []), maybe('drawings/index.json', [])]);
  if (i.items.length) Object.assign(S, { items: i.items, updated: i.updated, tape: i.tape, reports: new Set(r.map(x => x.symbol)), drawn: w });
  drawTape();
}
async function refresh() {
  if (document.hidden || !S.data || drawing || Date.now() - (S.checked || 0) < 60000) return;
  S.checked = Date.now(); const before = S.updated; await loadIndex();
  if (S.updated !== before && !drawing) open(S.data.symbol, true);
  if (S.view === 'score') drawScore();
}
document.addEventListener('visibilitychange', refresh); setInterval(refresh, 300000);

/* 홈 화면에 추가 안내: 이미 앱으로 열었거나 닫은 적이 있으면 보이지 않는다 */
const asApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function installTip(text, prompt) {
  if (asApp || store.get('tip', false)) return;
  $('install-t').textContent = text; $('install').hidden = false; $('install-go').hidden = !prompt;
  $('install-go').onclick = () => { prompt.prompt(); $('install').hidden = true; };
}
$('install-x').onclick = () => { store.set('tip', true); $('install').hidden = true; };
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installTip('앱으로 설치하면 주소창 없이 전체 화면으로 열려요.', e); });
if (/iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) installTip('공유 버튼을 누르고 ‘홈 화면에 추가’를 고르세요. 홈 화면 아이콘으로 열면 주소창이 없어요.');

(async () => {
  show('chart'); await loadIndex();
  if (!S.items.length) { $('name').textContent = '시세를 불러오지 못했어요. 새로고침해 주세요.'; return; }
  const last = store.get('sym'); open(S.items.some(x => x.symbol === last) ? last : S.items[0].symbol);
})();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
