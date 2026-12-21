#!/usr/bin/env python3
"""리포트 검사 후 목록 갱신. 사용: python3 tools/validate_report.py"""
import json, pathlib, sys
from ledger import deadline

DIR = pathlib.Path(__file__).parent.parent / "public" / "reports"
ANALYSTS = ["기술적 분석", "펀더멘털 분석", "뉴스 분석", "수급·심리 분석"]
RISK = ["공격적", "중립적", "보수적"]
KEYS = ["symbol", "name", "asOf", "price", "currency", "verdict", "conviction", "summary", "horizon", "plan",
        "analysts", "debate", "trader", "risk", "pm", "daytrade", "sources"]


def check(r):
    miss = [k for k in KEYS if k not in r]
    if miss:
        return [f"빠진 항목: {miss}"]
    e = []
    if r["verdict"] not in ("매수 우위", "매도 우위", "중립"):
        e.append("verdict 값이 잘못됨")
    if not 0 <= r["conviction"] <= 100:
        e.append("conviction은 0~100")
    try:
        deadline(r["asOf"], r["horizon"])
    except ValueError as x:
        e.append(str(x))
    lo, hi = r["plan"]["entry"]
    if not r["plan"]["stop"] < lo <= hi < r["plan"]["target"]:
        e.append("가격 순서는 손절 < 진입 < 목표여야 함")
    cond, cancel = r["plan"].get("condition"), r["plan"].get("cancelBelow")
    if cond is not None and not str(cond).strip() or cancel is not None and (not cond or not r["plan"]["stop"] <= cancel <= lo):
        e.append("condition은 빈 값이 아니어야 하고, cancelBelow는 condition과 함께 손절가와 진입 구간 사이여야 함")
    if not 0 < r["daytrade"]["stop"] < r["daytrade"]["entry"]:
        e.append("데이트레이딩 가격은 손절 < 진입이어야 함")
    if [a["role"] for a in r["analysts"]] != ANALYSTS:
        e.append(f"analysts는 {ANALYSTS} 순서여야 함")
    if [a["role"] for a in r["risk"]] != RISK:
        e.append(f"risk는 {RISK} 순서여야 함")
    if len(r["debate"]) < 4 or {d["side"] for d in r["debate"]} != {"매수", "매도"}:
        e.append("토론은 매수·매도가 합쳐 4번 이상")
    if not r["sources"] or any(not s["url"].startswith("https://") for s in r["sources"]):
        e.append("출처는 https 링크로 1개 이상")
    return e


def main():
    bad, index = False, []
    for p in sorted(DIR.glob("*.json")):
        if p.name == "index.json":
            continue
        r = json.loads(p.read_text())
        errs = check(r) + ([] if p.stem == r.get("symbol") else ["파일 이름과 symbol이 다름"])
        for x in errs:
            bad = True
            print(f"{p.name}: {x}")
        if not errs:
            index.append({k: r[k] for k in ("symbol", "name", "asOf", "verdict", "conviction")})
    if bad:
        sys.exit(1)
    (DIR / "index.json").write_text(json.dumps(index, ensure_ascii=False))
    draw = DIR.parent / "drawings"
    drawn = []
    for p in sorted(draw.glob("*.json")):
        if p.name == "index.json":
            continue
        for l in json.loads(p.read_text()):
            if l["tf"] not in ("m5", "m30", "D", "W") or not l["p1"]["time"] < l["p2"]["time"] or not l["label"]:
                sys.exit(f"{p.name}: 추세선 형식이 잘못됨")
        drawn.append(p.stem)
    (draw / "index.json").write_text(json.dumps(drawn))
    print(f"리포트 {len(index)}개, 추세선 {len(drawn)}종목 정상")


if __name__ == "__main__":
    main()
