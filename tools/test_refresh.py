"""PortWatch's allowance is shared by everyone, so a refusal is waited out, and the download stands in if it persists.

    python -m unittest discover -s tools
"""
import datetime as dt, io, json, unittest
from unittest import mock

import fetch_data, refresh

BUSY = {"error": {"code": 429, "message": "Unable to perform query. Too many requests."}}
SINCE, HELD = dt.date(2026, 11, 15), "2026-12-20"
CSV = ("date,portid,n_container,n_dry_bulk,n_general_cargo,n_roro,n_tanker,ObjectId\n"
       "2026/11/14,chokepoint1,1,1,1,1,1,1\n"
       "2026/12/20,chokepoint28,2,3,4,5,6,2\n")


def answers(*bodies):
    return mock.patch("urllib.request.urlopen", side_effect=[io.BytesIO(json.dumps(b).encode()) for b in bodies])


@mock.patch("builtins.print")
@mock.patch("time.sleep")
class Busy(unittest.TestCase):
    def test_waits_a_minute_and_asks_again(self, sleep, _):
        with answers(BUSY, BUSY, {"count": 3}):
            self.assertEqual(fetch_data.query("x"), {"count": 3})
        self.assertEqual(sleep.call_count, 2)
        self.assertTrue(all(call.args[0] >= 60 for call in sleep.call_args_list))

    def test_gives_up_in_the_end(self, sleep, _):
        with answers(*[BUSY] * 12), self.assertRaises(RuntimeError):
            fetch_data.query("x")
        self.assertEqual(sleep.call_count, 11)

    def test_then_takes_the_download(self, sleep, _):
        with answers(*[BUSY] * refresh.PATIENCE), mock.patch("refresh.download", return_value=CSV):
            rows = refresh.recent(SINCE, HELD)
        self.assertEqual(sleep.call_count, refresh.PATIENCE - 1)  # minutes, not a quarter of an hour
        self.assertEqual([(r["date"], r["portid"], r["n_tanker"]) for r in rows], [("2026-12-20", "chokepoint28", "6")])

    def test_waits_for_the_download_to_be_made(self, sleep, _):
        with mock.patch("refresh.download", side_effect=['{"status":"Pending"}', CSV]):
            self.assertEqual(len(refresh.exported(SINCE, HELD)), 1)
        self.assertEqual(sleep.call_count, 1)

    def test_refuses_a_download_older_than_the_counts_held(self, sleep, _):
        with mock.patch("refresh.download", return_value=CSV), self.assertRaises(RuntimeError):
            refresh.exported(SINCE, "2026-12-27")


if __name__ == "__main__":
    unittest.main()
