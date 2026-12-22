load('public/engine.js'); const E = globalThis.Engine;
// 봉 종류와 상관없이: 그 봉까지 150봉만 보고 추세선 근거. 출력 [n, 매수근거?, 매도근거?, 위쪽선닿음?]
const [inp] = typeof args !== 'undefined' ? args : arguments; const all = JSON.parse(readFile(inp)), out = [];
const BUY = /닿고 버팀|아래쪽 선에 닿음/, TOP = /에 닿고 밀림|채널 위쪽 선에 닿음|아래에서 닿음/;
for (let n = 30; n < all.length; n++) {
  const B = all.slice(Math.max(0, n - 149), n + 1);
  const R = E.channelReasons(B, E.channels(B));
  const b = R.some(r => r.kind === '매수 근거' && BUY.test(r.text)), s = R.some(r => r.kind === '매도 근거');
  const t = R.some(r => r.kind === '매도 근거' && TOP.test(r.text));
  if (b || t) out.push([n, b ? 1 : 0, s ? 1 : 0, t ? 1 : 0]);
}
print(JSON.stringify(out));
