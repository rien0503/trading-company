import sys, unittest, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parent.parent / "tools"))
import fetch_data as f
import validate_report as v

DAY = 1797811200  # 2026-12-21 09:00 KST


def raw(ts, o, h, l, c, vol, price=None):
    return {"chart": {"result": [{"meta": {"currency": "KRW", "gmtoffset": 32400, "regularMarketPrice": price,
            "regularMarketTime": ts[-1], "exchangeTimezoneName": "Asia/Seoul"},
            "timestamp": ts, "indicators": {"quote": [{"open": o, "high": h, "low": l, "close": c, "volume": vol}]}}]}}


class Parse(unittest.TestCase):
    five = raw([DAY, DAY + 300], [100, 102], [103, 106], [99, 101], [102, 105], [10, 20])

    def test_null_daily_field_rebuilt_from_intraday(self):
        d = f.parse(raw([DAY - 86400, DAY], [90, None], [95, 107], [89, 99], [94, 105], [5, 40], 105), self.five)
        self.assertEqual(d["daily"][1][1:5], [100, 107, 99, 105])

    def test_null_daily_dropped_when_no_intraday(self):
        d = f.parse(raw([DAY - 86400, DAY], [None, 100], [95, 107], [89, 99], [94, 105], [5, 40], 105), self.five)
        self.assertEqual(len(d["daily"]), 1)

    def test_null_intraday_dropped_and_times_are_local(self):
        five = raw([DAY, DAY + 300], [100, None], [103, None], [99, None], [102, None], [10, None])
        d = f.parse(raw([DAY], [100], [107], [99], [105], [40], 105), five)
        self.assertEqual(len(d["m5"]), 1)
        self.assertEqual(d["m5"][0][0] % 86400, 9 * 3600)

    def test_open_is_0930_across_dst(self):
        summer, winter = 1789047000, 1797863400  # 2026-09-10, 2026-12-21 뉴욕 개장
        r = raw([summer, winter], [1, 1], [1, 1], [1, 1], [1, 1], [1, 1], 1)
        r["chart"]["result"][0]["meta"].update(currency="USD", exchangeTimezoneName="America/New_York")
        self.assertEqual([b[0] % 86400 for b in f.parse(r, r)["m5"]], [34200, 34200])

    def test_prev_uses_previous_close_when_contract_rolls(self):
        # 선물은 만기가 바뀌면 직전 일봉이 옛 계약 값이라 등락률이 틀린다
        daily = raw([DAY - 86400, DAY], [90, 100], [95, 107], [89, 99], [94, 105], [5, 40], 105)
        five = raw([DAY], [100], [107], [99], [105], [40], 105)
        self.assertEqual(f.parse(daily, five)["prev"], 94)
        five["chart"]["result"][0]["meta"].update(previousClose=104)
        daily["chart"]["result"][0]["meta"]["instrumentType"] = "FUTURE"
        d = f.parse(daily, five)
        self.assertEqual((d["prev"], d["kind"]), (104, "future"))

    def test_tape_item(self):
        r = raw([DAY], [100], [107], [99], [105], [40], 105)
        r["chart"]["result"][0]["meta"].update(previousClose=100)
        self.assertEqual(f.tape_item("^SOX", "반도체", r), {"symbol": "^SOX", "name": "반도체", "price": 105, "prev": 100})
        del r["chart"]["result"][0]["meta"]["previousClose"]
        with self.assertRaises(ValueError):
            f.tape_item("^SOX", "반도체", r)


class Report(unittest.TestCase):
    def good(self):
        return {"symbol": "A", "name": "A", "asOf": "2026-12-22", "price": 100, "currency": "KRW",
                "verdict": "매수 우위", "conviction": 60, "summary": "s", "horizon": "2~6주",
                "plan": {"entry": [97, 100], "target": 112, "stop": 93},
                "analysts": [{"role": r, "stance": "중립", "points": ["p"]} for r in v.ANALYSTS],
                "debate": [{"side": "매수", "text": "a"}, {"side": "매도", "text": "b"}] * 2,
                "trader": "t", "risk": [{"role": r, "text": "x"} for r in v.RISK],
                "pm": {"decision": "분할 매수", "text": "x", "invalidation": "x"},
                "daytrade": {"entry": 100, "stop": 99}, "sources": [{"title": "t", "url": "https://a.com"}]}

    def test_good(self):
        self.assertEqual(v.check(self.good()), [])

    def test_price_order(self):
        r = self.good(); r["plan"]["stop"] = 98
        self.assertTrue(any("손절" in e for e in v.check(r)))

    def test_missing_role_and_bad_url(self):
        r = self.good(); r["analysts"].pop(); r["sources"][0]["url"] = "javascript:alert(1)"
        self.assertEqual(len(v.check(r)), 2)


if __name__ == "__main__":
    unittest.main()
