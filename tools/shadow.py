"""일봉 그림자 기록 (2026-12-23 대표 결정, 맥 전용)

지수가 200일 평균 아래면 일봉 시나리오 1·2를 쉬지만, 그 조건이 정말 손실을 막는지 알려면
걸러진 신호도 실제로 어떻게 됐는지 세야 한다. 이 도구는 실제 매수가 아니라 기록만 한다.

사용: python3 tools/shadow.py update   신호를 찾아 docs/shadow/signals.jsonl에 덧붙인다(이미 있는 것은 건너뜀)
      python3 tools/shadow.py report   기록한 신호의 결과를 "200일선 통과 / 걸러짐", 미장은 "S1 몰림 / 아님"으로도 나눠 보여준다
규칙은 tools/scenario/rules.py(시나리오 문서의 '같은 관점' 시험과 같은 코드). 시세는 야후 일봉 2년치를
저장소 밖(~/Library/Caches/trading-company/shadow)에 받는다. 기록 파일의 옛 줄은 고치지 않는다.

S1(공매도 몰림, 2026-12-23 대표 결정으로 그림자 기록): 미장 신호마다 진입일 전에 공개돼 있던 FINRA 공매도 잔고로
네 기준을 함께 적는다(국장은 보류, 자료가 없으면 null). 시험(docs/scenarios.md S1)과 같은 정의다.
  DTC(청산일수) = 공매도 잔고 ÷ 평균 거래량. 공개일 = 결제일 + 8영업일, 진입일보다 앞서 공개된 마지막 값만 쓴다.
  ① DTC ≥ 5  ② 같은 결제일 미장 종목 중 DTC 상위 20%  ③ 그 종목 직전 2년 DTC 중 상위 20%  ④ 잔고가 직전 공개분보다 20% 이상 늘어남
잔고 원자료는 저장소 밖(~/Library/Caches/trading-company/short-interest/us)에 두고, 3일이 지나면 FINRA 공개 API로 새로 받는다.
"""
import json, os, sys, time, bisect, ssl, subprocess, datetime, urllib.request, urllib.parse, collections, math, statistics

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.expanduser("~/Library/Caches/trading-company/shadow")
LOG = os.path.join(ROOT, "docs/shadow/signals.jsonl")
JSC = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc"
US = ("AAPL MSFT NVDA AMZN GOOGL META TSLA AVGO AMD NFLX COST JPM V MA UNH LLY XOM WMT HD PG KO PEP ORCL CRM ADBE INTC QCOM MU TXN "
      "CSCO IBM BA CAT GE DIS NKE SBUX MCD PFE MRK ABBV GS BAC PLTR RKLB IONQ RGTI IREN SOXL SHOP UBER COIN SMCI ARM").split()
KR = ("005930.KS 000660.KS 005380.KS 373220.KS 207940.KS 005490.KS 035420.KS 035720.KS 051910.KS 006400.KS 000270.KS 068270.KS "
      "105560.KS 055550.KS 012330.KS 028260.KS 066570.KS 003550.KS 034730.KS 015760.KS 032830.KS 086790.KS 017670.KS 030200.KS "
      "096770.KS 009150.KS 010130.KS 011200.KS 003670.KS 018260.KS 033780.KS 010950.KS 012450.KS 042660.KS 329180.KS 009540.KS "
      "064350.KS 047810.KS 247540.KQ 086520.KQ 196170.KQ 028300.KQ 263750.KQ 293490.KQ 035900.KQ 058470.KQ 053800.KQ 042700.KQ "
      "145020.KQ 214150.KQ").split()
INDEX = ["^IXIC", "^KS11", "^KQ11"]
SI = os.path.expanduser("~/Library/Caches/trading-company/short-interest/us")
FINRA = "https://api.finra.org/data/group/otcMarket/name/consolidatedShortInterest"
RECENT = 10  # 진입일이 최근 10거래일 안인 신호만 새로 기록한다(빠뜨린 날을 메우되 옛 과거는 다시 쓰지 않음)


def ctx():
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context(cafile="/etc/ssl/cert.pem" if os.path.exists("/etc/ssl/cert.pem") else None)


