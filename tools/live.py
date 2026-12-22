#!/usr/bin/env python3
"""맥 전용 실시간 1분봉 화면. 사용: python3 tools/live.py  (끝내기: Control+C)
토스증권 약관에 따라 시세를 배포하지 않는다: 이 맥에서만 열리고, 받은 시세를 파일로 남기지 않는다.
시세 조회만 한다. 주문과 계좌 기능은 넣지 않는다. 키는 맥 키체인(trading-company-toss)에서 읽는다."""
import datetime, http.server, json, os, pathlib, re, shutil, subprocess, sys, threading, time, urllib.error, urllib.parse, urllib.request, webbrowser

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import fetch_data as yahoo

ROOT = pathlib.Path(__file__).parent.parent
PORT = 8770
API = "https://openapi.tossinvest.com"
ALLOWED = ("/api/v1/candles", "/api/v1/market-calendar/KR", "/api/v1/market-calendar/US")  # 이것 말고는 부를 수 없다
KST = 9 * 3600
FILES = {"/": "live/index.html", "/live.js": "live/live.js", "/engine.js": "public/engine.js", "/style.css": "public/style.css",
         "/lightweight-charts.js": "public/vendor/lightweight-charts.js", "/icon.png": "public/icons/line-192.png"}
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png"}
SESSIONS = {"dayMarket": "데이마켓", "preMarket": "프리마켓", "regularMarket": "정규장", "afterMarket": "애프터마켓"}


class Problem(Exception):
    """화면에 그대로 보여줄 수 있는 안내"""


def secret(name):
    p = subprocess.run(["security", "find-generic-password", "-s", "trading-company-toss", "-a", name, "-w"], capture_output=True, text=True)
    if p.returncode:
        raise Problem("키체인에 토스 키가 없어요.")
    return p.stdout.strip()


class Toss:
    def __init__(self):
        self.token, self.until, self.lock = None, 0, threading.Lock()

    def _open(self, req):
        with urllib.request.urlopen(req, timeout=10, context=yahoo.TLS) as r:
            return json.load(r)

    def _token(self, bad=None):
        with self.lock:  # 새로 받으면 옛 토큰이 무효가 되므로 한 번에 하나만 받는다
            if self.token and self.token != bad and time.time() < self.until:
                return self.token
            body = urllib.parse.urlencode({"grant_type": "client_credentials", "client_id": secret("client_id"), "client_secret": secret("client_secret")}).encode()
            t = self._open(urllib.request.Request(API + "/oauth2/token", data=body, headers={"User-Agent": "trading-company-live"}))
            self.token, self.until = t["access_token"], time.time() + t["expires_in"] - 300
            return self.token

    def get(self, path, **q):
        if path not in ALLOWED:
            raise ValueError("허용하지 않은 주소")
        try:
            tok = self._token()
            for last in (False, True):
                req = urllib.request.Request(f"{API}{path}?{urllib.parse.urlencode(q)}", headers={"User-Agent": "trading-company-live", "Authorization": "Bearer " + tok})
                try:
                    return self._open(req)["result"]
                except urllib.error.HTTPError as e:
                    if e.code != 401 or last:
                        raise
                    tok = self._token(bad=tok)
        except urllib.error.HTTPError as e:
            raise Problem({401: "토스 키가 맞지 않아요. 재발급했다면 키체인에도 새로 넣어야 해요.",
                           403: "이 인터넷 주소(IP)가 토스에 등록되지 않았어요. 집 인터넷 주소가 바뀌었을 수 있어요.",
                           404: "토스에 없는 종목이에요.", 429: "요청이 너무 많아 잠시 쉬어요."}.get(e.code, f"토스 응답 오류 {e.code}")) from None
        except (urllib.error.URLError, OSError):
            raise Problem("토스에 연결하지 못했어요. 인터넷을 확인하세요.") from None


def epoch(s):
    return int(datetime.datetime.fromisoformat(s).timestamp())


