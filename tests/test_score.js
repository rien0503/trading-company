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

// 조건부 계획 (규칙 2판): 조건 확인을 기록한 뒤부터 채점
const CP = { plan: { entry: [95, 100], target: 120, stop: 90, condition: '실적', cancelBelow: 92 } };
const Q = (cond, list, end) => E.scorePlan(mk(list.map(([i, d]) => dbar(D[i], ...d)), list.flatMap(([i, d, over]) => bars(D[i], d[0], over || {})), end + 'T06:30:20Z'), { ...rep(CP), condition: cond }, ms(end + 'T07:37:00Z'));
const low = [99, 121, 80, 105], okAt = { at: '2026-12-22T08:00:00+00:00', met: true };
ok('조건 확인 전에는 가격에 닿아도 기다린다', Q(undefined, [[0, low]], D[0]) === null);
r = Q({ at: '2026-12-22T08:00:00+00:00', met: false }, [[0, low]], D[0]);
ok('조건을 못 채우면 진입 안 함', r.status === 'noentry' && r.date === D[0] && r.reason === '조건을 채우지 못함', r);
r = Q(okAt, [[0, low], [1, [105, 121, 99, 121], { 3: [105, 105, 99, 101], 9: [101, 121, 101, 121] }]], D[1]);
ok('조건 확인 뒤의 가격부터 센다', r.status === 'target' && r.entry === 100 && r.entryDate === D[1], r);
ok('기한까지 확인이 없으면 진입 안 함', Q(undefined, [[0, low], [1, low], [2, low]], D[2]).reason === '기한까지 조건이 확인되지 않음');
const drop = mk([dbar(D[1], 101, 101, 91, 91), dbar(D[2], 105, 121, 99, 121)], [...bars(D[1], 101), ...bars(D[2], 105)], D[2] + 'T06:30:20Z');
r = E.scorePlan(drop, { ...rep({ plan: { ...CP.plan, entry: [80, 90.5], stop: 70 } }), condition: okAt }, ms(D[2] + 'T07:37:00Z'));
ok('진입 전에 종가가 취소 가격 아래면 진입 안 함', r.status === 'noentry' && r.date === D[1], r);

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

// 성적표 집계
const W = (t, s, x) => [{ days: 15, target: t, stop: s, none: x }], sm = (no, w) => ({ no, type: 'sim', symbol: 'A', windows: w }), sc = (ref, part, o) => ({ type: 'score', ref, part, ...o });
const rp = no => ({ no, type: 'report', symbol: 'A', report: {} });
const stance = (hit1, hit2, conviction, vh) => ({ status: 'scored', staff: [{ role: '갑', hit: hit1 }, { role: '을', hit: hit2 }], verdict: { hit: vh }, conviction });
const card = E.scorecard([sm(1, W(0.1, 0.6, 0.3)), sm(2, W(0.2, 0.5, 0.3)), sm(3, W(0.9, 0.1, 0)), sm(4, W(0.9, 0.1, 0)), rp(5), rp(6), rp(7),
  { no: 8, type: 'correction', ref: 5, reason: '오타' },
  sc(1, 'sim', { status: 'target', net: 0.04, brier: [{ days: 15, score: 0.2 }] }), sc(2, 'sim', { status: 'stop', net: -0.02, brier: [{ days: 15, score: 0.4 }] }), sc(3, 'sim', { status: 'void' }),
  sc(5, 'plan', { status: 'target', group: '매수 계획', net: 0.1 }), sc(6, 'plan', { status: 'noentry', group: '매수 계획' }), sc(7, 'plan', { status: 'stop', group: '다시 살 조건', net: -0.1 }),
  sc(5, 'stance', stance(true, false, 55, true)), sc(6, 'stance', stance(true, true, 58, false)), sc(7, 'stance', { status: 'void' })]);
