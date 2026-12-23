#!/usr/bin/env python3
"""그림자 기록(매수 타이밍): F1 첫 5분봉 거래량 3배 양봉, PR1 거래량 마름+좁은 폭 뒤 돌파. 5분봉 미장 상위 40, 손절 없이 매수 자리 질만 봄
(2026-12-23 대표 결정, 관찰. 돈은 쓰지 않음).
DT-A(2026-12-23 대표 결정): 대표방식 DT 진입 A 눌림목(거래량 조건 없음), SOXL만. 하락선 돌파 → 선까지 되돌림 → 선 위 양봉 → 다음 봉 시가.
  손절 = 돌파 뒤 가장 낮은 저가 아래, 절반 = 거래량 2배 양봉 뒤 첫 음봉, 전량 = 상승선 아래 종가, 아니면 장 마감. 비교군 = 아무 날 아무 봉 + 같은 청산.
  계산은 스킬팀 시험 코드(대표방식-DT/dt_rule.py·dt2.py, 저장소 밖)와 같음.
사용: python3 tools/shadow_timing.py update   (지난 거래일까지 새 신호만 덧붙임, 두 번 실행해도 중복 없음)
      python3 tools/shadow_timing.py report   (누적 결과와 대조 "같은 종목 다른 날 같은 시각에 사기")
맥 전용. 토스 시세를 쓰므로 캐시와 기록은 모두 저장소 밖(SHADOWT_DIR, 기본 ~/Documents/trading-company-모의투자/그림자-5분봉-타이밍)에 둔다.
토스 키는 키체인에서만 읽고(tools/live.py) 출력하지 않는다. 주문 기능은 없다.
계산은 트레이딩 스킬팀 시험 코드(상위40-미장/ft.py, 저장소 밖)와 똑같이 옮겼다. 옛 줄은 고치지 않는다."""
import collections, datetime as dt, json, math, os, pathlib, random, statistics as st, sys, time

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import shadow_intraday as SI   # 토스 1분봉 → 5분봉 받기, 날 거르기를 그대로 씀

U = ["MU", "SPY", "QQQ", "NVDA", "AAPL", "MSFT", "TSLA", "AMD", "META", "INTC", "AMZN", "SOXL", "GOOGL", "SPCX", "AVGO", "GOOG", "IWM", "TSM", "MRVL", "ORCL",
     "AMAT", "TQQQ", "PLTR", "NBIS", "LRCX", "NFLX", "SOXS", "IBM", "JPM", "GEV", "LLY", "V", "APP", "CAT", "NOW", "UNH", "CSCO", "WMT", "TXN", "QCOM"]
DIR = pathlib.Path(os.environ.get("SHADOWT_DIR", pathlib.Path.home() / "Documents/trading-company-모의투자/그림자-5분봉-타이밍"))
SEED = pathlib.Path.home() / "Documents/trading-company-모의투자/상위40-미장/data/m5"   # 시험에 쓴 5분봉(토스)
START = "2026-12-22"
C, TK = 0.002, 0.01
TEST = {"F1": "시험(2026-08~12): 94회, 마감 +0.32% ±0.54 vs 대조 −0.47%, 앞 +0.99% · 뒤 −0.09%",
        "PR1": "시험(2026-08~12): 53회, 마감 +0.04% ±0.35 vs 대조 −0.24%, +1ATR 먼저 40% vs 32%, 앞 −0.11% · 뒤 +0.14%"}


def hm(t): w = dt.datetime.fromtimestamp(t, dt.UTC); return w.hour*60 + w.minute


class Day: pass


def to_days(got):
    out = []
    for d, b in SI.days_ok(got).items(): x = Day(); x.d = d; x.b = b; out.append(x)
    return out


def atr_series(days):
    allb = [x for dd in days for x in dd.b]
    if not allb: return
    tr = [allb[0][2] - allb[0][3]] + [max(allb[k][2], allb[k-1][4]) - min(allb[k][3], allb[k-1][4]) for k in range(1, len(allb))]
    cs = [0]
    for v in tr: cs.append(cs[-1] + v)
    out = [(cs[k+1] - cs[max(0, k-19)])/min(20, k+1) for k in range(len(allb))]; i = 0
    for dd in days: dd.atr = out[i:i+len(dd.b)]; i += len(dd.b)


