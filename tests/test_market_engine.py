"""Offline unit tests for IGRIS technical calculations."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import generate_market_data as engine


class MarketEngineTests(unittest.TestCase):
    def test_number_handles_missing_and_bad_values(self):
        self.assertEqual(engine.number(None), 0.0)
        self.assertEqual(engine.number("not-a-price"), 0.0)
        self.assertEqual(engine.number("12.5"), 12.5)

    def test_ema_requires_full_period(self):
        self.assertIsNone(engine.ema([1, 2], 3))
        self.assertAlmostEqual(engine.ema([1, 2, 3], 3), 2.0)

    def test_rsi_flat_and_rising_series(self):
        self.assertEqual(engine.rsi([10] * 20), 100.0)
        self.assertEqual(engine.rsi(list(range(1, 22))), 100.0)

    def test_analysis_returns_complete_conditional_levels(self):
        rows = []
        for day in range(1, 91):
            close = 100 + day * 0.8
            rows.append({
                "date": f"2026-01-{(day - 1) % 28 + 1:02d}",
                "open": close - 0.2,
                "high": close + 0.5,
                "low": close - 0.5,
                "close": close,
                "volume": 100000 + day * 100,
            })
        result = engine.analyse("TEST", "nse", rows)
        self.assertIsNotNone(result)
        self.assertEqual(result["exchange"], "NSE")
        self.assertIn(result["direction"], {"BULLISH", "BEARISH", "MIXED"})
        for side in ("long", "bearish"):
            for level in ("trigger", "stop", "target1", "target2"):
                self.assertGreater(result[side][level], 0)
        self.assertGreaterEqual(len(result["history"]), 55)

    def test_snapshot_payload_accepts_envelope(self):
        self.assertEqual(engine.payload_rows({"data": [{"symbol": "ABC"}]}), [{"symbol": "ABC"}])
        self.assertEqual(engine.payload_rows([]), [])


if __name__ == "__main__":
    unittest.main()
