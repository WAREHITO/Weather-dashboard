"""Trace a clean Chromium startup without intercepting requests.

Run with Python 3.10+, Playwright and Chromium:
    python tools/trace_startup.py [https://warehito.github.io/Weather-dashboard/]
"""

import json
import shutil
import sys
from contextlib import contextmanager
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from time import monotonic
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import Error, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PREFIX = "/Weather-dashboard/"
METEO = "api.open-meteo.com"


class StaticFiles(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        path = urlsplit(path).path
        name = path.removeprefix(PREFIX) or "index.html"
        if path.startswith(PREFIX) and "/" not in name and not name.startswith(".") and (ROOT / name).is_file():
            return str(ROOT / name)
        return str(ROOT / ".not-found")

    def log_message(self, *args):
        pass


@contextmanager
def target():
    if len(sys.argv) > 1:
        yield sys.argv[1]
        return
    with ThreadingHTTPServer(("127.0.0.1", 0), StaticFiles) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield f"http://127.0.0.1:{server.server_port}{PREFIX}"
        finally:
            server.shutdown()


def trace(page, url):
    start = monotonic()
    result = dict(utc=datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
                  page=url.split("?")[0], version=None, peak_open_meteo=0, requests=[])
    active = {}

    def elapsed():
        return round((monotonic() - start) * 1000, 1)

    def begin(req):
        parsed = urlsplit(req.url)
        record = dict(url=req.url, start_ms=elapsed(), source="worker" if req.service_worker else "page")
        active[req] = record
        result["requests"].append(record)
        if parsed.hostname == METEO:
            record["models"] = parse_qs(parsed.query).get("models", [""])[0].split(",")
            count = sum("models" in row for row in active.values())
            result["peak_open_meteo"] = max(result["peak_open_meteo"], count)

    def response(res):
        if res.request in active:
            active[res.request]["http"] = res.status

    def finish(req):
        if record := active.pop(req, None):
            record["end_ms"] = elapsed()
            if req.failure:
                record["failure"] = req.failure

    page.context.on("request", begin)
    page.context.on("response", response)
    page.context.on("requestfinished", finish)
    page.context.on("requestfailed", finish)
    page.on("pageerror", lambda err: result.setdefault("errors", []).append(str(err)))
    try:
        result["page_http"] = page.goto(url, wait_until="domcontentloaded").status
        page.wait_for_function("""window.soraStatus && new Set(soraStatus().map(r=>r.city)).size >= 2 &&
                                soraStatus().every(r => !r.state.startsWith('取得中'))""",
                               timeout=60000)
        page.wait_for_load_state("networkidle")
        page.wait_for_timeout(1500)  # Also catch an accidental second launch when a worker takes control.
        result["version"] = page.evaluate("document.querySelector('#version')?.textContent.trim() || null")
        result["summary"] = page.locator("#bulletin").inner_text()
        result["sources"] = page.evaluate("soraStatus()")
    except Error as exc:
        result["error"] = str(exc).splitlines()[0]
    return result


if __name__ == "__main__":
    with target() as url, sync_playwright() as p:
        browser = p.chromium.launch(executable_path=shutil.which("chromium"))
        report = trace(browser.new_page(), url)
        browser.close()
        print(json.dumps(report, ensure_ascii=False, indent=2))
        if "error" in report:
            sys.exit(1)