def toss_bars(candles):
    """토스 1분봉의 시각은 봉이 끝나는 시각이다. 차트용으로 시작 시각(한국 벽시계 초)으로 바꾼다"""
    return [[epoch(c["timestamp"]) - 60 + KST] + [float(c[k]) for k in ("openPrice", "highPrice", "lowPrice", "closePrice", "volume")] for c in reversed(candles)]


def toss_code(symbol):
    if symbol.endswith("=F") or symbol.startswith("^"):
        return None  # 토스에는 해외선물과 지수 시세가 없다
    return symbol.rsplit(".", 1)[0] if symbol.endswith((".KS", ".KQ")) else symbol


def yahoo_bars(symbol):
    _, rows = yahoo.rows(yahoo.get(symbol, "1d", "1m"))
    return [[b[0] + KST] + b[1:5] + [b[5] or 0] for b in rows if None not in b[1:5] and b[0] % 60 == 0]


def sessions(cal):
    """[이름, 시작, 끝, 거래일] 목록. 시작 순서"""
    out = []
    for day in cal.values():
        box = (day or {}).get("integrated", day) or {}
        for k, n in SESSIONS.items():
            if box.get(k):
                out.append([n, epoch(box[k]["startTime"]), epoch(box[k]["endTime"]), day["date"]])
    return sorted(out, key=lambda s: s[1])


def previous_close(meta, trade_date):
    """등락률 기준: 전일 정규장 종가. 오늘 정규장이 아직 안 열렸으면 야후의 현재가가 곧 전일 종가다"""
    tz = yahoo.zoneinfo.ZoneInfo(meta["exchangeTimezoneName"])
    last = datetime.datetime.fromtimestamp(meta["regularMarketTime"], tz).date().isoformat()
    return meta["regularMarketPrice"] if trade_date and last < trade_date else meta.get("previousClose")


def day_number(iso):
    return (datetime.date.fromisoformat(iso) - datetime.date(1970, 1, 1)).days


def trade_days(raw, ses, date):
    """date보다 앞선 거래일(일봉 시각) 목록. 추세선은 거래일 수로 재므로 하루라도 빠질 수 있으면 None"""
    before = [s[3] for s in ses if s[3] < date]
    if not before:
        return None
    last, today = day_number(max(before)), day_number(date)
    meta, rows = yahoo.rows(raw)
    tz = yahoo.zoneinfo.ZoneInfo(meta["exchangeTimezoneName"])
    days = {(day_number(datetime.datetime.fromtimestamp(b[0], tz).date().isoformat()), b[4] is not None) for b in rows}
    out = sorted({d for d, filled in days if d < today and (filled or d == last)})
    return [d * 86400 for d in out] if last in out else None


