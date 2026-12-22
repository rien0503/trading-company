# 일봉 그림자 기록용 시나리오 1~4 규칙. docs/scenarios.md의 "같은 관점" 시험과 같은 코드다. 시험 결과가 바뀌지 않도록 함부로 고치지 않는다.
"""봉 종류(일봉·5분봉·1분봉)와 상관없이 같은 규칙. 모든 길이는 '봉 개수'로 센다.
다음 날로 넘겨 보유 가능, 장외 시간 거래 가능. 판단은 그 봉까지의 자료만."""
import json, math, collections, sys, os
def day(t): return t // 86400
def ktick(p):
    for lim, t in [(2000, 1), (5000, 5), (20000, 10), (50000, 50), (200000, 100), (500000, 500)]:
        if p < lim: return t
    return 1000
MKT = {"미장": dict(names=["AAPL","NVDA","TSLA","RGTI","IREN","RKLB","PLTR","SPCX","SOXL","SOXS","IONQ","DXYZ"], cost=0.002, tick=lambda p: 0.01),
       "국장": dict(names=["005930.KS","000660.KS","005380.KS","053800.KQ"], cost=0.0023, tick=ktick)}
NAME = {"AAPL":"애플","NVDA":"엔비디아","TSLA":"테슬라","RGTI":"리게티","IREN":"아이렌","RKLB":"로켓랩","PLTR":"팔란티어","SPCX":"SPCX","SOXL":"SOXL","SOXS":"SOXS","IONQ":"아이온큐","DXYZ":"데스티니테크100",
        "005930.KS":"삼성전자","000660.KS":"SK하이닉스","005380.KS":"현대차","053800.KQ":"안랩"}
def IDX(tf, mk, s):
    if tf == "d1": return "^IXIC" if mk == "미장" else ("^KQ11" if s.endswith(".KQ") else "^KS11")
    return "QQQ" if mk == "미장" else ("229200.KS" if s.endswith(".KQ") else "069500.KS")
def ema(xs, n):
    a = 2/(n+1); e = xs[0]; out = []
    for x in xs: e = a*x + (1-a)*e; out.append(e)
    return out
class S:
    """한 종목의 지표를 미리 계산 (k번째 값은 k번째 봉까지만 사용)"""
    def __init__(self, B):
        self.B = B; n = len(B); c = [x[4] for x in B]; self.c = c
        tr = [0] + [max(B[k][2], B[k-1][4]) - min(B[k][3], B[k-1][4]) for k in range(1, n)]
        self.atr = [sum(tr[max(1, k-13):k+1]) / max(1, min(14, k)) for k in range(n)]
        self.v20 = [sum(x[5] for x in B[max(0, k-20):k]) / max(1, min(20, k)) for k in range(n)]
        cs = [0]; 
        for x in c: cs.append(cs[-1] + x)
        self.sma = lambda k, m: (cs[k+1] - cs[k+1-m]) / m if k+1 >= m else None
        pv = [0]; vv = [0]
        for x in B: pv.append(pv[-1] + (x[2]+x[3]+x[4])/3*x[5]); vv.append(vv[-1] + x[5])
        self.vwap20 = lambda k: (pv[k+1]-pv[max(0,k-19)]) / (vv[k+1]-vv[max(0,k-19)]) if vv[k+1]-vv[max(0,k-19)] > 0 else c[k]
        self.e60 = ema(c, 60)
def index_ok(Q, qt, t):
    """지수: 그 시각까지 마지막 봉 종가 > 지수 20봉 평균 (같은 봉 종류)"""
    import bisect
    k = bisect.bisect_right(qt, t) - 1
    if k < 20: return False
    return Q.c[k] > Q.sma(k, 20)
def exit_fixed(B, j0, e, st, tg, tk):
    for j in range(j0, len(B)):
        x = B[j]
        if x[3] <= st: return ("손절", min(st, x[1]) - tk, j)
        if x[2] >= tg: return ("목표", max(tg, x[1]), j)
    return ("자료 끝", B[-1][4] - tk, len(B)-1)
def exit_trail(B, S_, j0, e, w, tk, top):
    """시나리오 2: +1R 이상에서 위쪽선 닿음/큰 거래량 하락장악형이면 절반 익절, 손절가는 봉마다 올림"""
    stop, half, parts = e - w, None, []
    for j in range(j0, len(B)):
        x = B[j]
        if half == "예약": parts.append((x[1] - tk, 0.5)); half = "완료"
        if x[3] <= stop:
            parts.append((min(stop, x[1]) - tk, 1 - 0.5*(half is not None))); return parts, j
        p = B[j-1]
        eng = p[4] > p[1] and x[4] < x[1] and x[1] >= p[4] and x[4] <= p[1] and x[5] > max(y[5] for y in B[max(0,j-20):j] or [0])
        if half is None and x[4] >= e + w and (j in top or eng): half = "예약"
        cand = min(min(y[3] for y in B[j-4:j+1]) - tk, x[4] - 1.5*S_.atr[j])
        stop = max(stop, math.floor(cand/tk)*tk)
    parts.append((B[-1][4] - tk, 1 - 0.5*(half is not None))); return parts, len(B)-1
