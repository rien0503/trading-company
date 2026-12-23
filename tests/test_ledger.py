import datetime, json, pathlib, sys, unittest
sys.path.insert(0, str(pathlib.Path(__file__).parent.parent / "tools"))
import ledger as l
import validate_report as v

NOW = "2026-12-21T17:00:00+00:00"
REPORT = {"symbol": "A", "asOf": "2026-12-21", "horizon": "4~8주", "price": 100, "verdict": "매수 우위",
          "daytrade": {"entry": 100, "stop": 99}}
SIM = {"symbol": "A", "name": "A", "price": 100, "entry": 100, "stop": 99, "target": 103, "session": {"date": "2026-12-22"}, "windows": []}


def two():
    t = l.add("", l.report_entry(REPORT, "solo"), NOW)
    return l.add(t, l.sim_entry(SIM), NOW)


class Chain(unittest.TestCase):
    def test_add_numbers_links_and_keeps_old_lines(self):
        one = l.add("", l.report_entry(REPORT, "solo"), NOW)
        t = l.add(one, l.sim_entry(SIM), NOW)
        a, b = map(json.loads, t.splitlines())
        self.assertTrue(t.startswith(one))
        self.assertEqual([a["no"], b["no"], b["prev"]], [1, 2, a["hash"]])
        self.assertEqual(a["report"], REPORT)
        self.assertEqual(l.verify(t), [])
        self.assertEqual(l.verify(""), [])

    def test_changed_removed_reordered_broken(self):
        t = two(); a, b = t.splitlines(True)
        for bad in (t.replace("매수 우위", "매도 우위"), b, b + a, a + "{깨짐\n", a + "3\n", t.rstrip("\n")):
            self.assertTrue(l.verify(bad), bad)

    def test_history_catches_cut_tail_and_full_rewrite(self):
        t = two()
        self.assertEqual(l.history_errors(t, [t, t.splitlines(True)[0]]), [])
        self.assertTrue(l.history_errors(t.splitlines(True)[0], [t]))
        self.assertTrue(l.history_errors(l.add("", l.sim_entry(SIM), NOW), [t]))

    def test_add_refuses_broken_log(self):
        with self.assertRaises(ValueError):
            l.add(two().replace("매수 우위", "매도 우위"), l.sim_entry(SIM), NOW)


class Entries(unittest.TestCase):
    def test_deadline(self):
        self.assertEqual(l.deadline("2026-12-21", "4~8주"), "2027-02-15")
        self.assertEqual(l.deadline("2026-12-21", "10일"), "2026-12-31")
        self.assertEqual(l.deadline("2026-12-21", "1~3개월"), "2027-03-21")
        for bad in ("당분간", "", "0주"):
            with self.assertRaises(ValueError):
                l.deadline("2026-12-21", bad)

    def test_report_missing_or_changed_after_record(self):
        t = two()
        self.assertEqual(l.missing_reports(t, [REPORT]), [])
        self.assertTrue(l.missing_reports(t, [dict(REPORT, price=101)]))
        self.assertTrue(l.missing_reports("", [REPORT]))

    def test_duplicates(self):
        t = two()
        self.assertTrue(l.duplicate(t, l.report_entry(REPORT, "solo")))
        self.assertTrue(l.duplicate(t, l.sim_entry(SIM)))
        self.assertFalse(l.duplicate(t, l.sim_entry(dict(SIM, session={"date": "2026-12-23"}))))

    def test_old_daytrade_price_refused(self):
        with self.assertRaises(ValueError):
            l.sim_entry(dict(SIM, price=104))

    def test_correction(self):
        t = two()
        e = l.correction_entry(t, 1, "오타")
        self.assertEqual((e["type"], e["ref"], e["reason"]), ("correction", 1, "오타"))
        for no, why in ((3, "x"), (0, "x"), (1, " ")):
            with self.assertRaises(ValueError):
                l.correction_entry(t, no, why)

    def test_unknown_method(self):
        with self.assertRaises(ValueError):
            l.report_entry(REPORT, "모름")


class Scores(unittest.TestCase):
    def test_scores_append_once_and_keep_report_status(self):
        t = two()
        a = {"ref": 2, "part": "sim", "rules": 1, "status": "stop"}
        t2 = l.add_scores(t, [a], NOW)
        e = json.loads(t2.splitlines()[-1])
        self.assertEqual((e["type"], e["ref"], e["status"], e["no"]), ("score", 2, "stop", 3))
        self.assertEqual(l.add_scores(t2, [a], NOW), t2)
        self.assertEqual((l.verify(t2), l.missing_reports(t2, [REPORT])), ([], []))
        self.assertTrue(l.duplicate(t2, l.sim_entry(SIM)))

    def test_score_needs_existing_prediction(self):
        for ref in (0, 9):
            with self.assertRaises(ValueError):
                l.add_scores(two(), [{"ref": ref, "part": "sim"}], NOW)


