load('public/engine.js'); globalThis.LESSONS_TEST = true; load('tools/lessons.js');
const L = log => globalThis.lessons(log); let fails = 0, n = 0;
const ok = (name, c, info) => { n++; if (!c) { fails++; print('실패: ' + name + '\n' + info); } };
const W = [{ days: 15, target: 0.1, stop: 0.6, none: 0.3 }];
const sims = (k, status, days = 1) => Array.from({ length: k }, (_, i) => [{ no: 2 * i + 1, type: 'sim', symbol: 'A', name: '가', windows: W },
  { no: 2 * i + 2, type: 'score', ref: 2 * i + 1, part: 'sim', status, date: `2026-12-${String(1 + i % days).padStart(2, '0')}`, net: -0.01, brier: [{ days: 15, score: 0.26 }] }]).flat();
const rep = (hit, v) => [{ no: 1, type: 'report', symbol: 'A', deadline: '2027-02-15', report: { name: '가', verdict: '중립', conviction: 42 } },
  { no: 2, type: 'score', ref: 1, part: 'plan', group: '매수 계획', status: 'noentry', date: '2027-01-08', reason: '조건을 채우지 못함' },
  { no: 3, type: 'score', ref: 1, part: 'stance', status: 'scored', date: '2027-02-15', change: 0.05, outcome: '긍정', staff: [{ role: '뉴스 분석', stance: '긍정', hit }], verdict: { said: '중립', hit: v }, conviction: 42 }];

let t = L([]);
ok('빈 장부', t.includes('채점한 예측이 없음') && !t.includes('%'), t);
t = L([{ no: 1, type: 'sim', symbol: 'A', name: '가', windows: W }]);
ok('기록만 있으면 채점 없음과 대기 수', t.includes('채점한 예측이 없음') && t.includes('대기 1건'), t);
t = L(sims(19, 'stop'));
ok('19건은 관찰 중이고 비율을 숨긴다', t.includes('확률표(장 전 기록) 19건(거래일 1일) [관찰 중]') && t.includes('손절 19') && !t.includes('60%'), t);
ok('관찰 중이면 규칙을 바꾸지 말라고 적는다', t.includes('규칙을 바꾸지 않는다'), t);
t = L(sims(20, 'stop'));
ok('20건이어도 거래일이 10일보다 적으면 관찰 중(2026-12-23 대표 결정)', t.includes('20건(거래일 1일) [관찰 중]') && !t.includes('15일 예측'), t);
t = L(sims(20, 'stop', 10));
ok('20건, 거래일 10일부터 예측과 실제를 비교한다', !t.includes('관찰 중') && t.includes('실제 0%/100%/0%') && t.includes('15일 예측 10%/60%/30%'), t);
t = L(rep(true, false));
ok('직원 결과는 횟수로만', t.includes('뉴스 분석: 1번 중 1번 [관찰 중]') && t.includes('최종 결론: 1번 중 0번 [관찰 중]') && !t.includes('100%'), t);
ok('진입 안 함은 진입 건수에 넣지 않는다', t.includes('매수 계획 0건 [관찰 중]') && t.includes('진입 안 함 1'), t);
ok('최근 결과에 이유가 있다', t.includes('장부 1번 가 리포트') && t.includes('조건을 채우지 못함') && t.includes('긍정'), t);
t = L([...sims(8, 'stop'), { no: 17, type: 'correction', ref: 15, reason: '가격 오타' }]);
ok('최근 결과는 5건까지, 정정을 함께 보여준다', (t.match(/^- 장부 \d+번/gm) || []).length === 5 && t.includes('가격 오타'), t);
t = L([{ no: 1, type: 'sim', symbol: 'A', name: '가', windows: W }, { no: 2, type: 'score', ref: 1, part: 'sim', status: 'void', date: '2026-12-22', reason: '그날 시세가 모자람' }]);
ok('판정 불가만 있으면 0건으로 센다', t.includes('확률표(장 전 기록) 0건(거래일 0일) [관찰 중]') && t.includes('판정 불가 1'), t);

const liveSim = [{ no: 1, type: 'sim', symbol: 'A', name: '가', windows: W, session: { live: true, leftMin: 68 } }, { no: 2, type: 'score', ref: 1, part: 'sim', status: 'none', date: '2026-12-22', net: 0, brier: [{ days: 15, score: 0.2 }] }];
t = L([...sims(3, 'stop').map(e => ({ ...e, no: e.no + 10, ref: e.ref && e.ref + 10 })), ...liveSim]);
ok('장중 기록 확률표는 따로 센다', t.includes('확률표(장 전 기록) 3건') && t.includes('확률표(장중 기록, 따로 셈) 1건') && t.includes('미도달 1'), t);

print(`${n - fails}/${n} 통과`);
if (fails) throw new Error('테스트 실패');