def fetch(sym, d):
    u = f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(sym)}?range=2y&interval=1d"
    for a in range(3):
        try:
            r = json.load(urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"}), timeout=20, context=ctx()))["chart"]["result"][0]
            q = r["indicators"]["quote"][0]; B = []
            for i, t in enumerate(r["timestamp"]):
                o, h, l, c, v = (q[k][i] for k in ["open", "high", "low", "close", "volume"])
                if None in (o, h, l, c) or o <= 0: continue
                B.append([t, round(o, 4), round(h, 4), round(l, 4), round(c, 4), v or 0])
            # 정규장이 아직 끝나지 않았으면 마지막 봉은 진행 중이라 뺀다
            reg = r["meta"].get("currentTradingPeriod", {}).get("regular", {})
            if B and reg.get("start", 0) <= B[-1][0] and time.time() < reg.get("end", 0): B = B[:-1]
            json.dump(B, open(f"{d}/{sym}.json", "w")); return True
        except Exception as e:
            print("다시 시도", sym, type(e).__name__); time.sleep(2)
    return False


def prepare():
    d = os.path.join(CACHE, "uni", "d1"); os.makedirs(d, exist_ok=True)
    miss = [s for s in INDEX + US + KR if not fetch(s, d)]
    for s in US + KR:
        if s in miss: continue
        out = subprocess.run([JSC, "tools/scenario/sig.js", "--", f"{d}/{s}.json"], cwd=ROOT, capture_output=True, text=True)
        open(f"{d}/{s}.sig.json", "w").write(out.stdout.strip() or "[]")
    return miss


def si_fetch(sym):
    """FINRA 공매도 잔고를 받아 저장소 밖 캐시에 합친다. 실패하면 있던 파일을 그대로 쓴다."""
    f = os.path.join(SI, sym + ".json"); old = json.load(open(f)) if os.path.exists(f) else []
    start = (datetime.date.today() - datetime.timedelta(days=60 if old else 800)).isoformat(); rows, off = [], 0
    try:
        while True:
            body = {"limit": 1000, "offset": off, "compareFilters": [{"compareType": "equal", "fieldName": "symbolCode", "fieldValue": sym}],
                    "dateRangeFilters": [{"fieldName": "settlementDate", "startDate": start, "endDate": datetime.date.today().isoformat()}]}
            req = urllib.request.Request(FINRA, data=json.dumps(body).encode(), headers={"Content-Type": "application/json", "Accept": "application/json"})
            part = json.load(urllib.request.urlopen(req, timeout=30, context=ctx())); rows += part
            if len(part) < 1000: break
            off += 1000
    except Exception as e:
        print("공매도 잔고를 못 받음", sym, type(e).__name__); return
    keep = {x["settlementDate"]: x for x in old}
    for r in rows:
        keep[r["settlementDate"]] = {"settlementDate": r["settlementDate"], "shortInterest": r["currentShortPositionQuantity"],
                                     "avgDailyVolume": r["averageDailyVolumeQuantity"], "daysToCover": r["daysToCoverQuantity"], "issueName": r["issueName"]}
    json.dump(sorted(keep.values(), key=lambda x: x["settlementDate"]), open(f, "w"))


def si_prepare():
    os.makedirs(SI, exist_ok=True)
    for s in US:
        f = os.path.join(SI, s + ".json")
        if not os.path.exists(f) or time.time() - os.path.getmtime(f) > 3 * 86400: si_fetch(s); time.sleep(0.3)


def addbd(d, n):
    while n: d += datetime.timedelta(days=1); n -= d.weekday() < 5
    return d


def si_load():
    S, bydate = {}, collections.defaultdict(dict)
    for s in US:
        f = os.path.join(SI, s + ".json")
        if not os.path.exists(f): continue
        L = []
        for x in sorted(json.load(open(f)), key=lambda x: x["settlementDate"]):
            if not x.get("avgDailyVolume") or x.get("shortInterest") is None: continue
            sd = datetime.date.fromisoformat(x["settlementDate"]); dtc = x["shortInterest"] / x["avgDailyVolume"]
            L.append(dict(sd=sd, pub=addbd(sd, 8), si=x["shortInterest"], dtc=dtc)); bydate[sd][s] = dtc
        S[s] = L
    return S, bydate


def s1info(SIS, sym, t):
    """진입일 전에 공개된 공매도 잔고로 본 S1 네 기준. 자료가 없으면 None"""
    S, bydate = SIS; L = S.get(sym)
    if not L: return None
    entry = datetime.datetime.fromtimestamp(t, datetime.timezone.utc).date()
    k = bisect.bisect_left([x["pub"] for x in L], entry) - 1
    if k < 1: return None
    x = L[k]; cs = sorted(bydate[x["sd"]].values()); cut = cs[int(0.8 * len(cs))] if len(cs) >= 20 else None
    past = [y["dtc"] for y in L[:k] if y["sd"] >= x["sd"] - datetime.timedelta(days=730)]
    own = sorted(past)[int(0.8 * len(past))] if len(past) >= 30 else None
    return {"①": x["dtc"] >= 5, "②": cut is not None and x["dtc"] >= cut, "③": own is not None and x["dtc"] >= own,
            "④": x["si"] >= 1.2 * L[k-1]["si"], "dtc": round(x["dtc"], 2), "settlement": x["sd"].isoformat()}


def rules():
    sys.path.insert(0, os.path.join(ROOT, "tools/scenario")); import rules as U
    U.MKT["미장"]["names"] = US; U.MKT["국장"]["names"] = KR
    for s in US + KR: U.NAME.setdefault(s, s)
    U.IDX = lambda tf, mk, s: "^IXIC" if mk == "미장" else ("^KQ11" if s.endswith(".KQ") else "^KS11")
    return U


def above200(idx, t):
    """진입일 전날 종가 기준으로 지수가 200일 평균 위인가"""
    B = json.load(open(os.path.join(CACHE, "uni", "d1", f"{idx}.json"))); ts = [x[0] for x in B]
    k = bisect.bisect_left(ts, t) - 1
    if k < 199: return None
    return B[k][4] > sum(x[4] for x in B[k-199:k+1]) / 200


def all_trades(U):
    os.chdir(CACHE)  # rules.py는 uni/d1/종목.json 경로로 읽는다
    T = []
    for mk in ["미장", "국장"]:
        out, _ = U.run("d1", mk, ["1", "2", "3"])
        for k, v in out.items():
            for r in v: r["idx"] = U.IDX("d1", mk, r["s"]); T.append(r)
    os.chdir(ROOT); return T


def day(t): return datetime.datetime.fromtimestamp(t, datetime.timezone.utc).strftime("%Y-%m-%d")


def update():
    miss = prepare(); si_prepare(); SIS = si_load(); U = rules(); T = all_trades(U)
    have = set()
    if os.path.exists(LOG):
        for l in open(LOG): e = json.loads(l); have.add((e["symbol"], e["scenario"], e["entryT"]))
    lastday = max(json.load(open(os.path.join(CACHE, "uni", "d1", f"{i}.json")))[-1][0] for i in INDEX)
    cut = lastday - RECENT * 1.5 * 86400
    new = []
    for r in sorted(T, key=lambda r: r["t"]):
        if r["t"] < cut or (r["s"], r["kind"], r["t"]) in have: continue
        ok = above200(r["idx"], r["t"])
        new.append({"at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"), "symbol": r["s"], "scenario": r["kind"],
                    "entryDay": day(r["t"]), "entryT": r["t"], "entry": r["e"], "riskFrac": round(r["risk_frac"], 5),
                    "index": r["idx"], "index200": ok, "action": "기록만(매수 가능)" if ok else "기록만(200일선 아래라 쉼)",
                    "s1": s1info(SIS, r["s"], r["t"]) if r["s"] in US else None})
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    with open(LOG, "a") as f:
        for e in new: f.write(json.dumps(e, ensure_ascii=False) + "\n")
    print(f"새 그림자 신호 {len(new)}건 기록 (200일선 위 {sum(1 for e in new if e['index200'])}, 아래 {sum(1 for e in new if e['index200'] is False)}, "
          f"공매도 자료 붙은 미장 {sum(1 for e in new if e['s1'])})")
    if miss: print("시세를 못 받은 종목:", " ".join(miss))


