import unittest
from engine import (
    deduplicate_reports,
    haversine_km,
    parse_sms_report,
    process_reports_into_zones,
    run_evaluation_benchmarks,
    run_simulation_comparison,
)


class TestCrisisWeaveEngine(unittest.TestCase):
    def test_haversine_accuracy(self):
        # Distance between Yelahanka and Hebbal (~7.2 km)
        dist = haversine_km(13.1007, 77.5963, 13.0358, 77.5970)
        self.assertGreater(dist, 6.5)
        self.assertLess(dist, 8.0)

    def test_deduplication_removes_near_duplicate(self):
        sample = [
            {
                "id": "R1",
                "reporterId": "op-1",
                "category": "flood",
                "severity": "critical",
                "lat": 13.1088,
                "lng": 77.5952,
                "locationLabel": "Yelahanka Lake",
                "description": "Flood water entering houses near lake bund",
                "affectedPeople": 20,
                "trappedCount": 4,
                "vulnerablePresent": True,
                "status": "open",
                "createdAt": "2026-12-02T11:00:00Z",
            },
            {
                "id": "R2",
                "reporterId": "op-1",
                "category": "flood",
                "severity": "critical",
                "lat": 13.1090,
                "lng": 77.5953,
                "locationLabel": "Yelahanka Lake",
                "description": "Flood water entering houses near lake bund",
                "affectedPeople": 20,
                "trappedCount": 4,
                "vulnerablePresent": True,
                "status": "open",
                "createdAt": "2026-12-02T11:05:00Z",
            },
        ]
        unique, dups = deduplicate_reports(sample)
        self.assertEqual(len(unique), 1)
        self.assertEqual(len(dups), 1)
        self.assertEqual(dups[0]["duplicateOf"], "R1")

    def test_urgency_override_takes_precedence_and_stays_explainable(self):
        sample = [
            {
                "id": "R10",
                "reporterId": "op-1",
                "category": "power_outage",
                "severity": "low",
                "lat": 13.1007,
                "lng": 77.5963,
                "locationLabel": "Yelahanka Clinic",
                "description": "Backup generator failing at dialysis clinic",
                "affectedPeople": 12,
                "trappedCount": 0,
                "vulnerablePresent": True,
                "status": "open",
                "createdAt": "2026-12-02T11:30:00Z",
            }
        ]
        overrides = {
            "ZONE-R10": {
                "overrideScore": 94,
                "reason": "Hospital dialysis life-support battery under 20 minutes",
                "coordinatorName": "Coordinator A",
            }
        }
        res = process_reports_into_zones(sample, overrides=overrides, now_iso="2026-12-02T12:00:00Z")
        zone = res["zones"][0]
        self.assertTrue(zone["isOverridden"])
        self.assertEqual(zone["effectiveScore"], 94.0)
        self.assertLess(zone["autoScore"], 60.0)
        self.assertEqual(zone["priorityBand"], "Critical")
        self.assertIn("breakdown", zone)

    def test_sms_parser_auto_captures_at_least_90_percent(self):
        out = parse_sms_report("SOS FLOOD 13.1088,77.5952 18 AFFECTED 5 TRAPPED ELDERLY Yelahanka lake water rising")
        self.assertEqual(out["parsed"]["category"], "flood")
        self.assertEqual(out["parsed"]["trappedCount"], 5)
        self.assertTrue(out["parsed"]["vulnerablePresent"])
        self.assertGreaterEqual(out["extractionMetrics"]["autoCapturedPercent"], 90.0)

    def test_simulation_outperforms_manual_baseline(self):
        for dtype in ("flood", "fire"):
            sim = run_simulation_comparison(disaster_type=dtype, grid_size=14, steps=18, wind_dir="NE", team_count=4, seed=42)
            cw_disp = sim["crisisweave"]["metrics"]["avgDispatchMinutes"]
            manual_disp = sim["manualBaseline"]["metrics"]["avgDispatchMinutes"]
            self.assertLess(cw_disp, manual_disp)

    def test_evaluation_benchmarks_meet_objectives(self):
        ev = run_evaluation_benchmarks()
        self.assertEqual(len(ev["scenarios"]), 3)
        self.assertGreaterEqual(ev["aggregate"]["avgClusteringPrecisionPct"], 85.0)
        self.assertGreater(ev["aggregate"]["avgDispatchTimeReductionPct"], 0.0)


if __name__ == "__main__":
    unittest.main()
