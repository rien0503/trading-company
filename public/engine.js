// 지표, 추세선, 확률 계산. 앱과 명령줄 도구가 함께 쓴다. 봉 = [현지시각초, 시, 고, 저, 종, 거래량]
(function (root) {
  'use strict';

  function sma(v, n) {
    let s = 0;
    return v.map((x, i) => { s += x; if (i >= n) s -= v[i - n]; return i >= n - 1 ? s / n : null; });
  }

  function ema(v, n) {
    const out = [], k = 2 / (n + 1);
    let e = null, seed = 0, cnt = 0;
    for (const x of v) {
      if (x === null) { out.push(null); continue; }
      if (e === null) { seed += x; if (++cnt === n) e = seed / n; } else e += k * (x - e);
      out.push(e);
    }
    return out;
  }

  // 와일더 방식 (트레이딩뷰 기본값과 같음)
  function rsi(v, n = 14) {
    const out = v.map(() => null);
    let g = 0, l = 0;
    for (let i = 1; i < v.length; i++) {
      const d = v[i] - v[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
      if (i <= n) { g += up / n; l += dn / n; }
      else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; }
      if (i >= n) out[i] = g + l === 0 ? 50 : 100 * g / (g + l);
    }
    return out;
  }

  function macd(v, f = 12, s = 26, sig = 9) {
    const a = ema(v, f), b = ema(v, s);
    const line = v.map((_, i) => a[i] === null || b[i] === null ? null : a[i] - b[i]);
    const signal = ema(line, sig);
    return { line, signal, hist: line.map((x, i) => signal[i] === null ? null : x - signal[i]) };
  }

  function bollinger(v, n = 20, k = 2) {
    const mid = sma(v, n), upper = [], lower = [];
    mid.forEach((m, i) => {
      if (m === null) { upper.push(null); lower.push(null); return; }
      let s = 0;
      for (let j = i - n + 1; j <= i; j++) s += (v[j] - m) ** 2;
      const sd = Math.sqrt(s / n);
      upper.push(m + k * sd); lower.push(m - k * sd);
    });
    return { mid, upper, lower };
  }

  function aggregate(bars, keyOf) {
    const out = [];
    let key = null;
    for (const b of bars) {
      const k = keyOf(b[0]);
      if (k !== key) { key = k; out.push(b.slice()); continue; }
      const c = out[out.length - 1];
      c[2] = Math.max(c[2], b[2]); c[3] = Math.min(c[3], b[3]); c[4] = b[4]; c[5] += b[5];
    }
    return out;
  }

  // 최근 고점끼리(저항), 저점끼리(지지) 이은 선 중 종가가 거의 뚫지 않고 가장 여러 번 닿은 선
  function autoTrendlines(bars, lookback = 120, wing = 4) {
    const from = Math.max(0, bars.length - lookback), last = bars.length - 1;
    if (last - from < wing * 4) return [];
    let atr = 0;
    for (let i = from; i <= last; i++) atr += (bars[i][2] - bars[i][3]) / (last - from + 1);
    const lines = [];
    for (const [kind, col, dir] of [['지지선', 3, 1], ['저항선', 2, -1]]) {
      const piv = [];
      for (let i = from + wing; i <= last - wing; i++) {
        let ok = true;
        for (let j = i - wing; j <= i + wing; j++) if ((bars[j][col] - bars[i][col]) * dir < 0) { ok = false; break; }
        if (ok) piv.push(i);
      }
      let best = null;
      for (let a = 0; a < piv.length; a++) for (let b = a + 1; b < piv.length; b++) {
        const i = piv[a], j = piv[b];
        if (j - i < wing * 2) continue;
        const slope = (bars[j][col] - bars[i][col]) / (j - i), at = x => bars[i][col] + slope * (x - i);
        let broken = 0, touch = 0;
        for (let x = i; x <= last; x++) if ((bars[x][4] - at(x)) * dir < -0.25 * atr) broken++;
        if (broken > (last - i) * 0.03 || at(last) <= 0) continue;
        for (const p of piv) if (p >= i && Math.abs(bars[p][col] - at(p)) < 0.35 * atr) touch++;
        const score = touch * 100 + (j - i) + j * 0.5;
        if (!best || score > best.score) best = { score, i, j, touch, end: at(last) };
      }
      if (best) lines.push({ label: `${kind} (${best.touch}회 접촉)`, kind, touches: best.touch,
        p1: { time: bars[best.i][0], price: bars[best.i][col] }, p2: { time: bars[best.j][0], price: bars[best.j][col] }, now: best.end });
    }
    return lines;
  }

  // 일봉 추세선이 그 거래일에 지나는 가격. times는 일봉 시각 목록이고 t가 아직 없으면 다음 칸으로 센다. 셀 수 없으면 null
  function lineAt(times, l, t) {
    const a = times.indexOf(l.p1.time), b = times.indexOf(l.p2.time), end = times.filter(x => x < t).length;
    if (a < 0 || b <= a || end < b) return null;
    const v = l.p1.price + (l.p2.price - l.p1.price) / (b - a) * (end - a);
    return v > 0 ? v : null;
  }

  const HOURS = { 'Asia/Seoul': [540, 930], 'America/New_York': [570, 960] };

  function localNow(tz, ms) {
    const p = {};
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
      .formatToParts(new Date(ms)).forEach(x => { p[x.type] = +x.value; });
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) / 1000;
  }

  // 공휴일과 조기 폐장은 반영하지 않는다
  function sessionInfo(tz, ms) {
    const [open, close] = HOURS[tz] || HOURS['America/New_York'];
    const t = localNow(tz, ms), day = Math.floor(t / 86400), min = (t % 86400) / 60, wd = (day + 4) % 7;
    const live = wd > 0 && wd < 6 && min >= open && min < close;
    // 계산 대상 거래일: 마감 뒤나 주말이면 다음 평일
    let next = day + (min >= close ? 1 : 0);
    while ([0, 6].includes((next + 4) % 7)) next++;
    const date = new Date(next * 864e5).toISOString().slice(0, 10);
    return { live, day, date, open, close, startMin: live ? min : open, leftMin: live ? close - min : close - open };
  }

  // 5분 칸마다 하루 변동(분산)의 몇 %가 나오는지. 장 초반과 마감에 크게 움직이는 모양을 반영한다
  function varianceProfile(m5, open, close) {
    const n = Math.round((close - open) / 5), sum = Array(n).fill(0), cnt = Array(n).fill(0);
    for (let i = 0; i < m5.length; i++) {
      const b = m5[i], k = Math.floor(((b[0] % 86400) / 60 - open) / 5);
      if (k < 0 || k >= n) continue;
      const p = m5[i - 1], ref = p && Math.floor(p[0] / 86400) === Math.floor(b[0] / 86400) ? p[4] : b[1];
      sum[k] += Math.log(b[4] / ref) ** 2; cnt[k]++;
    }
    const v = sum.map((s, i) => cnt[i] >= 5 ? s / cnt[i] : null), known = v.filter(x => x !== null);
    if (!known.length) return Array(n).fill(1 / n);
    const avg = known.reduce((a, b) => a + b, 0) / known.length;
    const full = v.map(x => x === null ? avg : x), tot = full.reduce((a, b) => a + b, 0);
    return full.map(x => x / tot);
  }

  // 가만-클라스 분산: 밤사이 갭을 뺀 장중 변동
  function dayVar(b) {
    return 0.5 * Math.log(b[2] / b[3]) ** 2 - (2 * Math.LN2 - 1) * Math.log(b[4] / b[1]) ** 2;
  }

  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  function checkPrices(o) {
    if (![o.entry, o.target, o.stop].every(x => Number.isFinite(x) && x > 0)) return '가격을 모두 입력하세요.';
    if (!(o.stop < o.entry)) return '손절가는 진입가보다 낮아야 해요.';
    if (!(o.target > o.entry)) return '목표가는 진입가보다 높아야 해요.';
    return null;
  }

  // 일봉은 하루 거의 24시간의 움직임인데 장 시간은 주식의 6시간 반으로 계산해서 확률이 크게 틀린다
  const NO_FUTURES = '선물은 거의 24시간 거래라 이 확률 계산을 쓸 수 없어요. 차트만 볼 수 있어요.';

  // 매수 진입 기준. 방향은 가정하지 않는 것이 기본이고, trend=true면 그 기간의 평균 장중 등락을 더한다
  function simulate(data, o) {
    const err = checkPrices(o);
    if (err) throw new Error(err);
    if (data.kind === 'future') throw new Error(NO_FUTURES);
    const s = sessionInfo(data.tz, o.now), paths = o.paths || 10000, rand = rng(o.seed || 1);
    const hist = data.daily.filter(b => !(s.live && b[0] / 86400 === s.day) && b[2] > b[3]).slice(-o.window);
    if (hist.length < o.window) throw new Error(`일봉이 ${o.window}일치보다 적어요.`);
    const variance = hist.reduce((a, b) => a + dayVar(b), 0) / hist.length;
    const mean = o.trend ? hist.reduce((a, b) => a + Math.log(b[4] / b[1]), 0) / hist.length : -variance / 2;
    const prof = varianceProfile(data.m5.filter(b => !(s.live && Math.floor(b[0] / 86400) === s.day)), s.open, s.close);
    const up = Math.log(o.target / o.entry), dn = Math.log(o.stop / o.entry), near = Math.min(up, -dn);
    const pos = (s.startMin - s.open) / 5, first = Math.floor(pos), steps = [];
    for (let k = first; k < prof.length; k++) {
      const part = k === first ? 1 - (pos - first) : 1, v = variance * prof[k] * part;
      // 손절폭이 5분 변동보다 좁으면 잘게 쪼개야 어느 쪽이 먼저인지 정확하다
      const m = Math.min(60, Math.max(1, Math.ceil(v / (0.4 * near) ** 2)));
      for (let i = 0; i < m; i++) steps.push([Math.sqrt(v / m), mean * part / prof.length / m, v / m]);
    }
    let nT = 0, nS = 0, closeSum = 0, closeWin = 0, spare = null;
    const gauss = () => {
      if (spare !== null) { const g = spare; spare = null; return g; }
      const r = Math.sqrt(-2 * Math.log(1 - rand())), a = 2 * Math.PI * rand();
      spare = r * Math.sin(a); return r * Math.cos(a);
    };
    for (let p = 0; p < paths; p++) {
      let x = 0, hit = 0;
      for (const [sd, mu, v] of steps) {
        const y = x + mu + sd * gauss();
        // 5분 사이에 잠깐 닿았다가 돌아온 경우까지 확률로 센다 (브라운 다리)
        const pu = y >= up ? 1 : Math.exp(-2 * (up - x) * (up - y) / v), pd = y <= dn ? 1 : Math.exp(-2 * (x - dn) * (y - dn) / v);
        const hu = rand() < pu, hd = rand() < pd;
        if (hu && hd) { hit = rand() < pu / (pu + pd) ? 1 : -1; break; }
        if (hu) { hit = 1; break; }
        if (hd) { hit = -1; break; }
        x = y;
      }
      if (hit > 0) nT++; else if (hit < 0) nS++;
      else { const r = Math.exp(x) - 1; closeSum += r; if (r > 0) closeWin++; }
    }
    const win = o.target / o.entry - 1, loss = o.stop / o.entry - 1, none = paths - nT - nS;
    const gross = (nT * win + nS * loss + closeSum) / paths;
    return { window: o.window, paths, target: nT / paths, stop: nS / paths, none: none / paths, nT, nS, nNone: none,
      closeAvg: none ? closeSum / none : 0, closeWin: none ? closeWin / none : 0,
      gross, net: gross - (o.cost || 0), dayVol: Math.sqrt(variance), leftVol: Math.sqrt(steps.reduce((a, b) => a + b[2], 0)), session: s };
  }

  // ---- 채점: docs/scoring-rules.md. 아직 채점할 수 없으면 null ----
  const DAY = 86400, WAIT_DAYS = 3, dayNo = s => Date.parse(s + 'T00:00:00Z') / 864e5, dayStr = n => new Date(n * 864e5).toISOString().slice(0, 10);
  const atLeast = (a, b) => a >= b * (1 - 1e-9), atMost = (a, b) => a <= b * (1 + 1e-9);

  function market(data, now) {
    const [open, close] = HOURS[data.tz] || HOURS['America/New_York'], sec = ms => localNow(data.tz, ms) + ms % 60000 / 1000;
    const local = sec(now), priced = sec(data.priceTime * 1000), days = {}, daily = {};
    for (const b of data.m5) { const d = Math.floor(b[0] / DAY), m = b[0] % DAY / 60; if (m >= open && m < close) (days[d] ||= []).push(b); }
    for (const b of data.daily) daily[b[0] / DAY] = b;
    const all = [...new Set([...Object.keys(days), ...Object.keys(daily)].map(Number))].sort((a, b) => a - b), last = all[all.length - 1];
    // 그날 시세가 마감까지 다 들어왔는가
    const done = d => last > d || (last === d && priced >= d * DAY + close * 60 && local >= d * DAY + (close + 30) * 60);
    const enough = d => (days[d] || []).length >= (close - open) / 10, waited = d => local >= (d + WAIT_DAYS) * DAY;
    // 5분봉이 마감 전에 끊기면 나머지 시간을 일봉으로 만든 봉 하나로 채운다
    const full = d => {
      const m = days[d], b = daily[d], e = m[m.length - 1];
      if (!b || e[0] + 300 >= d * DAY + close * 60) return m;
      const hi = Math.max(...m.map(x => x[2])), lo = Math.min(...m.map(x => x[3]));
      return [...m, [e[0] + 300, e[4], b[2] > hi ? b[2] : Math.max(e[4], b[4]), b[3] < lo ? b[3] : Math.min(e[4], b[4]), b[4], 0]];
    };
    return { open, all, daily, done, enough, waited, full, sec };
  }

  function scoreSim(data, e, now) {
    const m = market(data, now), day = m.all.find(d => d >= dayNo(e.session.date));
    if (day === undefined || !m.done(day)) return null;
    const date = dayStr(day), wait = why => m.waited(day) ? { status: 'void', date, reason: why } : null;
    if (!m.daily[day] || !m.enough(day)) return wait('그날 시세가 모자람');
    const from = m.sec(Date.parse(e.at)), bars = m.full(day).filter(b => b[0] >= from);
    if (!bars.length) return wait('기록 뒤 남은 시세가 없음');
    const entry = bars[0][1], target = entry * e.target / e.entry, stop = entry * e.stop / e.entry;
    let status = 'none', exit = m.daily[day][4];
    for (const b of bars) {
      if (atMost(b[3], stop)) { status = 'stop'; exit = stop; break; }
      if (atLeast(b[2], target)) { status = 'target'; exit = target; break; }
    }
    return { status, date, entry, exit, net: exit / entry - 1 - e.cost,
      brier: e.windows.map(w => ({ days: w.days, score: ['target', 'stop', 'none'].reduce((a, k) => a + (w[k] - (k === status ? 1 : 0)) ** 2, 0) })) };
  }

  // 액면분할: 기준일 종가가 기록한 가격의 몇 배나 몇 분의 1로 바뀌었는지
  function splitFactor(m, r) {
    const b = m.daily[dayNo(r.asOf)], f = b ? b[4] / r.price : 1;
    return f > 1.4 ? Math.round(f) : f < 1 / 1.4 ? 1 / Math.round(1 / f) : 1;
  }

  function scorePlan(data, e, now) {
    const m = market(data, now), r = e.report, f = splitFactor(m, r), end = dayNo(e.deadline), cond = e.condition, from = m.sec(Date.parse(cond ? cond.at : e.at));
    const limit = r.plan.entry[1] * f, target = r.plan.target * f, stop = r.plan.stop * f, cost = data.currency === 'KRW' ? 0.0023 : 0.002;
    const group = r.verdict === '매도 우위' ? '다시 살 조건' : '매수 계획';
    let entry = null, entryDate = null, close = null, date = null;
    const out = (status, exit) => ({ status, group, date, ...(entry === null ? {} : { entry, entryDate, exit, exitDate: date, net: exit / entry - 1 - cost }) });
    if (r.plan.condition && !(cond && cond.met)) {
      if (cond) return { status: 'noentry', group, date: dayStr(Math.floor(from / DAY)), reason: '조건을 채우지 못함' };
      return m.done(end) ? { status: 'noentry', group, date: e.deadline, reason: '기한까지 조건이 확인되지 않음' } : null;
    }
    for (const day of m.all.filter(d => d >= Math.floor(from / DAY) && d <= end)) {
      if (!m.done(day)) return null;
      if (!m.enough(day) && !m.waited(day)) return null;
      if (!m.enough(day) && !m.daily[day]) continue;
      const bars = m.enough(day) ? m.full(day) : [[day * DAY + m.open * 60, ...m.daily[day].slice(1)]];
      for (const b of bars) {
        if (b[0] < from) continue;
        date = dayStr(day); close = b[4];
        let targetCounts = true;
        if (entry === null) {
          if (atMost(b[1], stop)) return { ...out('noentry'), reason: '진입 전에 손절가 아래에서 시작' };
          if (atMost(b[1], limit)) entry = b[1];
          else if (atMost(b[3], limit)) { entry = limit; targetCounts = false; }
          else continue;
          entryDate = date;
        } else if (atMost(b[1], stop)) return out('stop', b[1]);
        if (atMost(b[3], stop)) return out('stop', stop);
        if (targetCounts && atLeast(b[2], target)) return out('target', target);
      }
      if (entry === null && close !== null && r.plan.cancelBelow && close < r.plan.cancelBelow * f) return { ...out('noentry'), reason: '진입 전에 종가가 취소 가격 아래로 내려감' };
    }
    if (!m.done(end)) return null;
    if (close === null) return { status: 'void', group, date: e.deadline, reason: '기간 안의 시세가 없음' };
    return entry === null ? { ...out('noentry'), reason: '기한까지 진입 가격에 닿지 않음' } : out('none', close);
  }

  function scoreStance(data, e, now) {
    const m = market(data, now), r = e.report, asOf = dayNo(r.asOf), end = dayNo(e.deadline);
    if (!m.done(end)) return null;
    const after = data.daily.filter(b => b[0] / DAY > asOf && b[0] / DAY <= end), hist = data.daily.filter(b => b[0] / DAY <= asOf).slice(-61);
    if (!after.length || hist.length < 61) return { status: 'void', date: e.deadline, reason: '일봉이 모자람' };
    let weekdays = 0;
    for (let d = asOf + 1; d <= end; d++) if (![0, 6].includes((d + 4) % 7)) weekdays++;
    const dayMove = Math.sqrt(hist.slice(1).reduce((a, b, i) => a + Math.log(b[4] / hist[i][4]) ** 2, 0) / 60), band = 0.43 * dayMove * Math.sqrt(weekdays);
    const b = after[after.length - 1], change = b[4] / (r.price * splitFactor(m, r)) - 1, outcome = change >= band ? '긍정' : change <= -band ? '부정' : '중립';
    const said = { '매수 우위': '긍정', '매도 우위': '부정', '중립': '중립' }[r.verdict];
    return { status: 'scored', date: dayStr(b[0] / DAY), close: b[4], change, band, outcome,
      staff: r.analysts.map(a => ({ role: a.role, stance: a.stance, hit: a.stance === outcome })), verdict: { said: r.verdict, hit: said === outcome }, conviction: r.conviction };
  }

  // 성적표: 장부 전체를 모아 센다. 판정 불가와 아직 채점하지 않은 예측은 평균에 넣지 않는다
  function scorecard(log) {
    const mean = v => v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    const items = log.filter(e => e.type === 'sim' || e.type === 'report').map(entry => ({ entry,
      scores: Object.fromEntries(log.filter(s => s.type === 'score' && s.ref === entry.no).map(s => [s.part, s])),
      corrections: log.filter(c => c.type === 'correction' && c.ref === entry.no).map(c => c.reason), condition: log.find(c => c.type === 'condition' && c.ref === entry.no) })).reverse();
    const all = items.filter(i => i.scores.sim), good = all.filter(i => i.scores.sim.status !== 'void'), n = good.length, days = {};
    for (const i of good) for (const w of i.entry.windows) (days[w.days] ||= []).push({ ...w, brier: i.scores.sim.brier.find(b => b.days === w.days).score });
    const real = k => n ? good.filter(i => i.scores.sim.status === k).length / n : null;
    const sims = { n, void: all.length - n, net: mean(good.map(i => i.scores.sim.net)), real: { target: real('target'), stop: real('stop'), none: real('none') },
      windows: Object.entries(days).map(([d, v]) => ({ days: +d, ...Object.fromEntries(['target', 'stop', 'none', 'brier'].map(k => [k, mean(v.map(x => x[k]))])) })) };
    const plans = {}, staff = {}, bands = {}, verdict = { n: 0, hits: 0 };
    const count = (o, hit) => { o.n++; if (hit) o.hits++; };
    for (const { scores: { plan, stance } } of [...items].reverse()) {
      if (plan) { const g = plans[plan.group] ||= { target: 0, stop: 0, none: 0, noentry: 0, void: 0, nets: [] }; g[plan.status]++; if (plan.net !== undefined) g.nets.push(plan.net); }
      if (!stance || stance.status === 'void') continue;
      for (const a of stance.staff) count(staff[a.role] ||= { role: a.role, n: 0, hits: 0 }, a.hit);
      count(verdict, stance.verdict.hit);
      const band = Math.min(90, Math.floor(stance.conviction / 10) * 10), b = bands[band] ||= { band, n: 0, hits: 0, all: [] };
      count(b, stance.verdict.hit); b.all.push(stance.conviction);
    }
    for (const g of Object.values(plans)) { g.net = mean(g.nets); delete g.nets; }
    return { items, sims, plans, staff: Object.values(staff), verdict, conviction: Object.values(bands).map(({ all, ...b }) => ({ ...b, said: mean(all) })),
      scored: log.filter(e => e.type === 'score').length, pending: items.filter(i => i.entry.type === 'sim' ? !i.scores.sim : !i.scores.plan || !i.scores.stance).length };
  }

  // 지금 만들어지는 봉이 끝날 때까지 남은 초. 끝나는 순간에는 새 봉의 전체 길이가 된다
  const barLeft = (now, secs) => Math.ceil(secs - now % secs);

  root.Engine = { barLeft, sma, ema, rsi, macd, bollinger, aggregate, autoTrendlines, lineAt, sessionInfo, varianceProfile, dayVar, simulate, checkPrices, scoreSim, scorePlan, scoreStance, scorecard };
})(globalThis);
