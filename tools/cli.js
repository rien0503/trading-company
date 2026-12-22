// 사용: sh tools/run.sh tools/cli.js levels 005930.KS
//       sh tools/run.sh tools/cli.js sim 005930.KS 진입가 손절가 [손익비=3] [왕복비용%]
load('public/engine.js');
const [cmd, sym, ...rest] = typeof args !== 'undefined' ? args : arguments, E = globalThis.Engine;
const d = JSON.parse(readFile(`public/data/${sym}.json`)), D = d.daily, C = D.map(b => b[4]), L = C.length - 1;
const day = t => new Date(t * 1000).toISOString().slice(0, 10), r2 = x => x === null || x === undefined ? null : Math.round(x * 100) / 100;
if (cmd === 'levels') {
  const m = E.macd(C), b = E.bollinger(C), ret = n => r2(100 * (C[L] / C[L - n] - 1)) + '%';
  const hi = Math.max(...D.slice(-250).map(x => x[2])), lo = Math.min(...D.slice(-250).map(x => x[3]));
  const vol = E.sma(D.map(x => x[5]), 20)[L - 1];
  print(JSON.stringify({ symbol: sym, name: d.name, currency: d.currency, price: d.price, lastBar: day(D[L][0]),
    priceTimeUTC: new Date(d.priceTime * 1000).toISOString(),
    ma: Object.fromEntries([5, 20, 60, 120, 200].map(n => [n, r2(E.sma(C, n)[L])])), rsi14: r2(E.rsi(C)[L]),
    macd: { line: r2(m.line[L]), signal: r2(m.signal[L]), hist: r2(m.hist[L]), prevHist: r2(m.hist[L - 1]) },
    bollinger: { upper: r2(b.upper[L]), mid: r2(b.mid[L]), lower: r2(b.lower[L]) },
    returns: { d5: ret(5), d20: ret(20), d60: ret(60), d120: ret(120) }, high52w: hi, low52w: lo,
    volumeVs20d: r2(D[L][5] / vol), avgRange20: r2(D.slice(-20).reduce((a, x) => a + x[2] - x[3], 0) / 20),
    trendlines: E.autoTrendlines(D).map(l => ({ label: l.label, from: [day(l.p1.time), l.p1.price], to: [day(l.p2.time), l.p2.price], now: r2(l.now) })),
    last10: D.slice(-10).map(x => [day(x[0]), ...x.slice(1)]) }, null, 1));
} else if (cmd === 'sim') {
  const entry = +rest[0], stop = +rest[1], k = +(rest[2] || 3), cost = +(rest[3] || (d.currency === 'KRW' ? 0.23 : 0.2)) / 100, target = entry + k * (entry - stop);
  print(`${d.name} 진입 ${entry} 손절 ${stop} 목표 ${r2(target)} (1:${k})`);
  for (const w of [15, 30, 60, 120]) {
    const r = E.simulate(d, { entry, stop, target, window: w, now: Date.now(), seed: w, cost }), p = x => (100 * x).toFixed(1) + '%';
    print(`${w}일: 목표 먼저 ${p(r.target)} | 손절 먼저 ${p(r.stop)} | 미도달 ${p(r.none)} | 비용 뺀 기대손익 ${(100 * r.net).toFixed(2)}% | ${r.session.live ? '장중, 남은 ' + r.session.leftMin + '분' : '장 마감, 다음 정규장 전체 기준'}`);
  }
} else if (cmd === 'simjson' || cmd === 'autojson') { // 장부 기록용: 손익비 1:3, 기본 비용. autojson은 현재가 진입, 손절 기준 A
  const auto = cmd === 'autojson', entry = auto ? r2(d.price) : +rest[0], stop = auto ? E.autoStop(D, entry, d.currency === 'KRW') : +rest[1];
  if (auto && stop === null) throw new Error('일봉이 20일치보다 적어 손절 기준 A를 정할 수 없어요.');
  const target = r2(entry + 3 * (entry - stop)), cost = d.currency === 'KRW' ? 0.0023 : 0.002, now = Date.now(), r4 = x => Math.round(x * 1e4) / 1e4;
  const rs = [15, 30, 60, 120].map(w => E.simulate(d, { entry, stop, target, window: w, now, seed: w, cost })), s = rs[0].session;
  print(JSON.stringify({ symbol: sym, name: d.name, ...(auto ? { method: '자동 기준 A' } : {}), price: d.price, priceTimeUTC: new Date(d.priceTime * 1000).toISOString(), entry, stop, target, cost, paths: rs[0].paths,
    session: { date: s.date, live: s.live, leftMin: s.leftMin },
    windows: rs.map(r => ({ days: r.window, target: r4(r.target), stop: r4(r.stop), none: r4(r.none), net: r4(r.net) })) }));
} else throw new Error('levels, sim, simjson 또는 autojson');
