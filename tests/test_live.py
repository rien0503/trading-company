import http.client, json, pathlib, sys, threading, unittest
sys.path.insert(0, str(pathlib.Path(__file__).parent.parent / "tools"))
import live


def candle(ts, c="10"):
    return {"timestamp": ts, "openPrice": "10", "highPrice": "11", "lowPrice": "9", "closePrice": c, "volume": "5", "currency": "USD"}


class FakeToss:
    def __init__(self):
        self.calls = []

    def get(self, path, **q):
        self.calls.append((path, q))
        if "before" in q:
            return {"candles": [candle("2026-12-22T09:01:00+09:00")], "nextBefore": None}
        return {"candles": [candle("2026-12-22T09:02:00+09:00", "12"), candle("2026-12-22T09:01:00+09:00")], "nextBefore": "2026-12-22T09:01:00+09:00"}


class Convert(unittest.TestCase):
    def test_toss_time_is_bar_end(self):
        b = live.toss_bars([candle("2026-12-22T09:02:00+09:00"), candle("2026-12-22T09:01:00+09:00")])
        self.assertEqual([x[0] % 86400 for x in b], [9 * 3600, 9 * 3600 + 60])  # 09:01 봉은 09:00에 시작한다

    def test_codes(self):
        self.assertEqual([live.toss_code(s) for s in ("005930.KS", "247540.KQ", "NVDA", "NQ=F")], ["005930", "247540", "NVDA", None])

    def test_pages_do_not_repeat_the_shared_bar(self):
        q = live.Quotes(FakeToss())
        self.assertEqual([b[4] for b in q.bars("NVDA")], [10, 12])

    def test_sessions_sorted_and_holiday_skipped(self):
        cal = {"today": {"date": "2026-12-25", "integrated": None},
               "previousBusinessDay": {"date": "2026-12-24", "integrated": {"regularMarket": {"startTime": "2026-12-24T09:00:00+09:00", "endTime": "2026-12-24T15:30:00+09:00"}, "preMarket": {"startTime": "2026-12-24T08:00:00+09:00", "endTime": "2026-12-24T09:00:00+09:00"}, "afterMarket": None}}}
        self.assertEqual([(s[0], s[3]) for s in live.sessions(cal)], [("프리마켓", "2026-12-24"), ("정규장", "2026-12-24")])

    def test_previous_close_before_and_after_open(self):
        meta = {"exchangeTimezoneName": "Asia/Seoul", "regularMarketTime": live.epoch("2026-12-21T15:30:00+09:00"), "regularMarketPrice": 185600, "previousClose": 178100}
        self.assertEqual(live.previous_close(meta, "2026-12-22"), 185600)
        self.assertEqual(live.previous_close(meta, "2026-12-21"), 178100)

    def test_trade_days_need_the_last_business_day(self):
        def raw(*rows):
            t = [live.epoch(f"2026-12-{d}T09:00:00+09:00") for d, _ in rows]
            c = [c for _, c in rows]
            return {"chart": {"result": [{"meta": {"exchangeTimezoneName": "Asia/Seoul"}, "timestamp": t, "indicators": {"quote": [{k: c for k in ("open", "high", "low", "close", "volume")}]}}]}}
        ses = [["정규장", 0, 0, "2026-12-21"], ["정규장", 0, 0, "2026-12-22"], ["정규장", 0, 0, "2026-12-23"]]
        day = lambda d: live.day_number(f"2026-12-{d}") * 86400
        # 값이 빈 줄은 쉬는 날일 수 있어 빼지만, 토스 달력이 거래일이라고 한 날은 센다
        self.assertEqual(live.trade_days(raw((17, 1), (18, None), (21, None)), ses, "2026-12-22"), [day(17), day(21)])
        self.assertEqual(live.trade_days(raw((18, 1), (21, 1), (22, 1)), ses, "2026-12-22"), [day(18), day(21)])
        self.assertIsNone(live.trade_days(raw((17, 1), (18, 1)), ses, "2026-12-22"))  # 어제 일봉이 없으면 하루가 밀린다
        self.assertIsNone(live.trade_days(raw((18, 1), (21, 1)), ses[1:], "2026-12-22"))  # 직전 거래일을 모르면 믿지 않는다


class Safety(unittest.TestCase):
    def test_only_quote_paths(self):
        t = live.Toss()
        for p in ("/api/v1/orders", "/api/v1/accounts", "/api/v1/holdings", "/api/v1/conditional-orders"):
            with self.assertRaises(ValueError):
                t.get(p)

    def test_server_guards(self):
        live.Handler.quotes = live.Quotes(FakeToss())
        srv = live.http.server.ThreadingHTTPServer(("127.0.0.1", 0), live.Handler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()

        def ask(path, host="localhost", method="GET"):
            c = http.client.HTTPConnection("127.0.0.1", srv.server_port)
            c.request(method, path, headers={"Host": host})
            r = c.getresponse()
            return r.status, r.read()
        try:
            self.assertEqual(ask("/")[0], 200)
            self.assertEqual(ask("/api/now?symbol=NVDA")[0], 200)
            self.assertEqual(ask("/api/now?symbol=NVDA", host="evil.example")[0], 403)
            self.assertEqual(ask("/../CLAUDE.md")[0], 404)
            self.assertEqual(ask("/api/cache")[0], 404)
            self.assertEqual(ask("/api/now?symbol=NVDA", method="POST")[0], 501)
            self.assertIn("관심종목", json.loads(ask("/api/now?symbol=ZZZZ")[1])["error"])
        finally:
            srv.shutdown(); srv.server_close()


if __name__ == "__main__":
    unittest.main()
