#!/usr/bin/env python3
"""Local preview server that behaves like GitHub Pages for video.

Use this instead of `python3 -m http.server`. That one ignores the `Range`
header and answers every request with `200 OK` and the whole file, which breaks
`<video>` preview two ways:

  - Safari refuses to play a video the server will not serve ranges for, so the
    comparison clips never appear even though the files are fine.
  - Chrome asks for a range, takes the first chunk it needs, then hangs up. The
    stock server logs that as `BrokenPipeError: [Errno 32] Broken pipe`, which
    looks alarming and is merely the browser being done reading.

GitHub Pages answers with `206 Partial Content` and `Accept-Ranges: bytes`, so
previewing against this server matches what reviewers will actually get.

    scripts/serve.py            # http://localhost:8000
    scripts/serve.py 8080
"""

import os
import re
import sys
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")


class RangeRequestHandler(SimpleHTTPRequestHandler):
    """SimpleHTTPRequestHandler plus single-range support."""

    protocol_version = "HTTP/1.1"

    def send_head(self):
        """Answer a Range request with 206, and everything else as usual."""
        header = self.headers.get("Range")
        if not header:
            return super().send_head()

        match = RANGE_RE.match(header.strip())
        if not match:
            return super().send_head()  # multipart ranges: not worth supporting

        path = self.translate_path(self.path)
        if os.path.isdir(path):
            return super().send_head()
        try:
            f = open(path, "rb")
        except OSError:
            self.send_error(HTTPStatus.NOT_FOUND, "File not found")
            return None

        try:
            size = os.fstat(f.fileno()).st_size
            first, last = match.group(1), match.group(2)
            if first:
                start = int(first)
                end = int(last) if last else size - 1
            else:
                # "bytes=-500" means the trailing 500 bytes.
                if not last:
                    self.send_error(HTTPStatus.BAD_REQUEST, "Invalid Range")
                    f.close()
                    return None
                start = max(0, size - int(last))
                end = size - 1
            end = min(end, size - 1)

            if start >= size or start > end:
                self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                f.close()
                return None

            f.seek(start)
            self.send_response(HTTPStatus.PARTIAL_CONTENT)
            self.send_header("Content-Type", self.guess_type(path))
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.send_header("Content-Length", str(end - start + 1))
            self.send_header("Last-Modified", self.date_time_string(int(os.fstat(f.fileno()).st_mtime)))
            self.end_headers()
            self._range_remaining = end - start + 1
            return f
        except Exception:
            f.close()
            raise

    def copyfile(self, source, outputfile):
        """Copy only the requested range, and treat a hangup as normal."""
        remaining = getattr(self, "_range_remaining", None)
        self._range_remaining = None
        try:
            if remaining is None:
                super().copyfile(source, outputfile)
                return
            while remaining > 0:
                chunk = source.read(min(64 * 1024, remaining))
                if not chunk:
                    break
                outputfile.write(chunk)
                remaining -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass  # the browser had what it needed and closed the socket

    def send_header(self, keyword, value):
        if keyword == "Accept-Ranges":
            self._sent_accept_ranges = True
        super().send_header(keyword, value)

    def end_headers(self):
        if not getattr(self, "_sent_accept_ranges", False):
            self.send_header("Accept-Ranges", "bytes")
        # Preview should always show the file on disk, never a cached copy.
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def handle_one_request(self):
        self._sent_accept_ranges = False
        try:
            super().handle_one_request()
        except (BrokenPipeError, ConnectionResetError):
            # The browser closed a keep-alive socket it was done with.
            self.close_connection = True

    def log_message(self, fmt, *args):
        if "Broken pipe" in (fmt % args):
            return
        super().log_message(fmt, *args)


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
    handler = partial(RangeRequestHandler, directory=os.path.abspath(root))
    with ThreadingHTTPServer(("", port), handler) as httpd:
        httpd.daemon_threads = True
        print(f"Serving {os.path.abspath(root)} with Range support")
        print(f"  http://localhost:{port}   (Ctrl-C to stop)")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nstopped")


if __name__ == "__main__":
    main()
