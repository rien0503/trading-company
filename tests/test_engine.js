load('public/engine.js');
const E = globalThis.Engine; let fails = 0, n = 0;
const ok = (name, c, info = '') => { n++; if (!c) { fails++; print('실패: ' + name + ' ' + info); } };
const near = (a, b, e) => Math.abs(a - b) <= e;
const throws = f => { try { f(); return false; } catch (e) { return true; } };

ok('sma', JSON.stringify(E.sma([1, 2, 3, 4], 2)) === '[null,1.5,2.5,3.5]');
ok('ema 첫값은 평균', E.ema([1, 2, 3, 4], 3)[2] === 2 && E.ema([1, 2, 3, 4], 3)[3] === 3);
ok('rsi 상승만', E.rsi(Array.from({ length: 20 }, (_, i) => i + 1))[19] === 100);
ok('rsi 변화 없음', E.rsi(Array(20).fill(5))[19] === 50);
// 널리 쓰이는 와일더 RSI 예제 (첫 값 70.46)
const w = [44.3389, 44.0902, 44.1497, 43.6124, 44.3278, 44.8264, 45.0955, 45.4245, 45.8433, 46.0826, 45.8931, 46.0328, 45.6140, 46.2820, 46.2820];
ok('rsi 기준값', near(E.rsi(w)[14], 70.53, 0.1), E.rsi(w)[14]);
ok('macd 길이', E.macd(Array.from({ length: 60 }, (_, i) => i)).hist[40] !== null);
const bb = E.bollinger([...Array(10).fill(1), ...Array(10).fill(3)]);
ok('볼린저', near(bb.upper[19], 4, 1e-9) && near(bb.lower[19], 0, 1e-9));

// 추세선: 기울기 1인 지지선 위에서 출렁이는 가격
const tl = Array.from({ length: 100 }, (_, i) => { const p = 100 + i + 8 * Math.abs(Math.sin(i * Math.PI / 12)); return [i * 86400, p, p + 1, p - 1, p, 1]; });
const sup = E.autoTrendlines(tl).find(l => l.kind === '지지선');
ok('지지선 기울기', sup && near((sup.p2.price - sup.p1.price) / ((sup.p2.time - sup.p1.time) / 86400), 1, 0.05));
ok('짧은 데이터는 빈 목록', E.autoTrendlines(tl.slice(0, 5)).length === 0);

const t = s => Date.parse(s);
ok('장중 남은 시간', E.sessionInfo('Asia/Seoul', t('2026-12-22T05:30:00Z')).leftMin === 60);
ok('마감 뒤는 전체', E.sessionInfo('Asia/Seoul', t('2026-12-22T08:00:00Z')).leftMin === 390);
ok('주말은 휴장', !E.sessionInfo('Asia/Seoul', t('2026-12-20T03:00:00Z')).live);
ok('뉴욕 서머타임', E.sessionInfo('America/New_York', t('2026-07-06T13:30:00Z')).live && !E.sessionInfo('America/New_York', t('2026-12-21T13:30:00Z')).live);

const date = (tz, s) => E.sessionInfo(tz, t(s)).date;
ok('개장 전은 오늘', date('Asia/Seoul', '2026-12-21T17:00:00Z') === '2026-12-22');
ok('장중은 오늘', date('Asia/Seoul', '2026-12-22T05:30:00Z') === '2026-12-22');
ok('마감 뒤는 다음 날', date('Asia/Seoul', '2026-12-22T08:00:00Z') === '2026-12-23');
ok('금요일 마감 뒤와 주말은 월요일', ['2026-12-18T08:00:00Z', '2026-12-19T03:00:00Z', '2026-12-20T03:00:00Z'].every(x => date('Asia/Seoul', x) === '2026-12-21'));
ok('뉴욕은 현지 날짜', date('America/New_York', '2026-12-22T01:00:00Z') === '2026-12-22' && date('America/New_York', '2026-12-21T20:00:00Z') === '2026-12-21');

// 하루 고저 폭이 일정한 가짜 시장
const daily = Array.from({ length: 130 }, (_, i) => [i * 86400, 100, 102, 98, 100, 1]);
const mk = { tz: 'Asia/Seoul', daily, m5: [] }, base = { now: t('2026-12-22T08:00:00Z'), window: 60, entry: 100, seed: 7 };
const r = E.simulate(mk, { ...base, target: 100.3, stop: 99.9 });
ok('합이 1만 번', r.nT + r.nS + r.nNone === 10000);
// 마감 전에 거의 다 결판나는 좁은 폭: 방향이 없으면 이론값은 손절폭/(손절폭+목표폭) = 25%
ok('1:3 이론값 25%', near(r.target, 0.25, 0.015) && r.none < 0.01, r.target + ' ' + r.none);
ok('방향 없으면 기대손익 0', near(E.simulate(mk, { ...base, target: 103, stop: 99 }).gross, 0, 0.0004));
ok('비용만큼 줄어듦', near(r.gross - E.simulate(mk, { ...base, target: 100.3, stop: 99.9, cost: 0.002 }).net, 0.002, 1e-12));
ok('같은 시드 같은 결과', E.simulate(mk, { ...base, target: 103, stop: 99 }).nT === E.simulate(mk, { ...base, target: 103, stop: 99 }).nT);
const late = E.simulate(mk, { ...base, now: t('2026-12-22T06:20:00Z'), target: 103, stop: 99 });
ok('마감 직전에는 미도달이 많다', late.none > 0.8, late.none);
ok('뒤집힌 가격 거부', throws(() => E.simulate(mk, { ...base, target: 99, stop: 101 })));
ok('빈 가격 거부', throws(() => E.simulate(mk, { ...base, target: NaN, stop: 99 })));
ok('데이터 부족 거부', throws(() => E.simulate({ ...mk, daily: daily.slice(0, 20) }, { ...base, target: 103, stop: 99 })));
ok('선물 거부', throws(() => E.simulate({ ...mk, kind: 'future' }, { ...base, target: 103, stop: 99 })));
ok('봉 마감까지 남은 초', E.barLeft(600, 60) === 60 && E.barLeft(637, 60) === 23 && E.barLeft(659.5, 60) === 1 && E.barLeft(637, 300) === 263);

// 일봉 추세선의 특정 거래일 가격. 화면의 일봉 차트처럼 거래일 수로 센다: 6일과 7일은 쉬는 날
const cal = [1, 2, 3, 4, 5, 8, 9].map(d => d * 86400), tline = { p1: { time: 86400, price: 100 }, p2: { time: 3 * 86400, price: 110 } };
ok('추세선은 쉬는 날을 빼고 센다', E.lineAt(cal, tline, 9 * 86400) === 130, E.lineAt(cal, tline, 9 * 86400));
ok('아직 일봉이 없는 오늘은 다음 칸', E.lineAt(cal, tline, 10 * 86400) === 135);
ok('두 점이 일봉에 없으면 계산하지 않는다', E.lineAt(cal.slice(1), tline, 9 * 86400) === null && E.lineAt(cal, { ...tline, p2: { time: 6 * 86400, price: 110 } }, 9 * 86400) === null);
ok('0원 이하와 선보다 이른 날은 비운다', E.lineAt(cal, { p1: tline.p1, p2: { time: 3 * 86400, price: 60 } }, 9 * 86400) === null && E.lineAt(cal, tline, 2 * 86400) === null);

print(`${n - fails}/${n} 통과`);
if (fails) throw new Error('테스트 실패');