def evaluate(dd, k, e):
    b = dd.b; t0 = hm(b[k][0]); r = {}
    for N in (15, 30, 60):
        q = None
        for j in range(k, len(b)):
            if hm(b[j][0]) + 5 <= t0 + N: q = j
            else: break
        if q is not None and hm(b[q][0]) + 5 == t0 + N: r[str(N)] = 100*((b[q][4] - TK - e)/e - C)
    r["마감"] = 100*((b[-1][4] - TK - e)/e - C)
    a = dd.atr[k-1] if k > 0 else dd.atr[k]; sp = None
    for j in range(k, len(b)):
        if b[j][3] <= e - 0.5*a: sp = "아래"; break
        if b[j][2] >= e + a: sp = "위"; break
    r["빠르기"] = sp; r["min"] = t0
    return r


def f1(days):
    out = []; hist = []
    for dd in days:
        x = dd.b[0]
        if len(hist) >= 20 and x[5] >= 3*sum(hist[-20:])/20 and x[4] > x[1]: out.append((dd, 1, dd.b[1][1] + TK))
        hist.append(x[5])
    return out


def pr1(days):
    out = []
    for dd in days:
        b = dd.b; nxt = 0
        for k in range(15, len(b) - 1):
            if k < nxt: continue
            h5 = max(x[2] for x in b[k-4:k+1])
            up = b[k-14][4] < b[k-5][4]; v5 = sum(x[5] for x in b[k-4:k+1])/5; v10 = sum(x[5] for x in b[k-14:k-4])/10
            if up and v10 > 0 and v5 <= 0.5*v10 and h5 - min(x[3] for x in b[k-4:k+1]) <= 0.7*dd.atr[k]:
                for j in range(k + 1, min(k + 7, len(b))):
                    if b[j][2] >= h5 + TK: out.append((dd, j, max(h5 + TK, b[j][1]) + TK)); nxt = j + 6; break
    return out


RULES = {"F1": f1, "PR1": pr1}


# ---------- DT-A (대표방식 DT 진입 A 눌림목) ----------
DT_SYM, DT_H = "SOXL", 2.0
TEST["DT-A"] = "시험(2026-08~12, SOXL): 75회, 비용 뺀 +0.18% ±0.43 vs 비교군 −0.28%, 앞 +0.04% · 뒤 +0.35%, 큰 3번 빼면 −0.02%"


def pivH(b, j): return all(b[j][2] >= b[i][2] for i in range(max(0, j-2), j)) and all(b[j][2] >= b[i][2] for i in (j+1, j+2))
def pivL(b, j): return j >= 2 and all(b[j][3] <= b[i][3] for i in (j-2, j-1, j+1, j+2))


def dt_trade(dd, k, e, stop, H=DT_H):
    """k = 신호 봉, 진입은 k+1 시가"""
    b = dd.b; n = len(b); base = sum(x[5] for x in b[max(0, k-5):k])/max(1, min(5, k))
    surged = False; pend_h = pend_f = False; legs = []; ev = []; rem = 1.0
    for j in range(k+1, n):
        o, h, l, c, v = b[j][1:6]
        if pend_h and rem == 1.0: legs.append((0.5, o - TK)); rem = 0.5; ev.append(("절반", j, o - TK)); pend_h = False
        if pend_f: legs.append((rem, o - TK)); ev.append(("전량", j, o - TK)); rem = 0; break
        if l <= stop: px = min(stop, o) - TK; legs.append((rem, px)); ev.append(("손절", j, px)); rem = 0; break
        if j == n - 1: legs.append((rem, c - TK)); ev.append(("장 마감", j, c - TK)); rem = 0; break
        if rem == 1.0 and not pend_h:
            if surged and c < o: pend_h = True
            elif c > o and v >= H*base: surged = True
        a = min(range(k+1, j+1), key=lambda q: b[q][3]); best = None
        for p in range(a+1, j-1):
            if pivL(b, p) and b[p][3] > b[a][3]:
                sl = (b[p][3] - b[a][3])/(p - a)
                if best is None or sl < best[0]: best = (sl, p)
        if best and c < b[a][3] + best[0]*(j - a): pend_f = True
    ret = sum(w*((px - e)/e - C) for w, px in legs)
    R = sum(w*((px - e) - (e + px)/2*C) for w, px in legs)/(e - stop + TK + e*C)
    return dict(ret=100*ret, R=R, ev=ev, k=k, e=e, stop=stop)


