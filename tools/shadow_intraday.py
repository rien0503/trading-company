#!/usr/bin/env python3
"""그림자 기록(분봉): 허리 재돌파 AF ⓐ, 5분봉 미장 12종목, 2R · 기본 손절 · 뉴욕 15:00 정리 (2026-12-23 대표 결정, 관찰).
사용: python3 tools/shadow_intraday.py update   (지난 거래일까지 새 신호만 덧붙임, 두 번 실행해도 중복 없음)
      python3 tools/shadow_intraday.py report   (누적 결과와 같은 기간 "아무 봉 사기" 대조)
맥 전용. 토스 시세를 쓰므로 캐시와 기록은 모두 저장소 밖(SHADOW5_DIR, 기본 ~/Documents/trading-company-모의투자/그림자-5분봉)에 둔다.
토스 키는 키체인에서만 읽고(tools/live.py) 출력하지 않는다. 주문 기능은 없다.
계산은 트레이딩 스킬팀 시험 코드(km.py·cp.py·ex.py, 저장소 밖)와 똑같이 옮겼다. 옛 줄은 고치지 않는다."""
import collections, datetime as dt, json, math, os, pathlib, random, statistics as st, sys, time
from zoneinfo import ZoneInfo

US = ["AAPL", "NVDA", "TSLA", "RGTI", "IREN", "RKLB", "PLTR", "SPCX", "SOXL", "SOXS", "IONQ", "DXYZ"]
NY = ZoneInfo("America/New_York")
DIR = pathlib.Path(os.environ.get("SHADOW5_DIR", pathlib.Path.home() / "Documents/trading-company-모의투자/그림자-5분봉"))
SEED = pathlib.Path.home() / "Documents/trading-company-모의투자/프로그램매매-P1-P4/data/m5"   # 시험에 쓴 5분봉(토스)
START = "2026-12-22"       # 시험 자료가 끝난 다음 거래일부터 기록
C, TICK, CUT = 0.002, 0.01, "15:00"
TEST = "시험(2026-08~12): 2R·기본·15:00 정리 +0.16R ±0.45, 24회, 이긴 46%, 아무 봉 −0.22R"


# ---------- 자료 ----------
def day_of(t): return dt.datetime.fromtimestamp(t, dt.UTC).strftime("%Y-%m-%d")
def hm(t): return dt.datetime.fromtimestamp(t, dt.UTC).strftime("%H:%M")
def regular(t): m = dt.datetime.fromtimestamp(t, dt.UTC); m = m.hour*60 + m.minute; return 570 <= m <= 955


def load_cache(sym):
    f = DIR / "cache" / f"{sym}.json"
    if f.exists(): return {b[0]: b for b in json.loads(f.read_text())}
    got = {}
    if (SEED / f"{sym}.json").exists():          # 처음엔 시험 자료(정규장, 기록 시작 전 날)로 채움
        for b in json.loads((SEED / f"{sym}.json").read_text()):
            if regular(b[0]) and day_of(b[0]) < START: got[b[0]] = b
    return got


def save_cache(sym, got):
    (DIR / "cache").mkdir(parents=True, exist_ok=True)
    (DIR / "cache" / f"{sym}.json").write_text(json.dumps([got[t] for t in sorted(got)]))


def fetch(T, sym, since):
    """토스 1분봉(봉 끝 시각) → 뉴욕 벽시계 시작 시각 → 5분 묶음(정규장만). since(뉴욕 날짜 문자열) 04:00 전까지 거슬러 받음"""
    stop_at = dt.datetime.fromisoformat(since + "T04:00").replace(tzinfo=NY); got, before = {}, None
    for _ in range(80):
        r = T.get("/api/v1/candles", symbol=sym, interval="1m", count=200, **({"before": before} if before else {}))
        c = r.get("candles") or []
        for x in c: got[x["timestamp"]] = x
        before = r.get("nextBefore") or (c[-1]["timestamp"] if c else None)
        if not c or not before or dt.datetime.fromisoformat(c[-1]["timestamp"]) < stop_at: break
        time.sleep(0.1)
    m5 = collections.defaultdict(dict)
    for ts, x in got.items():
        t = dt.datetime.fromisoformat(ts).astimezone(NY) - dt.timedelta(minutes=1)
        w = int(t.replace(tzinfo=dt.UTC).timestamp()); b = w - w % 300
        if regular(b): m5[b][w] = [float(x[f]) for f in ("openPrice", "highPrice", "lowPrice", "closePrice", "volume")]
    return {k: [k, (m := [g[w] for w in sorted(g)])[0][0], max(z[1] for z in m), min(z[2] for z in m), m[-1][3], sum(z[4] for z in m)] for k, g in m5.items()}


