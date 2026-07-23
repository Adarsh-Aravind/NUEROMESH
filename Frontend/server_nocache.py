import http.server
import socketserver

PORT = 3000

class NoCacheHTTPRequestHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()

class ReusableTCPServer(socketserver.TCPServer):
    allow_reuse_address = True

try:
    with ReusableTCPServer(("", PORT), NoCacheHTTPRequestHandler) as httpd:
        print(f"Serving HTTP with NO CACHE on port {PORT}...")
        httpd.serve_forever()
except OSError as e:
    if e.winerror == 10048:
        print(f"\n[!] Error: Port {PORT} is already in use.")
        print(f"[!] The Frontend server might ALREADY be running at http://localhost:3000")
        print(f"[!] To kill any existing server processes, run in PowerShell/CMD:\n    taskkill /F /IM python.exe /T\n")
    else:
        raise e