def dt_entry_a(dd):
    b = dd.b; n = len(b); at = dd.atr; out = []; s0 = 0; k = 0; st_ = None
    while k < n - 1:
        if st_ is None:
            P = [j for j in range(s0, k-1) if pivH(b, j)]; best = None
            if P:
                A = max(P, key=lambda j: (b[j][2], -j))
                for j in P:
                    if j > A and b[j][2] < b[A][2]:
                        sl = (b[j][2] - b[A][2])/(j - A)
                        if best is None or sl > best[0]: best = (sl, j)
            if best and k >= best[1] + 2 and b[k][4] > b[A][2] + best[0]*(k - A):
                st_ = dict(kb=k, A=A, B=best[1], s=best[0], re=False)
            k += 1; continue
        L = lambda q: b[st_["A"]][2] + st_["s"]*(q - st_["A"])
        if b[k][4] < L(k) - 0.5*at[k] or k - st_["kb"] > 24: st_ = None; s0 = k + 1; k += 1; continue
        if b[k][3] <= L(k) + 0.25*at[k]: st_["re"] = True
        if st_["re"] and b[k][4] > b[k][1] and b[k][4] > L(k) and hm(b[k+1][0]) <= 930:
            e = b[k+1][1] + TK; stop = min(x[3] for x in b[st_["kb"]:k+1]) - TK
            if e > stop:
                t = dt_trade(dd, k, e, stop); t.update(A=st_["A"], B=st_["B"], kb=st_["kb"], atr=at[k])
                out.append(t); x = t["ev"][-1][1]; st_ = None; s0 = x + 1; k = x + 1; continue
        k += 1
    return out


def dt_control(days, t, key):
    """아무 날 아무 봉(09:35~15:30) 3개, 같은 ATR 배수 손절, 같은 청산. 기록 시점까지 있는 날에서만"""
    rng = random.Random(key); out = []; mult = (t["e"] - t["stop"])/t["atr"] if t["atr"] > 0 else 1
    for _ in range(3):
        for _ in range(20):
            dd = rng.choice(days); ks = [q for q in range(5, len(dd.b) - 1) if hm(dd.b[q+1][0]) <= 930]
            if not ks: continue
            q = rng.choice(ks); e = dd.b[q+1][1] + TK; out.append(dt_trade(dd, q, e, e - mult*dd.atr[q])); break
    return out


def control(days, d, t0, key):
    """같은 종목 다른 날 3개, 같은 시각 봉 시가 + 1센트에 산 것(같은 잣대). 기록 시점까지 있는 날에서만 고름"""
    rng = random.Random(key); out = []
    pool = [dd for dd in days if dd.d != d]
    for _ in range(3):
        for _ in range(10):
            if not pool: break
            dd = rng.choice(pool); ks = [k for k, x in enumerate(dd.b) if hm(x[0]) == t0]
            if not ks or ks[0] == 0: continue
            out.append(evaluate(dd, ks[0], dd.b[ks[0]][1] + TK)); break
    return out


def read_jsonl(f): return [json.loads(x) for x in f.read_text().splitlines() if x.strip()] if f.exists() else []


def load_cache(sym):
    f = DIR / "cache" / f"{sym}.json"
    if f.exists(): return {b[0]: b for b in json.loads(f.read_text())}
    got = {}
    if (SEED / f"{sym}.json").exists():
        for b in json.loads((SEED / f"{sym}.json").read_text()):
            if SI.regular(b[0]) and SI.day_of(b[0]) < START: got[b[0]] = b
    return got


def save_cache(sym, got):
    (DIR / "cache").mkdir(parents=True, exist_ok=True)
    (DIR / "cache" / f"{sym}.json").write_text(json.dumps([got[t] for t in sorted(got)]))


def build_all(fetch_new):
    now = dt.datetime.now(SI.NY); last_done = now.date() if now.hour*60 + now.minute >= 16*60 + 10 else now.date() - dt.timedelta(days=1)
    T = None; Ds = {}
    if fetch_new:
        import live
        T = live.Toss()
    for sym in U:
        got = load_cache(sym)
        if T:
            ok = [d for d in SI.days_ok(got) if d >= START]
            since = max([START] + [(dt.date.fromisoformat(d) + dt.timedelta(days=1)).isoformat() for d in ok[-1:]])
            since = min(since, (now.date() - dt.timedelta(days=1)).isoformat())
            try: got.update(SI.fetch(T, sym, since)); save_cache(sym, got)
            except Exception as ex: print(f"{sym}: 시세를 받지 못함({type(ex).__name__}: {ex}) — 이 종목은 이번에 건너뜀")
        days = [dd for dd in to_days(got) if dd.d <= last_done.isoformat()]
        atr_series(days); Ds[sym] = days
    return Ds, last_done