const w15 = card.sims.windows[0];
ok('판정 불가와 채점 전은 평균에서 뺀다', card.sims.n === 2 && card.sims.void === 1 && near(card.sims.net, 0.01), card.sims);
ok('예측 평균과 실제 비율', near(w15.target, 0.15) && near(w15.stop, 0.55) && near(w15.brier, 0.3) && card.sims.real.target === 0.5 && card.sims.real.none === 0, card.sims);
ok('진입 안 함은 손익에서 뺀다', card.plans['매수 계획'].noentry === 1 && card.plans['매수 계획'].target === 1 && near(card.plans['매수 계획'].net, 0.1), card.plans);
ok('다시 살 조건은 섞지 않는다', card.plans['다시 살 조건'].stop === 1 && card.plans['매수 계획'].stop === 0);
ok('직원별 적중', JSON.stringify(card.staff) === '[{"role":"갑","n":2,"hits":2},{"role":"을","n":2,"hits":1}]', card.staff);
ok('최종 결론과 확신도', card.verdict.n === 2 && card.verdict.hits === 1 && card.conviction.length === 1 && card.conviction[0].band === 50 && card.conviction[0].said === 56.5 && card.conviction[0].hits === 1, card.conviction);
ok('최신순 목록과 정정, 대기 수', card.items[0].entry.no === 7 && card.items.find(i => i.entry.no === 5).corrections[0] === '오타' && card.pending === 1 && card.items.length === 7, card.pending);
const dcard = E.scorecard([sm(1, W(0.3, 0.3, 0.4)), sm(2, W(0.3, 0.3, 0.4)), sm(3, W(0.3, 0.3, 0.4)),
  sc(1, 'sim', { status: 'stop', date: '2026-12-22', net: -0.01, brier: [{ days: 15, score: 0.3 }] }), sc(2, 'sim', { status: 'stop', date: '2026-12-22', net: -0.01, brier: [{ days: 15, score: 0.3 }] }),
  sc(3, 'sim', { status: 'none', date: '2026-12-23', net: 0, brier: [{ days: 15, score: 0.3 }] })]);
ok('확률표는 서로 다른 거래일 수를 센다(관찰 중: 20건 + 10일, 2026-12-23 대표 결정)', dcard.sims.dates === 2 && dcard.sims.n === 3, dcard.sims);
const none = E.scorecard([]);
ok('빈 장부', none.items.length === 0 && none.sims.n === 0 && none.simsLive.n === 0 && none.sims.net === null && none.staff.length === 0 && none.scored === 0);

// 가벼운 분석(3판): 직원 입장 규칙 그대로, 정리 입장을 따로 센다
const vw = (verdict, stances) => ({ no: 1, type: 'view', symbol: 'A', deadline: D[2], view: { asOf: '2026-12-21', price: 105, verdict, analysts: stances.map((x, i) => ({ role: ['기술적 분석', '뉴스 분석'][i], stance: x })) } });
const sv = (c, v, end = D[2]) => E.scoreView(mk([...past, dbar(D[2], c, c, c, c)], [], end + 'T06:30:20Z'), v, ms(end + 'T07:37:00Z'));
r = sv(103, vw('부정', ['부정', '중립']));
ok('가벼운 분석: 부정이 맞음', r.status === 'scored' && r.outcome === '부정' && r.verdict.said === '부정' && r.verdict.hit && r.staff[0].hit && !r.staff[1].hit, r);
ok('가벼운 분석: 중립 정리가 틀림', sv(107, vw('중립', ['중립'])).verdict.hit === false);
ok('가벼운 분석: 기한 전에는 기다린다', sv(107, vw('중립', ['중립']), D[1]) === null);
const vcard = E.scorecard([{ ...vw('부정', ['부정']), no: 1 }, { ...vw('중립', ['중립']), no: 2 }, rp(3),
  sc(1, 'view', { status: 'scored', staff: [{ role: '기술적 분석', hit: true }], verdict: { said: '부정', hit: true } }), sc(3, 'stance', stance(true, true, 50, true))]);
ok('가벼운 분석은 리포트 성적과 섞지 않는다', vcard.views.n === 1 && vcard.views.hits === 1 && vcard.views.staff[0].role === '기술적 분석' && vcard.verdict.n === 1 && vcard.staff.length === 2 && vcard.pending === 2, vcard);

print(`${n - fails}/${n} 통과`);
if (fails) throw new Error('테스트 실패');
