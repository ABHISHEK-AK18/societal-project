"""
CrisisWeave Python HTTP Microservice
Listens on 127.0.0.1:8001 (proxied via Express /api/py/* on port 3000).
Uses Python 3 standard library ThreadingHTTPServer for zero-dependency reliability.
"""

from __future__ import annotations

import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict

# Ensure local directory is importable regardless of working directory
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from engine import (
    parse_sms_report,
    process_reports_into_zones,
    run_evaluation_benchmarks,
    run_simulation_comparison,
)

MAX_CONTENT_LENGTH = 512 * 1024  # 512 KB limit


class CrisisWeaveHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        # Suppress noisy per-request stderr logs unless debugging
        return

    def _send_json(self, status_code: int, payload: Dict[str, Any]) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> Dict[str, Any]:
        length_header = self.headers.get("Content-Length", "0")
        try:
            length = int(length_header)
        except ValueError:
            raise ValueError("Invalid Content-Length header")
        if length < 0 or length > MAX_CONTENT_LENGTH:
            raise ValueError("Request payload exceeds maximum allowed size")
        raw = self.rfile.read(length) if length > 0 else b"{}"
        data = json.loads(raw.decode("utf-8"))
        if not isinstance(data, dict):
            raise ValueError("JSON body must be an object")
        return data

    def do_GET(self) -> None:
        if self.path == "/py/health":
            self._send_json(200, {"status": "ok", "runtime": f"Python {sys.version.split()[0]}"})
            return
        if self.path == "/py/evaluate":
            try:
                result = run_evaluation_benchmarks()
                self._send_json(200, result)
            except Exception as exc:
                self._send_json(500, {"error": f"Evaluation error: {exc}"})
            return
        self._send_json(404, {"error": "Unknown Python endpoint"})

    def do_POST(self) -> None:
        try:
            body = self._read_json_body()
        except ValueError as exc:
            self._send_json(400, {"error": str(exc)})
            return
        except json.JSONDecodeError:
            self._send_json(400, {"error": "Malformed JSON payload"})
            return

        try:
            if self.path == "/py/process-reports":
                reports = body.get("reports", [])
                if not isinstance(reports, list):
                    self._send_json(400, {"error": "'reports' must be an array"})
                    return
                weights = body.get("weights")
                overrides = body.get("overrides")
                now_iso = body.get("nowIso")
                result = process_reports_into_zones(reports, weights=weights, overrides=overrides, now_iso=now_iso)
                self._send_json(200, result)
                return

            if self.path == "/py/parse-sms":
                raw_sms = str(body.get("rawSms", "")).strip()
                if len(raw_sms) < 3 or len(raw_sms) > 480:
                    self._send_json(400, {"error": "SMS message must be between 3 and 480 characters"})
                    return
                result = parse_sms_report(raw_sms, received_at_iso=body.get("receivedAt"))
                self._send_json(200, result)
                return

            if self.path == "/py/simulate":
                result = run_simulation_comparison(
                    disaster_type=str(body.get("disasterType", "flood")),
                    grid_size=int(body.get("gridSize", 16)),
                    steps=int(body.get("steps", 20)),
                    wind_dir=str(body.get("windDir", "NE")),
                    team_count=int(body.get("teamCount", 4)),
                    seed=int(body.get("seed", 42)),
                )
                self._send_json(200, result)
                return

            self._send_json(404, {"error": "Unknown Python endpoint"})
        except Exception as exc:
            self._send_json(500, {"error": f"Processing failure: {exc}"})


def main() -> None:
    port = int(os.environ.get("PYTHON_ENGINE_PORT", "8001"))
    server = ThreadingHTTPServer(("127.0.0.1", port), CrisisWeaveHandler)
    print(f"[CrisisWeave Python Engine] Listening on http://127.0.0.1:{port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
