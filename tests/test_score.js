load('public/engine.js');
const E = globalThis.Engine; let fails = 0, n = 0;
const ok = (name, c, info) => { n++; if (!c) { fails++; print('실패: ' + name + ' ' + JSON.stringify(info)); } };
const near = (a, b) => Math.abs(a - b) < 1e-9, ms = s => Date.parse(s), dayOf = s => ms(s + 'T00:00:00Z') / 1000;
// 5분봉: 09:00~15:00, 기본은 전부 p. over는 {칸번호: [시,고,저,종]}
const bars = (date, p, over = {}, count = 72) => Array.from({ length: count }, (_, i) => [dayOf(date) + 32400 + i * 300, ...(over[i] || [p, p, p, p]), 1]);
const dbar = (date, o, h, l, c) => [dayOf(date), o, h, l, c, 1];
const mk = (daily, m5, priceTime) => ({ tz: 'Asia/Seoul', currency: 'KRW', daily, m5, priceTime: ms(priceTime) / 1000 });
const CLOSE = '2026-12-22T06:30:20Z', NOW = ms('2026-12-22T07:37:00Z');
const sim = { at: '2026-12-21T17:00:00+00:00', entry: 100, stop: 99, target: 103, cost: 0.002, session: { date: '2026-12-22' }, windows: [{ days: 15, target: 0.1, stop: 0.6, none: 0.3 }] };
const S = (over, d, extra = {}) => E.scoreSim(mk([dbar('2026-12-22', ...d)], bars('2026-12-22', 200, over), CLOSE), { ...sim, ...extra }, NOW);

let r = S({ 5: [200, 206, 200, 200], 9: [200, 200, 190, 200] }, [200, 206, 190, 200]);
ok('시가에 진입하고 비율을 옮긴다', r.status === 'target' && r.entry === 200 && near(r.exit, 206) && near(r.net, 0.028), r);
ok('브라이어', near(r.brier[0].score, 0.81 + 0.36 + 0.09), r);
r = S({ 5: [200, 200, 198, 200], 9: [200, 210, 200, 200] }, [200, 210, 198, 200]);
ok('손절 먼저, 같은 가격도 닿은 것', r.status === 'stop' && near(r.exit, 198), r);
ok('한 봉에서 둘 다면 손절', S({ 5: [200, 210, 190, 200] }, [200, 210, 190, 200]).status === 'stop');
ok('첫 봉도 센다', S({ 0: [200, 207, 200, 200] }, [200, 207, 200, 200]).status === 'target');
ok('15시 이후 일봉 고가', S({}, [200, 207, 200, 206]).status === 'target');
ok('15시 이후 둘 다면 손절', S({}, [200, 207, 190, 206]).status === 'stop');
r = S({}, [200, 201, 199, 201]);
ok('미도달은 종가', r.status === 'none' && r.exit === 201 && near(r.net, 0.003), r);
r = S({ 0: [200, 210, 190, 200], 13: [150, 150, 150, 150], 14: [150, 155, 150, 150] }, [200, 210, 150, 200], { at: '2026-12-22T01:02:00+00:00' });
ok('장중 기록은 기록 뒤 첫 봉', r.entry === 150 && r.date === '2026-12-22' && r.status === 'target', r);
ok('기록한 분에 이미 시작한 봉은 뺀다', S({ 12: [150, 150, 150, 150] }, [200, 200, 150, 200], { at: '2026-12-22T01:00:30+00:00' }).entry === 200);

const one = (priceTime, now, m5 = bars('2026-12-22', 200)) => E.scoreSim(mk([dbar('2026-12-22', 200, 200, 200, 200)], m5, priceTime), sim, ms(now));
ok('장중에는 기다린다', one('2026-12-22T05:00:00Z', '2026-12-22T05:20:00Z') === null);
ok('마감 직후 30분은 기다린다', one(CLOSE, '2026-12-22T06:45:00Z') === null);
ok('오래된 시세면 기다린다', one('2026-12-22T05:00:00Z', '2026-12-22T09:00:00Z') === null);
ok('5분봉이 모자라면 3일은 기다린다', one(CLOSE, '2026-12-22T09:00:00Z', bars('2026-12-22', 200, {}, 20)) === null);
ok('그 뒤에는 판정 불가', one(CLOSE, '2026-12-26T09:00:00Z', bars('2026-12-22', 200, {}, 20)).status === 'void');
const next = mk([dbar('2026-12-23', 200, 200, 200, 200)], bars('2026-12-23', 200), '2026-12-23T06:30:20Z');
ok('휴장이면 다음 거래일', E.scoreSim(next, sim, ms('2026-12-23T07:37:00Z')).date === '2026-12-23');
ok('아직 거래일이 안 옴', E.scoreSim(mk([dbar('2026-12-21', 200, 200, 200, 200)], [], '2026-12-21T06:30:20Z'), sim, NOW) === null);

