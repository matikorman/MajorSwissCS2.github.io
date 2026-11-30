#!/usr/bin/env python3
"""Local preview server that never lets the browser cache files.

Usage:  python3 serve.py          then open http://localhost:8080
        python3 serve.py 9000     to use another port
"""
import http.server, socketserver, sys, os

class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Expires", "0")
        super().end_headers()

os.chdir(os.path.dirname(os.path.abspath(__file__)))
port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
socketserver.TCPServer.allow_reuse_address = True
with socketserver.TCPServer(("", port), NoCache) as httpd:
    print(f"Serving {os.getcwd()} at http://localhost:{port}  (Ctrl+C to stop)")
    httpd.serve_forever()
