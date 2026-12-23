// 장부의 채점 결과를 다음 토론에 줄 짧은 글로 요약한다. 읽기만 하고 아무것도 기록하지 않는다
// 사용: sh tools/run.sh tools/lessons.js [장부 파일=public/ledger/log.jsonl]
load('public/engine.js');
globalThis.lessons = log => {
  const FEW = 20, FEW_DAYS = 10, RECENT = 5; // 앱 성적표와 같은 기준: 20건보다 적으면 비율을 보여주지 않는다
  const c = globalThis.Engine.scorecard(log), out = ['지난 예측의 채점 결과 (모든 종목)'];
  if (!c.scored) return [...out, `채점한 예측이 없음. 채점 대기 ${c.pending}건. 이번 토론에서는 지난 결과를 근거로 쓰지 않는다.`].join('\n');
  const pc = x => `${Math.round(100 * x)}%`, gain = x => `${x > 0 ? '+' : ''}${(100 * x).toFixed(2)}%`, three = o => ['target', 'stop', 'none'].map(k => pc(o[k])).join('/');
  let few = false;
  const tag = n => { if (n < FEW) few = true; return n < FEW ? ' [관찰 중]' : ''; }, hits = o => `${o.n}번 중 ${o.hits}번${o.n < FEW ? '' : ` (${pc(o.hits / o.n)})`}${tag(o.n)}`;
  const live = i => !!(i.entry.session && i.entry.session.live);
  for (const [S, label, pick] of [[c.sims, '확률표(장 전 기록)', i => !live(i)], [c.simsLive, '확률표(장중 기록, 따로 셈)', live]]) {
    if (!(S.n + S.void)) continue;
    const k = s => c.items.filter(i => pick(i) && i.scores.sim && i.scores.sim.status === s).length, n = S.n;
    const obs = n < FEW || S.dates < FEW_DAYS; if (obs) few = true;
    out.push(`${label} ${n}건(거래일 ${S.dates}일)${obs ? ' [관찰 중]' : ''}: 목표 ${k('target')}, 손절 ${k('stop')}, 미도달 ${k('none')}, 판정 불가 ${S.void}`);
    if (!obs) out.push(`  목표/손절/미도달 실제 ${three(S.real)}, 비용 뺀 평균 손익 ${gain(S.net)}`, ...S.windows.map(w => `  ${w.days}일 예측 ${three(w)}, 오차 ${w.brier.toFixed(2)}`));
  }
  for (const [g, p] of Object.entries(c.plans)) {
    const n = p.target + p.stop + p.none;
    out.push(`${g} ${n}건${tag(n)}: 목표 ${p.target}, 손절 ${p.stop}, 기한 종료 ${p.none}, 진입 안 함 ${p.noentry}, 판정 불가 ${p.void}${n >= FEW ? `, 비용 뺀 평균 손익 ${gain(p.net)}` : ''}`);
  }
  if (c.verdict.n) out.push('맞힌 횟수', ...c.staff.map(a => `  ${a.role}: ${hits(a)}`), `  최종 결론: ${hits(c.verdict)}`, ...c.conviction.map(b => `  확신도 ${b.band}대: ${hits(b)}`));
  if (c.views.n + c.views.void) out.push(`가벼운 분석 ${c.views.n}건${tag(c.views.n)} (토론 없음, 따로 셈): 정리 입장 ${hits(c.views)}`, ...c.views.staff.map(a => `  ${a.role}: ${hits(a)}`));
  const NAME = { target: '목표 도달', stop: '손절', none: '둘 다 미도달', noentry: '진입 안 함', void: '판정 불가' };
  const one = s => `${s.date} ` + (s.status === 'scored' ? `직원 입장은 ‘${s.outcome}’이 맞음 (가격 ${gain(s.change)}), 최종 결론 ‘${s.verdict.said}’ ${s.verdict.hit ? '맞음' : '틀림'}`
    : `${s.part === 'stance' ? '직원 입장 ' : s.part === 'plan' ? '가격 계획 ' : ''}${s.part === 'plan' && s.status === 'none' ? '기한 종료' : NAME[s.status]}${s.reason ? `: ${s.reason}` : ''}${s.net === undefined ? '' : ` (비용 빼고 ${gain(s.net)})`}`);
  const newest = i => Math.max(...Object.values(i.scores).map(s => s.no));
  out.push('최근에 채점한 예측', ...c.items.filter(i => Object.keys(i.scores).length).sort((a, b) => newest(b) - newest(a)).slice(0, RECENT)
    .map(({ entry: e, scores, corrections }) => `- 장부 ${e.no}번 ${e.name || (e.report || e.view).name} ${{ sim: '확률표', view: '가벼운 분석' }[e.type] || '리포트'}: ${[...Object.values(scores).map(one), ...corrections.map(x => `정정: ${x}`)].join('; ')}`));
  out.push(`채점 대기 ${c.pending}건.`);
  if (few) out.push('[관찰 중]은 채점이 20건보다 적다는 뜻이다(확률표는 서로 다른 거래일이 10일보다 적어도). 실력으로 해석하지 않고 이것을 근거로 규칙을 바꾸지 않는다.');
  return out.join('\n');
};
if (!globalThis.LESSONS_TEST) print(globalThis.lessons(readFile((typeof args !== 'undefined' ? args : typeof arguments !== 'undefined' ? arguments : [])[0] || 'public/ledger/log.jsonl').split('\n').filter(Boolean).map(x => JSON.parse(x))));
