#!/usr/bin/env python3
"""예측 장부. 줄을 추가할 수만 있고, 옛 줄이 바뀌면 검사에서 걸린다.
사용: python3 tools/ledger.py report 종목코드 agents|solo   (agents: 역할마다 별도 에이전트, solo: 혼자 모든 역할)
      python3 tools/ledger.py sim 종목코드                  (리포트의 daytrade 가격만 쓴다)
      python3 tools/ledger.py correct 번호 "이유"
      python3 tools/ledger.py condition 번호 met|failed "근거"  (조건부 계획의 조건을 확인한 날 한 번만)
      python3 tools/ledger.py auto                          (관심종목마다 다음 정규장의 확률표를 손절 기준 A로 자동 기록. 종목·거래일마다 한 번)
      python3 tools/ledger.py score                         (docs/scoring-rules.md대로 채점할 때가 된 예측을 채점)
      python3 tools/ledger.py view 종목코드 기준일 정리입장 역할=입장 ...  (가벼운 분석. 예: view IREN 2026-12-22 부정 기술적=부정 뉴스=부정)
      python3 tools/ledger.py check
대표가 직접 준 가격은 공개 저장소에 남기지 않으므로 가격을 입력받지 않는다."""
import datetime, hashlib, json, pathlib, re, subprocess, sys

ROOT = pathlib.Path(__file__).parent.parent
REL = "public/ledger/log.jsonl"
LOG = ROOT / REL
REPORTS = ROOT / "public" / "reports"
METHODS = {"agents": "역할마다 별도 에이전트", "solo": "Claude 하나가 모든 역할을 맡음"}
RULES = 2  # docs/scoring-rules.md의 판. 표시가 없는 옛 기록은 1판
VIEW_RULES = 3  # 가벼운 분석은 3판부터 생겼다
VIEW_ROLES = {"기술적": "기술적 분석", "펀더멘털": "펀더멘털 분석", "뉴스": "뉴스 분석", "수급": "수급·심리 분석"}
STANCES = ("긍정", "중립", "부정")
VIEW_HORIZON = "8주"
CLOSE = {"America/New_York": (16, 0), "Asia/Seoul": (15, 30)}
DAYS = {"일": 1, "주": 7, "개월": 30}