class Conditions(unittest.TestCase):
    def setUp(self):
        r = dict(REPORT, plan={"condition": "실적"})
        self.t = l.add("", l.report_entry(r, "agents"), NOW)
        self.plain = l.add("", l.report_entry(dict(REPORT, plan={}), "agents"), NOW)

    def test_new_predictions_carry_rule_version(self):
        self.assertEqual((l.entries(self.t)[0]["rules"], l.sim_entry(SIM)["rules"]), (2, 2))

    def test_lessons_runs_without_arguments_and_writes_nothing(self):
        before = l.LOG.read_bytes()
        p = l.subprocess.run(["sh", str(l.ROOT / "tools" / "run.sh"), "tools/lessons.js"], capture_output=True, text=True, encoding="utf-8")
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        self.assertTrue(p.stdout.startswith("지난 예측의 채점 결과"))
        self.assertEqual(l.LOG.read_bytes(), before)

    def test_condition_once_with_reason(self):
        e = l.condition_entry(self.t, 1, "met", "영업이익 130조")
        self.assertEqual((e["type"], e["ref"], e["met"]), ("condition", 1, True))
        self.assertFalse(l.condition_entry(self.t, 1, "failed", "x")["met"])
        done = l.add(self.t, e, NOW)
        scored = l.add_scores(self.t, [{"ref": 1, "part": "plan", "status": "noentry"}], NOW)
        for text, no, met, why in ((done, 1, "met", "x"), (scored, 1, "met", "x"), (self.plain, 1, "met", "x"), (self.t, 2, "met", "x"), (self.t, 1, "maybe", "x"), (self.t, 1, "met", " ")):
            with self.assertRaises(ValueError):
                l.condition_entry(text, no, met, why)


class ReportHorizon(unittest.TestCase):
    def test_unreadable_horizon_rejected(self):
        import test_tools
        r = test_tools.Report().good(); r["horizon"] = "당분간"
        self.assertTrue(any("기간" in e for e in v.check(r)))

    def test_auto_once_per_symbol_day_and_skips_live_or_stale(self):
        now = datetime.datetime(2026, 12, 21, 7, 0, tzinfo=datetime.timezone.utc)
        day = lambda d, live=False: {"date": d, "live": live, "leftMin": 390}
        a = dict(SIM, method=l.AUTO, priceTimeUTC="2026-12-21T06:30:00.000Z", session=day("2026-12-22"))
        got = l.auto_entries("", [a, a, dict(a, symbol="X", session=day("2026-12-22", True)), dict(a, symbol="Y", priceTimeUTC="2026-12-19T06:30:00.000Z")], now)
        self.assertEqual([e["symbol"] for e in got], ["A"])
        t = l.add("", got[0], NOW)
        self.assertEqual(l.auto_entries(t, [a], now), [])
        self.assertEqual(len(l.auto_entries(t, [dict(a, session=day("2026-12-23"))], now)), 1)

    def test_condition_format(self):
        import test_tools
        for extra, bad in (({"condition": "실적", "cancelBelow": 95}, False), ({"condition": " "}, True), ({"condition": "실적", "cancelBelow": 90}, True), ({"cancelBelow": 95}, True)):
            r = test_tools.Report().good(); r["plan"].update(extra)
            self.assertEqual(bool(v.check(r)), bad, extra)


class Views(unittest.TestCase):
    DATA = {"symbol": "A", "name": "가", "tz": "America/New_York", "currency": "USD", "priceTime": 1797974700,  # 2026-12-22 16:25 뉴욕(마감 뒤)
            "daily": [[1797863400, 10, 11, 9, 10.5, 1], [1797949800, 10, 11, 9, 12.25, 1]]}  # 12-21, 12-22 09:30 뉴욕
    AFTER = datetime.datetime(2026, 12, 22, 21, 30, tzinfo=datetime.timezone.utc)

    def test_view_uses_close_from_data_and_rules_3(self):
        e = l.view_entry("", self.DATA, "2026-12-22", "부정", ["기술적=부정", "뉴스=중립"], self.AFTER)
        self.assertEqual((e["type"], e["rules"], e["view"]["price"], e["deadline"]), ("view", 3, 12.25, "2027-02-16"))
        self.assertEqual(e["view"]["analysts"], [{"role": "기술적 분석", "stance": "부정"}, {"role": "뉴스 분석", "stance": "중립"}])
        t = l.add("", e, NOW)
        with self.assertRaises(ValueError):
            l.view_entry(t, self.DATA, "2026-12-22", "부정", ["기술적=부정"], self.AFTER)  # 같은 종목·기준일 두 번
        t2 = l.add_scores(t, [{"ref": 1, "part": "view", "status": "void"}], NOW)
        self.assertEqual(l.entries(t2)[-1]["part"], "view")  # 가벼운 분석도 채점 줄을 받는다

    def test_view_reads_utc_midnight_daily_bars(self):
        # 실제 시세 파일은 일봉 날짜를 UTC 자정으로 저장한다(뉴욕 시간으로 읽으면 하루 앞 날짜가 됨)
        data = dict(self.DATA, daily=[[1797811200, 10, 11, 9, 10.5, 1], [1797897600, 10, 11, 9, 12.25, 1]])  # 12-21, 12-22 00:00 UTC
        self.assertEqual(l.view_entry("", data, "2026-12-22", "부정", ["기술적=부정"], self.AFTER)["view"]["price"], 12.25)

    def test_view_waits_for_close_and_checks_words(self):
        early = datetime.datetime(2026, 12, 22, 20, 0, tzinfo=datetime.timezone.utc)  # 뉴욕 15:00, 장중
        for args in [("부정", ["기술적=부정"], early), ("좋음", ["기술적=부정"], self.AFTER), ("부정", ["차트=부정"], self.AFTER),
                     ("부정", [], self.AFTER), ("부정", ["기술적=부정", "기술적=중립"], self.AFTER)]:
            with self.assertRaises(ValueError):
                l.view_entry("", self.DATA, "2026-12-22", args[0], args[1], args[2])
        stale = {**self.DATA, "priceTime": 1797972000}  # 15:40 뉴욕, 장 마감 전에 받은 시세
        with self.assertRaises(ValueError):
            l.view_entry("", stale, "2026-12-22", "부정", ["기술적=부정"], self.AFTER)


if __name__ == "__main__":
    unittest.main()