def mk_trade(mk, s, B, t_in, j_in, e, st, tg, kind, C, tk, parts=None, j_out=None, res=None):
    w = e - st; per = w + tk + e*C
    if parts is None:
        res, px, j_out = exit_fixed(B, j_in, e, st, tg, tk); parts = [(px, 1.0)]
    R = sum(q*((px - e) - (e+px)/2*C) for px, q in parts) / per
    return dict(mk=mk, s=s, name=NAME[s], t=t_in, d=day(t_in), tout=B[j_out][0], e=e, R=R, risk_frac=per/e, kind=kind, res=res or ("절반 익절 후 손절" if len(parts) == 2 else "손절/끝"), hold=j_out - j_in + 1)
def ok_cost(e, st, tg, C):
    w = e - st
    return w > 0 and e*C <= 0.20*w and (tg is None or (tg - e)/w >= 1.5)
def run(tf, mk, which):
    c = MKT[mk]; C = c["cost"]; out = {k: [] for k in which}; info = collections.Counter()
    for s in c["names"]:
        p = f"uni/{tf}/{s}.json"
        if not os.path.exists(p): continue
        B = json.load(open(p)); X = S(B)
        Qb = json.load(open(f"uni/{tf}/{IDX(tf, mk, s)}.json")); Q = S(Qb); qt = [x[0] for x in Qb]
        SG = {r[0]: r for r in json.load(open(f"uni/{tf}/{s}.sig.json"))}; top = {n for n, b, sl, t in SG.values() if t}
        n0 = 30
        # ---------- 시나리오 1·2: 추세선 지지 매수 ----------
        if "1" in which or "2" in which:
            busy = {"1": 0, "2": 0}
            for n, b, sl, t in SG.values():
                if not b or sl or n + 1 >= len(B): continue
                x = B[n]
                if x[4] < X.vwap20(n) or x[5] < X.v20[n]: continue
                if x[4] < X.e60[n] and X.e60[n] < X.e60[n-3]: continue          # 큰 흐름(60봉 EMA)이 내려가는 중이면 안 삼
                if not index_ok(Q, qt, x[0]): continue
                tk = c["tick"](B[n+1][1]); e = round((B[n+1][1] + tk)/tk)*tk
                w = math.ceil(max(e - (min(y[3] for y in B[n-4:n+1]) - tk), 1.5*X.atr[n])/tk)*tk
                st = e - w
                if not ok_cost(e, st, None, C): continue
                if "1" in which and n >= busy["1"]:
                    r = mk_trade(mk, s, B, B[n+1][0], n+1, e, st, e + 2*w, "1", C, tk); out["1"].append(r); busy["1"] = n + r["hold"] + 1
                if "2" in which and n >= busy["2"]:
                    parts, jo = exit_trail(B, X, n+1, e, w, tk, top)
                    r = mk_trade(mk, s, B, B[n+1][0], n+1, e, st, None, "2", C, tk, parts, jo); out["2"].append(r); busy["2"] = jo + 1
        # ---------- 시나리오 3: 돌파 ----------
        if "3" in which:
            busy = 0
            for n in range(250, len(B)-1):
                if n < busy: continue
                x = B[n]; cl = x[4]; a = X.atr[n]
                m = [X.sma(n, 60), X.sma(n, 120), X.sma(n, 240)]
                if max(m) - min(m) > 1.5*a: continue                               # 이평선 수렴
                if not (cl > B[n-60][4] and cl > B[n-120][4] and cl > B[n-240][4]): continue   # 캔들 카운팅 우상향
                box = B[n-12:n]; H = max(y[2] for y in box); L = min(y[3] for y in box)
                if H - L > 4*a or cl <= H or x[5] < 2*X.v20[n]: continue
                if not index_ok(Q, qt, x[0]): continue
                tk = c["tick"](B[n+1][1]); e = round((B[n+1][1] + tk)/tk)*tk; st = L - tk
                ph = max(y[2] for y in B[n-120:n-12]); tg = ph if ph > e else e + 2*(e - st)
                if not ok_cost(e, st, tg, C): continue
                r = mk_trade(mk, s, B, B[n+1][0], n+1, e, st, tg, "3", C, tk); out["3"].append(r); busy = n + r["hold"] + 1
        # ---------- 시나리오 4: 눌림목 예측 ----------
        if "4" in which:
            busy = 0; n = 250
            while n < len(B) - 61:
                x = B[n]; body = x[4] - x[1]
                if not (body > 0 and body >= 2*X.atr[n] and x[5] >= 3*X.v20[n] and x[4] > max(y[2] for y in B[n-30:n])): n += 1; continue
                info["기준봉"] += 1; b = n; Sv = max(y[2] for y in B[b-30:b]); done = False
                for k in range(b+2, min(b+61, len(B)-1)):
                    if B[k][3] > Sv: continue
                    info["지지선 닿음"] += 1
                    P = max(y[2] for y in B[b:k]); pk = max(range(b, k), key=lambda i: B[i][2])
                    rally = B[b:pk+1]; pull = B[pk+1:k]
                    if P < B[b][1] + 1.5*body: break
                    info["기준 마디"] += 1
                    if pull and sum(y[5] for y in pull)/len(pull) >= sum(y[5] for y in rally)/len(rally): break
                    info["눌림 거래량 줄어듦"] += 1
                    if not (Sv > B[k-60][4] and Sv > B[k-120][4]): break
                    info["이평 우상향"] += 1
                    if not index_ok(Q, qt, B[k-1][0]): break
                    if k < busy: break
                    tk = c["tick"](Sv); e = min(Sv, B[k][1]); st = math.floor((Sv - max(0.5*X.atr[k-1], tk))/tk)*tk
                    if not ok_cost(e, st, P, C): break
                    info["체결"] += 1
                    if B[k][3] <= st:
                        px = min(st, B[k][1]) - tk; per = e - st + tk + e*C
                        r = dict(mk=mk, s=s, name=NAME[s], t=B[k][0], d=day(B[k][0]), tout=B[k][0], e=e, R=((px-e)-(e+px)/2*C)/per, risk_frac=per/e, kind="4", res="손절", hold=1)
                    else:
                        r = mk_trade(mk, s, B, B[k][0], k+1, e, st, P, "4", C, tk); r["t"] = B[k][0]; r["d"] = day(B[k][0])
                    out["4"].append(r); busy = k + r["hold"] + 1; done = True; break
                n = b + 1
    return out, info
