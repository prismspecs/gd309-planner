#!/usr/bin/env python3
"""Dev server with no-cache headers — the planner must always serve fresh files."""
import http.server
import functools


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()


if __name__ == '__main__':
    handler = functools.partial(NoCacheHandler, directory='.')
    server = http.server.ThreadingHTTPServer(('0.0.0.0', 8081), handler)
    print('serving on :8081 (no-cache)')
    server.serve_forever()
