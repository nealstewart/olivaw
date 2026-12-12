"""Lightweight local static HTTP server for RobotVoice."""

from __future__ import annotations

import argparse
import functools
import http.server
import json
import pathlib
import socketserver
import traceback

try:
    from local_neural import ENGINE as LOCAL_NEURAL_ENGINE
except Exception as exc:  # pragma: no cover - optional local accelerator
    print(f"[server] Local Python neural engine disabled ({exc}); browser WASM will be used.")
    LOCAL_NEURAL_ENGINE = None


STATIC_DIR = pathlib.Path(__file__).resolve().parent / "static"


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".bin": "application/octet-stream",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".wav": "audio/wav",
        ".svg": "image/svg+xml",
        ".wasm": "application/wasm",
    }

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, must-revalidate")
        # Enable SharedArrayBuffer for multi-threaded ONNX Runtime WASM SIMD
        # without blocking cross-origin jsDelivr / HuggingFace CDN fetches:
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "credentialless")
        super().end_headers()

    def _send_json(self, code: int, payload: dict) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        if self.path.split("?", 1)[0] == "/api/neural/health":
            if LOCAL_NEURAL_ENGINE is None:
                self._send_json(404, {"available": False})
                return
            self._send_json(200, LOCAL_NEURAL_ENGINE.health())
            return
        super().do_GET()

    def do_POST(self) -> None:
        if self.path.split("?", 1)[0] == "/api/neural/synthesize":
            if LOCAL_NEURAL_ENGINE is None:
                self._send_json(404, {"error": "Local Python neural engine not available"})
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
                body = self.rfile.read(length) if length > 0 else b"{}"
                req = json.loads(body.decode("utf-8"))
                pcm_bytes, sr, telemetry, infer_ms, variant = LOCAL_NEURAL_ENGINE.synthesize(
                    text=req.get("text", "robot voice"),
                    voice=req.get("voice", "am_adam"),
                    speed=req.get("speed", 1.0),
                    variant=req.get("variant", "int8"),
                    embed_config=req.get("embedConfig"),
                )
                self.send_response(200)
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("Content-Length", str(len(pcm_bytes)))
                self.send_header("X-Sample-Rate", str(sr))
                self.send_header("X-Infer-Ms", f"{infer_ms:.1f}")
                self.send_header("X-Variant", variant)
                if telemetry:
                    self.send_header("X-Embed-Delta-Sigma", f"{telemetry['deltaSigma']:.4f}")
                    self.send_header("X-Embed-Norm", f"{telemetry['normL2']:.4f}")
                self.end_headers()
                self.wfile.write(pcm_bytes)
            except Exception as exc:
                traceback.print_exc()
                self._send_json(500, {"error": str(exc)})
            return
        self._send_json(404, {"error": "Not found"})


class ReusableTCPServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True


def main() -> None:
    parser = argparse.ArgumentParser(description="Serve RobotVoice web app")
    parser.add_argument("--host", default="127.0.0.1", help="Bind address (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8080, help="Port (default: 8080)")
    args = parser.parse_args()

    handler = functools.partial(NoCacheHandler, directory=str(STATIC_DIR))
    with ReusableTCPServer((args.host, args.port), handler) as httpd:
        print(f"RobotVoice running at http://{args.host}:{args.port}")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down.")


if __name__ == "__main__":
    main()