def days_ok(got):
    """시험과 같은 날 거르기: 정규장 봉 60개 이상, 거래량 있음"""
    D = collections.OrderedDict()
    for t in sorted(got): D.setdefault(day_of(t), []).append(got[t])
    return collections.OrderedDict((d, b) for d, b in D.items() if len(b) >= 60 and sum(x[5] for x in b) > 0)


# ---------- 시험 코드 그대로 (km.mk · kb_ok · leg · sim · can_enter, cp.run의 AF ⓐ, ex.run_exit) ----------
def rmax(a, n):
    out = [None]*len(a); dq = collections.deque()
    for k in range(len(a)):
        if k >= n: out[k] = a[dq[0]]
        while dq and a[dq[-1]] <= a[k]: dq.pop()
        dq.append(k)
        while dq[0] <= k - n: dq.popleft()
    return out


class Z: pass


def mk(sym, B):
    z = Z(); z.sym = sym; n = z.n = len(B)
    z.o = [x[1] for x in B]; z.h = [x[2] for x in B]; z.l = [x[3] for x in B]; z.c = [x[4] for x in B]; z.v = [x[5] or 0 for x in B]; z.t = [x[0] for x in B]
    tr = [z.h[0] - z.l[0]] + [max(z.h[k], z.c[k-1]) - min(z.l[k], z.c[k-1]) for k in range(1, n)]
    ts = [0]
    for x in tr: ts.append(ts[-1] + x)
    z.atr = [(ts[k+1] - ts[max(0, k-19)])/min(20, k+1) for k in range(n)]
    cs = [0]
    for x in z.c: cs.append(cs[-1] + x)
    vs = [0]
    for x in z.v: vs.append(vs[-1] + x)
    z.cs, z.vs = cs, vs
    z.sma = {m: [(cs[k+1] - cs[k+1-m])/m if k+1 >= m else None for k in range(n)] for m in (5, 10, 20, 60)}
    z.va = [(vs[k] - vs[k-20])/20 if k >= 20 else None for k in range(n)]
    z.hh = {m: rmax(z.h, m) for m in (5, 6, 30, 120)}
    z.dend = [0]*n; z.canf = [True]*n; i = 0
    while i < n:
        j = i
        while j + 1 < n and day_of(z.t[j+1]) == day_of(z.t[i]): j += 1
        for k in range(i, j + 1): z.dend[k] = j
        z.canf[j] = False; i = j + 1
    return z


def vmean(z, a, b): return (z.vs[b+1] - z.vs[a])/(b - a + 1) if b >= a else None
def can_enter(z, k): return k + 1 < z.n and z.dend[k+1] == z.dend[k] and z.canf[k+1]


def kb_ok(z, i):
    if i < 241 or z.va[i] is None or z.va[i] <= 0: return False
    a = z.atr[i-1]; body = (z.c[i] - z.c[i-1]) if z.o[i] > z.c[i-1] else (z.c[i] - z.o[i])
    if body < 2*a or z.v[i] < 2*z.va[i] or z.c[i] <= z.hh[30][i]: return False
    for m in (5, 10, 20, 60):
        if not (z.sma[m][i] > z.sma[m][i-1]): return False
    if z.sma[5][i] - z.sma[60][i] > 4*a: return False
    h120 = z.hh[120][i]
    if z.c[i] < h120 <= z.c[i] + a: return False
    return True


def leg(z, i):
    start = min(z.l[i-30:i]); H, p = z.h[i], i
    for j in range(i + 1, min(i + 61, z.n)):
        if z.h[j] > H: H, p = z.h[j], j
        elif j - p >= 3: return dict(i=i, start=start, H=H, p=p, waist=start + 0.5*(H - start), lv=vmean(z, i, p))
    return None


def sim_2r(z, k, e, stop, target):
    """겹침 막기용 시험 기본 청산(2R, 장 마감). 돌려줌 청산 봉"""
    last = z.dend[k]
    for j in range(k, last + 1):
        if z.l[j] <= stop or z.h[j] >= target: return j
    return last


