// 채점할 때가 된 예측을 찾아 결과를 JSON으로 출력한다. 기록은 tools/ledger.py score가 한다
load('public/engine.js');
const E = globalThis.Engine, data = {}, out = [];
const log = readFile('public/ledger/log.jsonl').split('\n').filter(Boolean).map(x => JSON.parse(x));
const seen = new Set(log.filter(e => e.type === 'score').map(e => e.ref + e.part));
const get = s => { if (!(s in data)) { try { data[s] = JSON.parse(readFile(`public/data/${s}.json`)); } catch (e) { data[s] = null; } } return data[s]; };
const tidy = x => JSON.parse(JSON.stringify(x, (k, v) => typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v));
for (const e of log) for (const [part, f] of { sim: [['sim', E.scoreSim]], report: [['plan', E.scorePlan], ['stance', E.scoreStance]], view: [['view', E.scoreView]] }[e.type] || []) {
  if (seen.has(e.no + part) || !get(e.symbol)) continue;
  const r = f(get(e.symbol), { ...e, condition: log.find(c => c.type === 'condition' && c.ref === e.no) }, Date.now());
  if (r) out.push({ ref: e.no, part, symbol: e.symbol, rules: e.rules || 1, ...tidy(r) });
}
print(JSON.stringify(out));