def update():
    DIR.mkdir(parents=True, exist_ok=True); fs, fd = DIR / "signals.jsonl", DIR / "days.jsonl"
    t0 = time.time(); Ds, last_done = build_all(True)
    have = {(r["규칙"], r["종목"], r["진입 시각"]) for r in read_jsonl(fs)}; new = []
    for sym, days in Ds.items():
        for name, fn in RULES.items():
            for dd, k, e in fn(days):
                if dd.d < START or k >= len(dd.b): continue
                key = (name, sym, dt.datetime.fromtimestamp(dd.b[k][0], dt.UTC).strftime("%Y-%m-%d %H:%M"))
                if key in have: continue
                r = evaluate(dd, k, e); ct = control([x for x in days if x.d <= dd.d], dd.d, r["min"], "|".join(key))
                cm = lambda h: round(sum(c[h] for c in ct if h in c)/sum(h in c for c in ct), 3) if any(h in c for c in ct) else None
                new.append({"날짜": dd.d, "규칙": name, "종목": sym, "진입 시각": key[2], "진입가": round(e, 4),
                            **{f"{h}분 %": (round(r[h], 3) if h in r else None) for h in ("15", "30", "60")}, "마감 %": round(r["마감"], 3), "빠르기": r["빠르기"],
                            "대조 15분 %": cm("15"), "대조 30분 %": cm("30"), "대조 60분 %": cm("60"), "대조 마감 %": cm("마감"),
                            "대조 +1ATR 먼저": sum(c["빠르기"] == "위" for c in ct), "대조 수": len(ct), "기록일": dt.date.today().isoformat()})
    days = Ds.get(DT_SYM, [])
    for dd in days:
        if dd.d < START: continue
        T_ = dt_entry_a(dd)
        for no, t in enumerate(T_, 1):
            b = dd.b; lab = lambda q: dt.datetime.fromtimestamp(b[q][0], dt.UTC).strftime("%H:%M")
            key = ("DT-A", DT_SYM, dt.datetime.fromtimestamp(b[t["k"]+1][0], dt.UTC).strftime("%Y-%m-%d %H:%M"))
            if key in have: continue
            ct = dt_control([x for x in days if x.d <= dd.d], t, "|".join(key))
            half = [e for e in t["ev"] if e[0] == "절반"]; last = t["ev"][-1]
            new.append({"날짜": dd.d, "규칙": "DT-A", "종목": DT_SYM, "진입 시각": key[2], "진입가": round(t["e"], 4), "손절": round(t["stop"], 4),
                        "하락선 고점": f"{lab(t['A'])} {b[t['A']][2]} → {lab(t['B'])} {b[t['B']][2]}", "돌파 봉": lab(t["kb"]), "신호 봉": lab(t["k"]),
                        "절반 익절": ({"시각": lab(half[0][1]), "가격": round(half[0][2], 4), "비용 뺀 %": round(100*((half[0][2] - t["e"])/t["e"] - C), 3)} if half else None),
                        "마지막 청산": {"이유": last[0], "시각": lab(last[1]), "가격": round(last[2], 4), "비용 뺀 %": round(100*((last[2] - t["e"])/t["e"] - C), 3)},
                        "비용 뺀 %": round(t["ret"], 3), "R": round(t["R"], 4), "그날 몇 번째": no, "그날 매매 수": len(T_),
                        "대조 비용 뺀 %": round(sum(c["ret"] for c in ct)/len(ct), 3) if ct else None, "대조 R": round(sum(c["R"] for c in ct)/len(ct), 4) if ct else None,
                        "대조 수": len(ct), "기록일": dt.date.today().isoformat()})
    with fs.open("a") as f:
        for r in sorted(new, key=lambda r: (r["진입 시각"], r["규칙"], r["종목"])): f.write(json.dumps(r, ensure_ascii=False) + "\n")
    seen = {r["날짜"] for r in read_jsonl(fd) if not r["상태"].startswith("자료 부족")}; d = dt.date.fromisoformat(START); add = []
    while d <= last_done:
        ds = d.isoformat()
        if d.weekday() < 5 and ds not in seen:
            n_ok = sum(any(x.d == ds for x in days) for days in Ds.values())
            st_ = "기록" if n_ok == len(U) else ("휴장 또는 자료 없음" if n_ok == 0 else f"자료 부족({len(U) - n_ok}종목 빠짐)")
            add.append({"날짜": ds, "상태": st_, "자료 있는 종목": n_ok, **{f"새 신호 {nm}": sum(r["날짜"] == ds and r["규칙"] == nm for r in new) for nm in ("F1", "PR1", "DT-A")},
                        "확인일": dt.date.today().isoformat()})
        d += dt.timedelta(days=1)
    with fd.open("a") as f:
        for r in add: f.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(f"그림자 기록(매수 타이밍 F1·PR1·DT-A): 새 신호 {len(new)}건, 확인한 날 {', '.join(f'{r['날짜']} {r['상태']}' for r in add) or '없음(이미 기록됨)'}, {time.time() - t0:.0f}초")
    print(f"저장: {fs}")


