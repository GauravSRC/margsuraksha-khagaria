"""Model-free analysis checks from independently calculated examples."""
import json
from pathlib import Path
import tempfile
import unittest

from process import gate_fraction, measurement_rows, run_fixture, validate_calibration, write_run

FIXTURE = Path(__file__).resolve().with_name("trajectory-fixture.json")


class SpeedTests(unittest.TestCase):
    def setUp(self):
        self.fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
        self.calibration = self.fixture["calibration"]

    def test_repeatable_fixture_and_known_units(self):
        with tempfile.TemporaryDirectory() as directory:
            summary = run_fixture(FIXTURE, Path(directory))
            self.assertAlmostEqual(summary["p85Kmh"], 34.92)
            self.assertEqual(summary["sampleSize"], 2)
            self.assertEqual(summary["excludedCount"], 1)
        track = self.fixture["tracks"][0]
        record = measurement_rows(track, self.calibration)[0]
        self.assertEqual((record["gateASeconds"], record["gateBSeconds"]), (1, 3))
        self.assertAlmostEqual(record["speedKmh"], 36)

    def test_interpolation_uses_only_the_finite_gate_span(self):
        gate = [[50, 5], [50, 15]]
        self.assertAlmostEqual(gate_fraction((40, 10), (60, 10), gate), .5)
        self.assertIsNone(gate_fraction((40, 20), (60, 20), gate))
        self.assertIsNone(gate_fraction((50, 5), (50, 10), gate))

    def test_accepts_utf8_bom_from_windows_powershell(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "fixture.json"
            path.write_text(json.dumps(self.fixture), encoding="utf-8-sig")
            self.assertEqual(run_fixture(path, Path(directory) / "result")["sampleSize"], 2)

    def test_missing_gap_reversing_id_jump_and_unverified_timing_are_excluded(self):
        track = self.fixture["tracks"][0]
        with_gap = {**track, "points": track["points"][:35] + track["points"][65:]}
        rows = measurement_rows(with_gap, self.calibration)
        self.assertTrue(any(row["exclusionReason"] == "missing_or_excessive_sample_gap" for row in rows))
        self.assertFalse(any(row["speedKmh"] is not None for row in rows))
        wrong_direction = measurement_rows(self.fixture["tracks"][2], self.calibration)[0]
        self.assertEqual(wrong_direction["exclusionReason"], "wrong_crossing_direction")
        unverified = measurement_rows(track, self.calibration, False)[0]
        self.assertIsNone(unverified["speedKmh"])
        self.assertEqual(unverified["exclusionReason"], "unverified_timing")
        jump = {**track, "points": track["points"][:30] + [
            {**track["points"][30], "x": 500}, *track["points"][31:],
        ]}
        self.assertTrue(any(row["exclusionReason"] == "possible_track_id_switch"
                            for row in measurement_rows(jump, self.calibration)))

    def test_empty_results_and_invalid_calibration(self):
        with self.assertRaisesRegex(ValueError, "JSON object"):
            validate_calibration([])
        with self.assertRaisesRegex(ValueError, "distanceM"):
            validate_calibration({**self.calibration, "distanceM": 0})
        with tempfile.TemporaryDirectory() as directory:
            empty = write_run(Path(directory), self.fixture["manifest"], [], self.calibration, True)
        self.assertEqual(empty["sampleSize"], 0)
        self.assertIsNone(empty["p85Kmh"])
        self.assertEqual(empty["emptyReason"], "no_tracked_vehicles")


if __name__ == "__main__":
    unittest.main()
