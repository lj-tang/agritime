#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""本地开发/浏览器审计服务器：复刻 deploy/nginx/agritime.conf 的路径映射，并把 /api 代理到后端。

用法：
  python3 deploy/tools/dev-server.py [8080]   # 第一个参数是后端端口，默认 8080
  浏览器打开 http://127.0.0.1:8090/
"""
import http.server
import os
import socketserver
import sys
import urllib.error
import urllib.request
from urllib.parse import unquote, urlsplit

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PAGES = os.path.join(REPO, "frontend", "pages")
BACKEND = "http://127.0.0.1:" + (sys.argv[1] if len(sys.argv) > 1 else "8080")


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        if "/api/" in (self.path or ""):
            return
        super().log_message(fmt, *args)

    @staticmethod
    def safe_join(base, relative):
        """禁止 ../ 逃出 base，本地服务器也不能成为任意文件读取入口。"""
        base_abs = os.path.abspath(base)
        target = os.path.abspath(os.path.join(base_abs, relative.lstrip("/")))
        if os.path.commonpath([base_abs, target]) != base_abs:
            return os.path.join(PAGES, "404.html")
        return target

    def translate_path(self, path):
        path = unquote(urlsplit(path).path)
        if path == "/" or path == "":
            return os.path.join(PAGES, "index.html")
        if path.startswith("/assets/"):
            return self.safe_join(os.path.join(REPO, "frontend"), path)
        if path.startswith("/components/"):
            return self.safe_join(os.path.join(REPO, "frontend"), path)
        if path.startswith("/shared/"):
            return self.safe_join(REPO, path)
        if path.startswith("/data/voice/"):
            return self.safe_join(REPO, path)
        return self.safe_join(PAGES, path)

    def _proxy(self):
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else None
        headers = {}
        for key in ("Content-Type", "Cookie", "Authorization", "X-Real-IP", "X-Forwarded-For"):
            if self.headers.get(key):
                headers[key] = self.headers.get(key)
        req = urllib.request.Request(BACKEND + self.path, data=body, method=self.command, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=20) as res:
                payload = res.read()
                self.send_response(res.status)
                for key, value in res.headers.items():
                    if key.lower() in ("transfer-encoding", "connection", "content-length"):
                        continue
                    self.send_header(key, value)
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
        except urllib.error.HTTPError as e:
            payload = e.read()
            self.send_response(e.code)
            self.send_header("Content-Type", e.headers.get("Content-Type", "application/json; charset=utf-8"))
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
        except Exception as e:
            payload = ('{"code":502,"message":"proxy failed: ' + str(e) + '"}').encode()
            self.send_response(502)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/":
            self.send_response(302)
            self.send_header("Location", "/auth.html")
            self.end_headers()
            return
        if path.startswith("/api/") or self.path == "/health" or self.path.startswith("/api?"):
            return self._proxy()
        return super().do_GET()

    def do_POST(self):
        if urlsplit(self.path).path.startswith("/api/"):
            return self._proxy()
        self.send_error(405)

    def do_DELETE(self):
        if urlsplit(self.path).path.startswith("/api/"):
            return self._proxy()
        self.send_error(405)


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


if __name__ == "__main__":
    httpd = Server(("127.0.0.1", 8090), Handler)
    print("dev-server http://127.0.0.1:8090/ -> " + BACKEND)
    httpd.serve_forever()