def report():
    rows = read_jsonl(DIR / "signals.jsonl"); days = read_jsonl(DIR / "days.jsonl")
    print(f"그림자 기록(매수 타이밍): F1·PR1(5분봉 미장 상위 40, 손절 없음)과 DT-A(SOXL 눌림목, 손절·절반·전량), 비용 0.2% 뺌 ({START}부터)")
    print(f"확인한 거래일 {sum(d['상태'] == '기록' for d in days)}일, 휴장·자료 없음·부족 {sum(d['상태'] != '기록' for d in days)}일")
    for name in RULES:
        R = [r for r in rows if r["규칙"] == name]
        print(f"\n[{name}] {TEST[name]}")
        if not R: print("  아직 신호가 없어요(관찰 중)."); continue
        for h in ("15분 %", "30분 %", "60분 %", "마감 %"):
            x = [r[h] for r in R if r[h] is not None]; c = [r["대조 " + h] for r in R if r["대조 " + h] is not None]
            if not x: continue
            m = sum(x)/len(x); e = 2*st.pstdev(x)/math.sqrt(len(x)) if len(x) > 1 else 0
            print(f"  {h[:-2]:>4}: {m:+.2f}% ±{e:.2f} ({len(x)}건) vs 대조 {sum(c)/len(c):+.2f}%" if c else f"  {h[:-2]:>4}: {m:+.2f}% ({len(x)}건)")
        up = sum(r["빠르기"] == "위" for r in R)/len(R); cup = sum(r["대조 +1ATR 먼저"] for r in R)/max(1, sum(r["대조 수"] for r in R))
        print(f"  +1ATR 먼저 닿음 {up:.0%} vs 대조 {cup:.0%}{' — 관찰 중(30건 미만)' if len(R) < 30 else ''}")
        for r in R[-3:]: print(f"  최근: {r['진입 시각']} {r['종목']} {r['진입가']} → 30분 {r['30분 %']}%, 마감 {r['마감 %']}%")
    R = [r for r in rows if r["규칙"] == "DT-A"]
    print(f"\n[DT-A] {TEST['DT-A']}")
    if not R: print("  아직 매매가 없어요(관찰 중)."); return
    x = [r["비용 뺀 %"] for r in R]; c = [r["대조 비용 뺀 %"] for r in R if r["대조 비용 뺀 %"] is not None]; n = len(x)
    e = 2*st.pstdev(x)/math.sqrt(n) if n > 1 else 0
    print(f"  누적 {n}회: 비용 뺀 {sum(x)/n:+.2f}% ±{e:.2f} ({sum(r['R'] for r in R)/n:+.2f}R), 이긴 {sum(v > 0 for v in x)/n:.0%} vs 대조 {sum(c)/len(c):+.2f}%{' — 관찰 중(30회 미만)' if n < 30 else ''}" if c else f"  누적 {n}회: {sum(x)/n:+.2f}%")
    why = collections.Counter(r["마지막 청산"]["이유"] for r in R); multi = sorted({r["날짜"] for r in R if r["그날 매매 수"] > 1})
    print(f"  절반 익절 나온 매매 {sum(r['절반 익절'] is not None for r in R)}회, 마지막 청산 {dict(why)}, 하루 여러 번 산 날 {len(multi)}일{' (' + ', '.join(multi) + ')' if multi else ''}")
    for r in R[-3:]:
        h_ = r["절반 익절"]; l_ = r["마지막 청산"]
        print(f"  최근: {r['진입 시각']} {r['진입가']} 손절 {r['손절']}" + (f" → 절반 {h_['시각']} {h_['가격']}" if h_ else "") + f" → {l_['이유']} {l_['시각']} {l_['가격']} = {r['비용 뺀 %']:+.2f}% (대조 {r['대조 비용 뺀 %']}%)")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "update": update()
    elif cmd == "report": report()
    else: print(__doc__)
