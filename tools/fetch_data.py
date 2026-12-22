#!/usr/bin/env python3
"""시세 수집기. 사용: python3 tools/fetch_data.py [종목코드 ...]  (생략하면 watchlist.json 전체)"""
import datetime, json, pathlib, ssl, sys, time, urllib.parse, urllib.request, zoneinfo

ROOT = pathlib.Path(__file__).parent.parent
OUT = ROOT / "public" / "data"
URL = "https://query1.finance.yahoo.com/v8/finance/chart/{}?range={}&interval={}"
TAPE = [("^KS11", "코스피"), ("^KQ11", "코스닥"), ("^IXIC", "나스닥"), ("NQ=F", "나스닥100 선물"), ("^SOX", "필라델피아 반도체")]  # 앱 맨 위 전광판
TLS = ssl.create_default_context()
if pathlib.Path("/etc/ssl/cert.pem").exists():  # python.org판 맥 파이썬에는 인증서 목록이 없다
    TLS.load_verify_locations("/etc/ssl/cert.pem")


def get(symbol, rng, interval):
    req = urllib.request.Request(URL.format(urllib.parse.quote(symbol), rng, interval), headers={"User-Agent": "Mozilla/5.0"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=20, context=TLS) as r:
                return json.load(r)
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2 * (attempt + 1))


def rows(raw):
    r = raw["chart"]["result"][0]
    q = r["indicators"]["quote"][0]
    return r["meta"], [list(x) for x in zip(r.get("timestamp", []), q["open"], q["high"], q["low"], q["close"], q["volume"])]


def parse(raw_daily, raw_5m):
    """[현지 벽시계 시각(초), 시가, 고가, 저가, 종가, 거래량] 목록. 서머타임이 바뀌어도 9:30은 9:30이다.
    빈 값은 5분봉으로 복구하고, 안 되면 뺀다."""
    meta, daily = rows(raw_daily)
    meta5, m5 = rows(raw_5m)
    tz = zoneinfo.ZoneInfo(meta["exchangeTimezoneName"])
    local = lambda t: t + int(datetime.datetime.fromtimestamp(t, tz).utcoffset().total_seconds())
    # 300초 단위가 아닌 봉은 야후가 끝에 붙이는 실시간 체결이라 뺀다
    m5 = [[local(b[0])] + b[1:5] + [b[5] or 0] for b in m5 if None not in b[1:5] and b[0] % 300 == 0]
    by_day = {}
    for b in m5:
        by_day.setdefault(b[0] // 86400, []).append(b)
    out = []
    for b in daily:
        day = local(b[0]) // 86400
        if None in b[1:5]:
            d = by_day.get(day)
            if not d:
                continue
            o, c = b[1] or d[0][1], b[4] or d[-1][4]
            b[1:5] = [o, max([b[2] or 0, o, c] + [x[2] for x in d]), min([b[3] or o, o, c] + [x[3] for x in d]), c]
        out.append([day * 86400] + b[1:5] + [b[5] or 0])
    nd = 0 if meta["currency"] in ("KRW", "JPY") else 4
    fix = lambda bars: [[b[0]] + [round(x, nd) for x in b[1:5]] + [b[5]] for b in bars]
    return {"currency": meta["currency"], "tz": meta["exchangeTimezoneName"],
            "price": meta.get("regularMarketPrice") or out[-1][4], "priceTime": meta["regularMarketTime"],
            # 선물은 만기가 바뀌면 직전 일봉이 옛 계약 값이라, 야후가 따로 주는 전일 종가를 먼저 쓴다
            "prev": meta5.get("previousClose") or (out[-2][4] if len(out) > 1 else None),
            "kind": meta.get("instrumentType", "").lower(),
            "daily": fix(out), "m5": fix(m5)}



def tape_item(symbol, name, raw):
    m = raw["chart"]["result"][0]["meta"]
    if not m.get("regularMarketPrice") or not m.get("previousClose"):
        raise ValueError("현재가나 전일 종가가 없음")
    return {"symbol": symbol, "name": name, "price": m["regularMarketPrice"], "prev": m["previousClose"]}


def tape(old):
    """전광판. 받지 못한 항목은 직전 값을 그대로 둔다"""
    kept, out = {i["symbol"]: i for i in old}, []
    for s, n in TAPE:
        try:
            out.append(tape_item(s, n, get(s, "1d", "5m")))
        except Exception as e:
            print(f"전광판 실패 {s}: {e}", file=sys.stderr)
            if s in kept:
                out.append(kept[s])
    return out


def main():
    path = ROOT / "watchlist.json"
    watch = json.loads(path.read_text())
    wanted = sys.argv[1:] or [w["symbol"] for w in watch]
    known = {w["symbol"]: w["name"] for w in watch}
    groups = {w["symbol"]: w["group"] for w in watch if w.get("group")}  # 목록 분류. 없으면 통화로 국장·미장
    OUT.mkdir(parents=True, exist_ok=True)
    failed = []
    for s in wanted:
        try:
            daily = get(s, "2y", "1d")
            d = parse(daily, get(s, "60d", "5m"))
            if len(d["daily"]) < 2:
                raise ValueError("일봉이 부족함")
        except Exception as e:  # 한 종목이 실패해도 나머지는 계속, 직전 파일은 그대로 둔다
            failed.append(s)
            print(f"실패 {s}: {e}", file=sys.stderr)
            continue
        m = daily["chart"]["result"][0]["meta"]
        known.setdefault(s, m.get("longName") or s)
        d.update(symbol=s, name=known[s])
        (OUT / f"{s}.json").write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")))
        print(f"저장 {s} 일봉 {len(d['daily'])} 5분봉 {len(d['m5'])}")
    if sys.argv[1:]:
        path.write_text("[\n" + ",\n".join("  " + json.dumps({"symbol": k, "name": n, **({"group": groups[k]} if k in groups else {})}, ensure_ascii=False) for k, n in known.items()) + "\n]\n")
    index = []
    for s, n in known.items():
        p = OUT / f"{s}.json"
        if p.exists():
            d = json.loads(p.read_text())
            group = groups.get(s) or ("지수" if d.get("kind") in ("future", "index") else "국장" if d["currency"] == "KRW" else "미장")
            index.append({"symbol": s, "name": n, "group": group, "currency": d["currency"], "price": d["price"], "prev": d.get("prev") or d["daily"][-2][4]})
    old = json.loads((OUT / "index.json").read_text()) if (OUT / "index.json").exists() else {}
    (OUT / "index.json").write_text(json.dumps({"updated": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"), "items": index, "tape": tape(old.get("tape", []))}, ensure_ascii=False))
    sys.exit(1 if len(failed) == len(wanted) else 0)


if __name__ == "__main__":
    main()
