# Serves the repo; any /chat/... path returns the synthetic fixture page.
import http.server, os, sys
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def do_GET(self):
        if self.path.startswith("/mock/_matrix/media/"):
            # Placeholder image for any media id (synthetic).
            label = self.path.rsplit("/", 1)[-1].split("?")[0][:24]
            svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320"><rect width="100%" height="100%" fill="#7a9cc6"/>'
                   f'<text x="50%" y="50%" font-size="28" text-anchor="middle" fill="#fff" font-family="sans-serif">{label}</text></svg>').encode()
            self.send_response(200); self.send_header("Content-Type", "image/svg+xml"); self.send_header("Content-Length", str(len(svg))); self.end_headers()
            self.wfile.write(svg); return
        if self.path.startswith("/chat/"): self.path = "/tests/fixture/chat.html" + (("?" + self.path.split("?", 1)[1]) if "?" in self.path else "")
        return super().do_GET()
    def log_message(self, *a): pass
http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1]) if len(sys.argv) > 1 else 8765), H).serve_forever()