class Quotes:
    def __init__(self, toss=None):
        self.toss, self.cache = toss or Toss(), {}

    def watch(self):
        return json.loads((ROOT / "watchlist.json").read_text(encoding="utf-8"))

    def check(self, symbol):
        if symbol not in {w["symbol"] for w in self.watch()}:
            raise Problem("관심종목에 없는 종목이에요.")
        return toss_code(symbol)

    def cached(self, key, secs, make):
        hit = self.cache.get(key)
        if not hit or time.time() - hit[0] > secs:
            hit = self.cache[key] = (time.time(), make())
        return hit[1]

    def bars(self, symbol, pages=5):
        code = self.check(symbol)
        if not code:
            return self.cached(("y", symbol), 20, lambda: yahoo_bars(symbol))
        got, before = {}, None
        for _ in range(pages):
            r = self.toss.get("/api/v1/candles", symbol=code, interval="1m", count=200, **({"before": before} if before else {}))
            got.update({b[0]: b for b in toss_bars(r["candles"])})
            before = r.get("nextBefore")
            if not before:
                break
        return [got[t] for t in sorted(got)]

    def now(self, symbol):
        code = self.check(symbol)
        if not code:
            return self.bars(symbol)[-5:]
        return toss_bars(self.toss.get("/api/v1/candles", symbol=code, interval="1m", count=5)["candles"])

    def info(self, symbol):
        code, now = self.check(symbol), time.time()
        kr = symbol.endswith((".KS", ".KQ"))
        ses = [] if not code else self.cached(("cal", kr), 1800, lambda: sessions(self.toss.get("/api/v1/market-calendar/" + ("KR" if kr else "US"))))
        started = [s for s in ses if s[1] <= now]
        try:
            meta = self.cached(("meta", symbol), 300, lambda: yahoo.get(symbol, "1d", "5m")["chart"]["result"][0]["meta"])
            prev = previous_close(meta, started[-1][3] if started else None)
        except Exception:
            prev = None  # 등락률만 비운다
        report = ROOT / "public" / "reports" / f"{symbol}.json"
        plan = json.loads(report.read_text(encoding="utf-8"))["plan"] if report.exists() else None
        return {"prev": prev, "sessions": ses, "delayed": not code, "krw": kr, "plan": plan, "trend": self.trend(symbol, ses, started[-1][3] if started else None)}

    def trend(self, symbol, ses, date):
        """일봉 추세선과 오늘까지의 거래일. 오늘 값을 믿을 수 없으면 days가 None이다"""
        p = ROOT / "public" / "drawings" / f"{symbol}.json"
        lines = [l for l in json.loads(p.read_text(encoding="utf-8")) if l.get("tf", "D") == "D"] if p.exists() else []
        if not lines:
            return None
        try:
            days = trade_days(self.cached(("daily", symbol), 300, lambda: yahoo.get(symbol, "2y", "1d")), ses, date) if date else None
        except Exception:
            days = None
        return {"lines": lines, "date": date, "days": days}


class Handler(http.server.BaseHTTPRequestHandler):
    quotes = None

    def send(self, code, kind, body):
        self.send_response(code)
        for k, v in (("Content-Type", kind), ("Content-Length", str(len(body))), ("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff"),
                     ("Cross-Origin-Resource-Policy", "same-origin"), ("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'")):
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        # 다른 웹사이트가 이 맥의 주소로 위장해 시세를 읽어 가지 못하게 한다
        if not re.fullmatch(r"(localhost|127\.0\.0\.1)(:\d+)?", self.headers.get("Host", "")):
            return self.send(403, "text/plain", b"forbidden")
        u = urllib.parse.urlparse(self.path)
        if u.path in FILES:
            p = ROOT / FILES[u.path]
            return self.send(200, TYPES[p.suffix], p.read_bytes())
        q, name = dict(urllib.parse.parse_qsl(u.query)), u.path.removeprefix("/api/")
        if not u.path.startswith("/api/") or name not in ("watch", "bars", "now", "info"):
            return self.send(404, "text/plain", b"not found")
        try:
            data, code = (self.quotes.watch() if name == "watch" else getattr(self.quotes, name)(q.get("symbol", ""))), 200
        except Problem as e:
            data, code = {"error": str(e)}, 502
        except Exception as e:
            print(f"오류 {name}: {type(e).__name__}", file=sys.stderr)
            data, code = {"error": "시세를 받지 못했어요."}, 502
        self.send(code, "application/json; charset=utf-8", json.dumps(data, ensure_ascii=False).encode())

    def log_message(self, *a):
        pass


def main():
    Handler.quotes = Quotes()
    url = f"http://localhost:{PORT}/"
    try:
        srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        print("이미 켜져 있어요. 화면만 엽니다.")
        return webbrowser.open(url)
    if shutil.which("caffeinate"):  # 켜 둔 동안 맥이 저절로 잠들지 않게 한다
        subprocess.Popen(["caffeinate", "-i", "-w", str(os.getpid())])
    print(f"실시간 차트: {url}\n끝내려면 이 창에서 Control+C 를 누르거나 창을 닫으세요.")
    if "--no-open" not in sys.argv:
        webbrowser.open(url)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\n끝냈어요.")


if __name__ == "__main__":
    main()