def exit_rule(z, k, e, stop):
    """관찰 규칙: 2R · 기본 손절 · 뉴욕 15:00 이후 첫 봉 시가 정리, 그 전에 장 마감이면 마감 종가"""
    w = e - stop; tgt = e + 2*w; last = z.dend[k]
    for j in range(k, last + 1):
        if j > k and hm(z.t[j]) >= CUT: px, why = z.o[j] - TICK, "15:00 정리"; break
        if z.l[j] <= stop: px, why = min(stop, z.o[j]) - TICK, "손절"; break
        if z.h[j] >= tgt: px, why = (max(tgt, z.o[j]) if j > k else tgt), "목표 2R"; break
    else: j = last; px, why = z.c[last] - TICK, "장 마감"
    per = w + TICK + e*C
    return dict(j=j, px=px, why=why, R=((px - e) - (e + px)/2*C)/per, ret=(px - e)/e - C, tgt=tgt)


def signals(z):
    """cp.run의 KM 마디 루프에서 AF ⓐ만. 겹침 막기(busy)도 시험과 같음"""
    out = []; busy = -1
    for i in range(241, z.n - 5):
        if not kb_ok(z, i): continue
        L = leg(z, i)
        if not L or L["lv"] < z.va[i]: continue
        p, W = L["p"], L["waist"]; u = None; r_ = None
        for k in range(p + 1, min(p + 91, z.n - 1)):
            a = z.atr[k]
            if u is None and k <= p + 30:
                if z.c[k] < W: u = k
                continue
            if u is None: break
            if r_ is None:
                if k - u > 15: break
                if z.c[k] > W and z.sma[60][k] > z.sma[60][k-1]:
                    r_ = k; stop = min(z.l[u:k+1]) - 0.1*a
                    if z.v[k] >= 1.5*z.va[k] and can_enter(z, k):
                        e = z.o[k+1] + TICK
                        if k + 1 > busy and e > stop:
                            busy = sim_2r(z, k + 1, e, stop, e + 2*(e - stop))
                            out.append(dict(i=i, p=p, W=W, u=u, r=k, k=k + 1, e=e, stop=stop, a=z.atr[k]))
                    break
                continue
            break
    return out


# ---------- 명령 ----------
def read_jsonl(f): return [json.loads(x) for x in f.read_text().splitlines() if x.strip()] if f.exists() else []


def build_all(fetch_new):
    Zs, complete = {}, None
    now = dt.datetime.now(NY); last_done = now.date() if now.hour*60 + now.minute >= 16*60 + 10 else now.date() - dt.timedelta(days=1)
    T = None
    if fetch_new:
        sys.path.insert(0, str(pathlib.Path(__file__).parent)); import live
        T = live.Toss()
    for sym in US:
        got = load_cache(sym)
        if T:
            ok = [d for d in days_ok(got) if d >= START]
            since = max([START] + [(dt.date.fromisoformat(d) + dt.timedelta(days=1)).isoformat() for d in ok[-1:]])
            since = min(since, (now.date() - dt.timedelta(days=1)).isoformat())
            try: got.update(fetch(T, sym, since)); save_cache(sym, got)
            except Exception as ex: print(f"{sym}: 시세를 받지 못함({type(ex).__name__}: {ex}) — 이 종목은 이번에 건너뜀")
        D = days_ok(got); D = collections.OrderedDict((d, b) for d, b in D.items() if d <= last_done.isoformat())
        Zs[sym] = (mk(sym, [x for b in D.values() for x in b]), set(D))
    return Zs, last_done