def digest(entry):
    body = {k: x for k, x in entry.items() if k != "hash"}
    return hashlib.sha256(json.dumps(body, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def entries(text):
    return [json.loads(x) for x in text.splitlines()]


def verify(text):
    errs, prev = [], ""
    if text and not text.endswith("\n"):
        errs.append("장부의 마지막 줄이 끝나지 않음")
    for i, line in enumerate(text.splitlines(), 1):
        try:
            e = json.loads(line)
            good = e["no"] == i and e["prev"] == prev and e["hash"] == digest(e)
        except (ValueError, KeyError, TypeError):
            good = False
        if not good:
            return errs + [f"장부 {i}번째 줄이 바뀌었거나 빠졌음"]
        prev = e["hash"]
    return errs


def add(text, entry, now):
    errs = verify(text)
    if errs:
        raise ValueError(errs[0])
    old = entries(text)
    e = {"no": len(old) + 1, "at": now, **entry, "prev": old[-1]["hash"] if old else ""}
    e["hash"] = digest(e)
    return text + json.dumps(e, ensure_ascii=False, separators=(",", ":")) + "\n"


def history_errors(text, olds):
    """마지막 줄을 지우거나 장부를 통째로 다시 쓴 경우는 줄 연결만으로 알 수 없어 옛 장부와 비교한다"""
    return [] if all(text.startswith(o) for o in olds) else ["과거에 저장한 장부와 내용이 다름"]


def deadline(as_of, horizon):
    m = re.search(r"(\d+)\s*(개월|주|일)$", horizon.strip())
    if not m or int(m[1]) == 0:
        raise ValueError(f"기간을 읽을 수 없음: '{horizon}' (예: 4~8주)")
    return str(datetime.date.fromisoformat(as_of) + datetime.timedelta(days=int(m[1]) * DAYS[m[2]]))


def report_entry(r, method):
    if method not in METHODS:
        raise ValueError("작성 방식은 agents 또는 solo")
    return {"type": "report", "rules": RULES, "symbol": r["symbol"], "method": METHODS[method],
            "deadline": deadline(r["asOf"], r["horizon"]), "report": r}


def sim_entry(s):
    if abs(s["entry"] / s["price"] - 1) >= 0.03:
        raise ValueError(f"제안 진입가 {s['entry']}가 현재가 {s['price']}와 3% 이상 다름. 새로 분석한 뒤 기록")
    return {"type": "sim", "rules": RULES, **s}


AUTO = "자동 기준 A"
AUTO_FRESH = 18 * 3600  # 시세가 이보다 오래됐으면 시세 받기가 실패한 것으로 보고 기록하지 않는다


def auto_entries(text, sims, now):
    """장이 열려 있지 않을 때, 아직 자동 기록이 없는 (종목, 거래일)만 고른다"""
    have = {(e["symbol"], e["session"]["date"]) for e in entries(text) if e["type"] == "sim" and e.get("method") == AUTO}
    out = []
    for s in sims:
        age = now.timestamp() - datetime.datetime.fromisoformat(s["priceTimeUTC"].replace("Z", "+00:00")).timestamp()
        if s["session"]["live"] or age > AUTO_FRESH or (s["symbol"], s["session"]["date"]) in have:
            continue
        have.add((s["symbol"], s["session"]["date"]))
        out.append(sim_entry(s))
    return out


def view_entry(text, data, as_of, verdict, roles, now):
    """가벼운 분석(리서치팀 + 분석가 몇 명). 기준가는 기준일 종가를 시세 파일에서 읽는다(사람이 가격을 넣지 않음)"""
    import zoneinfo
    if verdict not in STANCES:
        raise ValueError("정리 입장은 긍정, 중립, 부정 중 하나")
    analysts = []
    for kv in roles:
        role, _, stance = kv.partition("=")
        if role not in VIEW_ROLES or stance not in STANCES or VIEW_ROLES[role] in [a["role"] for a in analysts]:
            raise ValueError(f"역할=입장을 읽을 수 없음: '{kv}' (역할: {', '.join(VIEW_ROLES)})")
        analysts.append({"role": VIEW_ROLES[role], "stance": stance})
    if not analysts:
        raise ValueError("분석가 입장이 하나 이상 필요함")
    tz = data.get("tz", "America/New_York")
    h, m = CLOSE.get(tz, (16, 0))
    day = datetime.date.fromisoformat(as_of)
    closed = datetime.datetime.combine(day, datetime.time(h, m), zoneinfo.ZoneInfo(tz))
    if now < closed + datetime.timedelta(minutes=20) or data["priceTime"] < closed.timestamp():
        raise ValueError(f"{as_of} 장이 끝나고 시세를 다시 받은 뒤에 기록 (기준가가 마감 가격이어야 함)")
    # 일봉 날짜는 UTC로 읽는다: 시세 파일은 UTC 자정, 옛 형식은 장 시작 시각이라 둘 다 UTC 날짜가 거래일과 같다
    bar = next((b for b in data["daily"] if datetime.datetime.fromtimestamp(b[0], datetime.timezone.utc).date() == day), None)
    if bar is None:
        raise ValueError(f"{as_of} 일봉이 시세 파일에 없음")
    if any(e["type"] == "view" and e["symbol"] == data["symbol"] and e["view"]["asOf"] == as_of for e in entries(text)):
        raise ValueError("같은 종목·기준일의 가벼운 분석이 이미 있음")
    v = {"symbol": data["symbol"], "name": data.get("name", data["symbol"]), "asOf": as_of, "price": bar[4], "currency": data.get("currency"),
         "horizon": VIEW_HORIZON, "verdict": verdict, "analysts": analysts}
    return {"type": "view", "rules": VIEW_RULES, "symbol": data["symbol"], "method": "가벼운 분석(리서치팀 + 분석가)",
            "deadline": deadline(as_of, VIEW_HORIZON), "view": v}


def watch_symbols():
    return [w["symbol"] for w in json.loads((ROOT / "watchlist.json").read_text(encoding="utf-8"))]


def correction_entry(text, no, reason):
    if not 1 <= no <= len(entries(text)) or not reason.strip():
        raise ValueError("있는 번호와 이유가 필요함")
    return {"type": "correction", "ref": no, "reason": reason}


def condition_entry(text, no, met, reason):
    old = entries(text)
    target = next((e for e in old if e["no"] == no and e["type"] == "report"), None)
    if not target or not target["report"]["plan"].get("condition"):
        raise ValueError(f"{no}번은 조건부 계획이 있는 리포트가 아님")
    if met not in ("met", "failed") or not reason.strip():
        raise ValueError("met 또는 failed와 근거가 필요함")
    if any(e.get("ref") == no and (e["type"] == "condition" or e.get("part") == "plan") for e in old):
        raise ValueError(f"{no}번은 이미 조건을 기록했거나 채점이 끝남")
    return {"type": "condition", "ref": no, "met": met == "met", "reason": reason}


def latest_reports(text):
    return {e["symbol"]: e["report"] for e in entries(text) if e["type"] == "report"}


def missing_reports(text, reports):
    last = latest_reports(text)
    return [f"{r['symbol']}: 리포트가 장부에 기록되지 않음" for r in reports if last.get(r["symbol"]) != r]


def duplicate(text, entry):
    if entry["type"] == "report":
        return latest_reports(text).get(entry["symbol"]) == entry["report"]
    key = lambda e: (e["symbol"], e["session"]["date"], e["entry"], e["stop"], e["target"])
    return any(e["type"] == "sim" and key(e) == key(entry) for e in entries(text))


def add_scores(text, scores, now):
    old = entries(text)
    seen = {(e["ref"], e["part"]) for e in old if e["type"] == "score"}
    kinds = {e["no"]: e["type"] for e in old}
    for s in scores:
        if kinds.get(s["ref"]) not in ("report", "sim", "view"):
            raise ValueError(f"{s['ref']}번은 채점할 예측이 아님")
        if (s["ref"], s["part"]) not in seen:
            seen.add((s["ref"], s["part"]))
            text = add(text, {"type": "score", **s}, now)
    return text


def run_js(*a):
    p = subprocess.run(["sh", str(ROOT / "tools" / "run.sh"), *a], capture_output=True, text=True, encoding="utf-8")
    if p.returncode:
        raise ValueError("계산 실패: " + (p.stderr or p.stdout).strip()[-300:])
    return json.loads(p.stdout)


def git(*a):
    return subprocess.run(["git", "-C", str(ROOT), *a], capture_output=True, text=True, encoding="utf-8")


def committed():
    log = git("log", "--format=%H", "--", REL)
    if log.returncode:
        raise ValueError("git 이력을 읽을 수 없음")
    shown = [git("show", f"{h}:{REL}") for h in log.stdout.split()]
    return [s.stdout for s in shown if s.returncode == 0]  # 삭제한 커밋에는 파일이 없다


def load_report(symbol):
    p = REPORTS / f"{symbol}.json"
    if not p.exists():
        raise ValueError(f"{symbol} 리포트가 없음")
    return json.loads(p.read_text(encoding="utf-8"))


def daytrade(symbol):
    d = load_report(symbol)["daytrade"]
    return [str(d["entry"]), str(d["stop"])]


def main(a):
    text = LOG.read_text(encoding="utf-8") if LOG.exists() else ""
    errs = verify(text) + history_errors(text, committed())
    if errs:
        raise ValueError("; ".join(errs))
    if a == ["check"]:
        errs = missing_reports(text, [load_report(p.stem) for p in sorted(REPORTS.glob("*.json")) if p.name != "index.json"])
        if errs:
            raise ValueError("; ".join(errs))
        print(f"장부 {len(entries(text))}줄 정상")
        return
    now = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
    if a == ["score"]:
        new = add_scores(text, run_js("tools/score.js"), now)
        if new != text:
            LOG.write_text(new, encoding="utf-8")
        for e in entries(new)[len(entries(text)):]:
            print(f"장부 {e['no']}번: {e['ref']}번 {e['part']} 채점, {e['status']}")
        print(f"새로 채점 {len(entries(new)) - len(entries(text))}건")
        return
    if a == ["auto"]:
        sims = []
        for sym in watch_symbols():
            data = ROOT / "public" / "data" / f"{sym}.json"
            if not data.exists() or json.loads(data.read_text(encoding="utf-8")).get("kind") in ("future", "index"):
                print(f"{sym}: 건너뜀 (시세 파일이 없거나 선물·지수)")
                continue
            try:
                sims.append(run_js("tools/cli.js", "autojson", sym))
            except ValueError as err:
                print(f"{sym}: 건너뜀 ({str(err)[-80:]})")
        new = auto_entries(text, sims, datetime.datetime.now(datetime.timezone.utc))
        for e in new:
            text = add(text, e, now)
            print(f"장부 {len(entries(text))}번: {e['symbol']} {e['session']['date']} 진입 {e['entry']} 손절 {e['stop']} 목표 {e['target']}")
        if new:
            LOG.write_text(text, encoding="utf-8")
        print(f"자동 확률표 {len(new)}건 기록")
        return
    if len(a) == 3 and a[0] == "report":
        e = report_entry(load_report(a[1]), a[2])
    elif len(a) == 2 and a[0] == "sim":
        e = sim_entry(run_js("tools/cli.js", "simjson", a[1], *daytrade(a[1])))
    elif len(a) == 4 and a[0] == "condition" and a[1].isdigit():
        e = condition_entry(text, int(a[1]), a[2], a[3])
    elif len(a) >= 5 and a[0] == "view":
        data = ROOT / "public" / "data" / f"{a[1]}.json"
        if not data.exists():
            raise ValueError(f"{a[1]} 시세 파일이 없음. 먼저 python3 tools/fetch_data.py {a[1]}")
        e = view_entry(text, json.loads(data.read_text(encoding="utf-8")), a[2], a[3], a[4:], datetime.datetime.now(datetime.timezone.utc))
    elif len(a) == 3 and a[0] == "correct" and a[1].isdigit():
        e = correction_entry(text, int(a[1]), a[2])
    else:
        raise ValueError(__doc__)
    if e["type"] in ("report", "sim") and duplicate(text, e):
        print("이미 기록되어 있어 추가하지 않음")
        return
    text = add(text, e, now)
    LOG.parent.mkdir(parents=True, exist_ok=True)
    LOG.write_text(text, encoding="utf-8")
    print(f"장부 {len(entries(text))}번으로 기록")


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except ValueError as err:
        sys.exit(str(err))