def account(T, seed=10_000_000):
    eq, log, busy = seed, [], -1; cnt = collections.Counter(); start = {}; stopday = set()
    for r in sorted(T, key=lambda r: r["t"]):
        if r["t"] <= busy or cnt[r["d"]] >= 5 or r["d"] in stopday: continue
        start.setdefault(r["d"], eq); risk = eq*0.003; f = min(1, eq/(risk/r["risk_frac"]))
        pnl = r["R"]*risk*f; eq += pnl; cnt[r["d"]] += 1; busy = r["tout"]
        log.append({**r, "pnl": pnl, "eq": eq})
        if eq <= start[r["d"]]*0.985: stopday.add(r["d"])
    return log
def report(tf, label, since=None):
    print(f"\n==================== {label} ====================")
    for mk in ["미장", "국장"]:
        out, info = run(tf, mk, ["1", "2", "3", "4"])
        print(f"### {mk}   (시나리오 4 단계: {dict(info)})")
        for k, nm in [("1","지지 닿고 버팀, 고정 1:2"), ("2","같은 진입, 절반 익절+손절 올리기"), ("3","돌파"), ("4","눌림목 예측")]:
            T = [r for r in out[k] if since is None or r["t"] >= since]
            L = account(T); eq = L[-1]["eq"] if L else 1e7; peak, mdd = 1e7, 0
            for r in L: peak = max(peak, r["eq"]); mdd = min(mdd, r["eq"]/peak - 1)
            w = sum(r["pnl"] > 0 for r in L); hold = sorted(r["hold"] for r in L)
            print(f"  [{k} {nm}] 계좌 {len(L)}회 이익 {w}번 → {eq:,.0f}원 ({eq/1e7-1:+.2%}) 낙폭 {mdd:.2%} | 종목별 모든 신호 {len(T)}회 {sum(r['R'] for r in T):+.1f}R (1회 평균 {sum(r['R'] for r in T)/max(1,len(T)):+.2f}R) | 보유 봉 수 중간값 {hold[len(hold)//2] if hold else 0}")
if __name__ == "__main__":
    tf, label = sys.argv[1], sys.argv[2]; since = int(sys.argv[3]) if len(sys.argv) > 3 else None
    report(tf, label, since)
