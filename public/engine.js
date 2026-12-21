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

  // 매수 진입 기준. 방향은 가정하지 않는 것이 기본이고, trend=true면 그 기간의 평균 장중 등락을 더한다
  function simulate(data, o) {
    const err = checkPrices(o);
    if (err) throw new Error(err);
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

  root.Engine = { sma, ema, rsi, macd, bollinger, aggregate, autoTrendlines, sessionInfo, varianceProfile, dayVar, simulate, checkPrices };
})(globalThis);