def report():
    if not os.path.exists(LOG): print("기록이 없어요. 먼저 update를 돌리세요."); return
    U = rules(); T = {(r["s"], r["kind"], r["t"]): r for r in all_trades(U)}
    grp = collections.defaultdict(list); s1g = collections.defaultdict(list); wait = 0
    for l in open(LOG):
        e = json.loads(l); r = T.get((e["symbol"], e["scenario"], e["entryT"]))
        if r is None or r["res"] == "자료 끝": wait += 1; continue
        grp[(e["scenario"], "200일선 위" if e["index200"] else "200일선 아래(걸러짐)")].append(r["R"])
        if e.get("s1"):
            for c in "①②③④": s1g[(c, "몰림" if e["s1"][c] else "아님")].append(r["R"])
    print("일봉 그림자 기록 결과 (비용 뺀 R, 20건 미만은 관찰 중)")
    for (k, g), v in sorted(grp.items()):
        m = sum(v) / len(v); tag = " [관찰 중]" if len(v) < 20 else f" (±{2*statistics.pstdev(v)/math.sqrt(len(v)):.2f})"
        print(f"  시나리오 {k} {g}: {len(v)}건, 이김 {sum(x > 0 for x in v)}, 평균 {m:+.2f}R{tag}")
    if s1g:
        print("S1 공매도 몰림 / 아님 (미장, 공매도 자료가 붙은 새 기록만. 시나리오 1·2·3 합침)")
        nm = {"①": "DTC ≥ 5", "②": "그날 미장 종목 중 상위 20%", "③": "자기 2년 중 상위 20%", "④": "잔고 20% 이상 늘어남"}
        for c in "①②③④":
            for g in ("몰림", "아님"):
                v = s1g.get((c, g), [])
                if not v: print(f"  {c} {nm[c]} {g}: 0건"); continue
                tag = " [관찰 중]" if len(v) < 20 else f" (±{2*statistics.pstdev(v)/math.sqrt(len(v)):.2f})"
                print(f"  {c} {nm[c]} {g}: {len(v)}건, 이김 {sum(x > 0 for x in v)}, 평균 {sum(v)/len(v):+.2f}R{tag}")
    print(f"  아직 끝나지 않은 신호 {wait}건")


if __name__ == "__main__":
    {"update": update, "report": report}.get(sys.argv[1] if len(sys.argv) > 1 else "", lambda: print(__doc__))()