// 리포트의 가격 계획: 진입 95~100, 목표 120, 손절 90, 기한 12/24
const rep = (o = {}) => ({ at: '2026-12-21T17:00:00+00:00', deadline: '2026-12-24', report: { asOf: '2026-12-21', price: 105, verdict: '매수 우위', conviction: 55, plan: { entry: [95, 100], target: 120, stop: 90 }, analysts: [{ role: '갑', stance: '긍정' }, { role: '을', stance: '중립' }], ...o } });
const D = ['2026-12-22', '2026-12-23', '2026-12-24'];
const P = (list, end = '2026-12-24', o, now = end) => E.scorePlan(mk(list.map(([i, d]) => dbar(D[i], ...d)), list.flatMap(([i, d, over]) => over ? bars(D[i], d[0], over) : []), end + 'T06:30:20Z'), rep(o), ms(now + 'T07:37:00Z'));
const flat = [105, 105, 105, 105];
r = P([[0, [105, 105, 99, 101], { 3: [105, 105, 99, 101] }], [1, [105, 121, 101, 119], { 3: [105, 121, 101, 119] }]], D[1]);
ok('위쪽 가격에 진입, 결판나면 기한 전에 채점', r.status === 'target' && r.entry === 100 && r.exit === 120 && near(r.net, 0.1977) && r.entryDate === D[0] && r.exitDate === D[1], r);
ok('결판 전에는 기다린다', P([[0, [105, 105, 99, 101], {}]], D[0]) === null);
ok('닿지 않으면 진입 안 함', P([[0, flat, {}], [1, flat, {}], [2, flat, {}]]).status === 'noentry');
r = P([[0, [97, 97, 97, 97], {}], [1, [97, 97, 97, 97], {}], [2, [97, 98, 97, 98], {}]]);
ok('더 싸게 시작하면 시가, 기한에는 종가', r.status === 'none' && r.entry === 97 && r.exit === 98, r);
ok('손절가 아래 시작은 계획 무효', P([[0, [88, 125, 88, 100], {}]], D[0]).status === 'noentry');
ok('진입한 봉의 목표는 인정하지 않음', P([[0, [105, 121, 99, 105], { 3: [105, 121, 99, 105] }]], D[0]) === null);
ok('진입한 봉의 손절은 인정', P([[0, [105, 121, 89, 105], { 3: [105, 121, 89, 105] }]], D[0]).status === 'stop');
ok('시가 진입한 봉은 목표도 인정', P([[0, [99, 121, 99, 105], { 0: [99, 121, 99, 105] }]], D[0]).status === 'target');
r = P([[0, [105, 105, 99, 101], { 3: [105, 105, 99, 101] }], [1, [85, 86, 84, 85], {}]], D[1]);
ok('갭으로 손절 아래 시작하면 시가', r.status === 'stop' && r.exit === 85, r);
const noM5 = [[0, [105, 106, 99, 104]], [1, [104, 125, 80, 100]]];
ok('5분봉이 늦으면 기다린다', P(noM5, D[1]) === null);
r = P(noM5, D[1], {}, '2026-12-28');
ok('5분봉이 없으면 일봉, 둘 다면 손절', r.status === 'stop' && r.exit === 90, r);
ok('매도 우위는 따로 표시', P([[0, [88, 88, 88, 88], {}]], D[0], { verdict: '매도 우위' }).group === '다시 살 조건');
const split = mk([dbar('2026-12-21', 52, 53, 52, 52.5), dbar(D[0], 52, 52, 49, 51)], bars(D[0], 52, { 3: [52, 52, 49, 51], 9: [51, 61, 51, 51] }), D[0] + 'T06:30:20Z');
r = E.scorePlan(split, rep(), ms(D[0] + 'T07:37:00Z'));
ok('액면분할은 비율 조정', r.status === 'target' && r.entry === 50 && r.exit === 60, r);

// 직원 입장: 매일 ±1% 움직인 과거. 폭 = 0.43 × 하루 변동 × √3
const past = Array.from({ length: 80 }, (_, i) => { const c = 105 * (i % 2 ? 1 : Math.exp(-0.01)); return [dayOf('2026-12-21') - (79 - i) * 86400, c, c, c, c, 1]; });
const st = (c, last = D[2], end = last) => E.scoreStance(mk([...past, dbar(last, c, c, c, c)], [], end + 'T06:30:20Z'), rep(), ms(end + 'T07:37:00Z'));
r = st(107);
ok('폭 계산', near(r.band, 0.43 * 0.01 * Math.sqrt(3)), r);
ok('폭 이상 오르면 긍정', r.outcome === '긍정' && r.staff[0].hit && !r.staff[1].hit && r.verdict.hit && r.conviction === 55, r);
ok('사이면 중립', st(105.5).outcome === '중립' && st(105.5).staff[1].hit && !st(105.5).verdict.hit);
ok('폭 이상 내리면 부정', st(103).outcome === '부정');
ok('기한 전에는 기다린다', st(107, D[1]) === null);
const hol = E.scoreStance(mk([...past, dbar(D[1], 107, 107, 107, 107), dbar('2026-12-28', 90, 90, 90, 90)], [], '2026-12-28T03:00:00Z'), rep(), ms('2026-12-28T03:10:00Z'));
ok('기한이 휴장이면 그 전 거래일', hol.date === D[1] && hol.close === 107, hol);

print(`${n - fails}/${n} 통과`);
if (fails) throw new Error('테스트 실패');