def update():
    DIR.mkdir(parents=True, exist_ok=True); fs, fd = DIR / "signals.jsonl", DIR / "days.jsonl"
    t0 = time.time(); Zs, last_done = build_all(True)
    have = {(r["종목"], r["진입 시각"]) for r in read_jsonl(fs)}; new = []
    for sym, (z, _) in Zs.items():
        for s in signals(z):
            if day_of(z.t[s["k"]]) < START: continue
            k = s["k"]; x = exit_rule(z, k, s["e"], s["stop"]); key = (sym, dt.datetime.fromtimestamp(z.t[k], dt.UTC).strftime("%Y-%m-%d %H:%M"))
            if key in have: continue
            new.append({"날짜": day_of(z.t[k]), "종목": sym, "진입 시각": key[1], "신호 봉": hm(z.t[s["r"]]), "기준봉": dt.datetime.fromtimestamp(z.t[s["i"]], dt.UTC).strftime("%m-%d %H:%M"),
                        "허리": round(s["W"], 4), "진입가": round(s["e"], 4), "손절": round(s["stop"], 4), "목표": round(x["tgt"], 4), "ATR": round(s["a"], 4),
                        "청산 시각": hm(z.t[x["j"]]), "청산가": round(x["px"], 4), "청산 이유": x["why"], "R": round(x["R"], 4), "비용 뺀 %": round(100*x["ret"], 3),
                        "규칙": "AF ⓐ 5분 미장, 2R·기본 손절·뉴욕 15:00 정리", "기록일": dt.date.today().isoformat()})
    with fs.open("a") as f:
        for r in sorted(new, key=lambda r: (r["진입 시각"], r["종목"])): f.write(json.dumps(r, ensure_ascii=False) + "\n")
    # 날짜별 상태: '기록'·'휴장 또는 자료 없음'은 확정, '자료 부족'은 남기되 다음 실행에서 다시 봄
    seen = {r["날짜"] for r in read_jsonl(fd) if not r["상태"].startswith("자료 부족")}; d = dt.date.fromisoformat(START); add = []
    while d <= last_done:
        ds = d.isoformat()
        if d.weekday() < 5 and ds not in seen:
            n_ok = sum(ds in days for _, days in Zs.values())
            st_ = "기록" if n_ok == len(US) else ("휴장 또는 자료 없음" if n_ok == 0 else f"자료 부족({len(US) - n_ok}종목 빠짐)")
            add.append({"날짜": ds, "상태": st_, "자료 있는 종목": n_ok, "새 신호": sum(r["날짜"] == ds for r in new), "확인일": dt.date.today().isoformat()})
        d += dt.timedelta(days=1)
    with fd.open("a") as f:
        for r in add: f.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(f"그림자 기록(분봉 AF ⓐ): 새 신호 {len(new)}건, 확인한 날 {', '.join(f'{r['날짜']} {r['상태']}' for r in add) or '없음(이미 기록됨)'}, {time.time() - t0:.0f}초")
    print(f"저장: {fs}")


def report():
    rows = read_jsonl(DIR / "signals.jsonl"); days = read_jsonl(DIR / "days.jsonl")
    print(f"그림자 기록(분봉): 허리 재돌파 AF ⓐ, 5분봉 미장 12종목, 2R · 기본 손절 · 뉴욕 15:00 정리 ({START}부터)")
    print(f"확인한 거래일 {sum(d['상태'] == '기록' for d in days)}일, 휴장·자료 없음 {sum(d['상태'] != '기록' for d in days)}일")
    if not rows: print("아직 신호가 없어요(관찰 중)."); print(TEST); return
    R = [r["R"] for r in rows]; n = len(R); m = sum(R)/n; e = 2*st.pstdev(R)/math.sqrt(n) if n > 1 else 0
    print(f"누적 {n}건: 평균 {m:+.2f}R ±{e:.2f}, 이긴 비율 {sum(x > 0 for x in R)/n:.0%}, 합계 {sum(R):+.2f}R, 비용 뺀 평균 {sum(r['비용 뺀 %'] for r in rows)/n:+.2f}%{' — 관찰 중(20건 미만)' if n < 20 else ''}")
    # 같은 기간 아무 봉 사기 + 같은 매도
    Zs, _ = build_all(False); RR = []
    for r in rows:
        z, _d = Zs[r["종목"]]; pool = [k for k in range(241, z.n - 1) if can_enter(z, k) and day_of(z.t[k+1]) >= START]
        if not pool: continue
        rng = random.Random(f"{r['종목']}{r['진입 시각']}"); mult = (r["진입가"] - r["손절"])/r["ATR"]
        for _ in range(3):
            m_ = rng.choice(pool); k = m_ + 1; e2 = z.o[k] + TICK; RR.append(exit_rule(z, k, e2, e2 - mult*z.atr[m_])["R"])
    if RR: print(f"같은 기간 아무 봉 사기 + 같은 매도: {sum(RR)/len(RR):+.2f}R ({len(RR)}건)")
    print(TEST)
    print("최근 신호:")
    for r in rows[-5:]: print(f"  {r['진입 시각']} {r['종목']} 매수 {r['진입가']} 손절 {r['손절']} 목표 {r['목표']} → {r['청산 시각']} {r['청산 이유']} {r['R']:+.2f}R ({r['비용 뺀 %']:+.2f}%)")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "update": update()
    elif cmd == "report": report()
    else: print(__doc__)
