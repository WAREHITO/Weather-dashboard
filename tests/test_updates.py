"""Reproduce a real v1 service worker upgrade, using the Git history and localhost.

python tests/test_updates.py
Requires Chromium and Python Playwright. Only weather hosts are blocked.
There are no reload(), update(), unregister(), cache edits or clock changes.
"""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from os import utime
from shutil import which
from subprocess import check_output
from tempfile import TemporaryDirectory
from threading import Thread
from time import monotonic
from urllib.parse import parse_qs, urlsplit
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PREFIX = "/Weather-dashboard/"
MODELS = "jma_msm,jma_gsm,ecmwf_ifs025,gfs_seamless,icon_seamless"
RELEASE = (ROOT / "sw.js").read_text().split("const release = '")[1].split("'")[0]


class Site(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        path = urlsplit(path).path
        name = path.removeprefix(PREFIX) or "index.html"
        if path.startswith(PREFIX) and "/" not in name and not name.startswith("."):
            return str(self.server.site / name)
        return str(ROOT / ".not-found")

    def log_message(self, *args):
        if self.server.site == ROOT:
            self.server.log.append((round(monotonic() - self.server.cutover, 3), self.path))


def check(browser, server):
    context = browser.new_context()
    context.route("https://**/*", lambda route: route.abort())
    url = f"http://127.0.0.1:{server.server_port}{PREFIX}"
    calls, switches = [], []
    context.on("request", lambda req: calls.append(parse_qs(urlsplit(req.url).query)["models"][0])
               if urlsplit(req.url).hostname == "api.open-meteo.com" else None)

    # Install v1 and leave its first window open. Then open the installed app
    # once more, still on v1. Chromium normally schedules an update check here.
    first = context.new_page()
    first.goto(url)
    first.evaluate("navigator.serviceWorker.ready.then(r => r.scope)")
    expect(first.locator("#place")).to_have_text("八王子市")
    assert first.evaluate("caches.keys()") == ["sora-v1"]
    first.wait_for_timeout(3500)
    calls.clear()
    second = context.new_page()
    second.goto(url)
    expect(second.locator("#place")).to_have_text("八王子市")
    expect(second.locator("#sources")).to_contain_text("新宿区")
    assert second.locator("#radarTab, #version").count() == 0
    assert len(calls) == 10 and all("," not in models for models in calls), calls
    print("v1 active in two windows. Installed v1 startup sent", len(calls), "single-model requests.")
    for page in [first, second]:
        page.on("framenavigated", lambda f: switches.append(round(monotonic() - server.cutover, 3)))
    calls.clear()
    server.cutover = monotonic()
    server.site = ROOT  # Publish while both v1 windows are open. Observe only from here.

    for page in [first, second]:
        expect(page.locator("#version")).to_have_text("v" + RELEASE, timeout=20000)
        expect(page.locator("#radarTab")).to_be_visible()
        expect(page.locator(".pressureGuide .charm")).to_have_count(5)
        page.wait_for_function("soraStatus().some(r => r.city === '新宿区') && soraStatus().every(r => !r.state.startsWith('取得中'))")
        expect(page.locator("#sources, a[href^=http]")).to_have_count(0)
        assert page.evaluate("caches.keys()") == ["sora-v" + RELEASE]
        assert page.evaluate("!!navigator.serviceWorker.controller")
    second.wait_for_timeout(1000)
    checks = [t for t, name in server.log if name == PREFIX + "sw.js"]
    assert checks and len(switches) == 2, (checks, switches)
    assert calls == [MODELS] * 4, calls
    print("First browser sw.js check (s)", checks[0], "automatic navigations (s)", switches)
    print("Both windows now show v" + RELEASE + ", radar and five charms. 2 forecast requests each.")
    # A separate visit verifies network-first and offline behavior after migration.
    server.log.clear()
    page = context.new_page()
    page.goto(url)
    expect(page.locator("#version")).to_have_text("v" + RELEASE)
    paths = {name for t, name in server.log}
    assert PREFIX in paths and PREFIX + "app.js?v=" + RELEASE in paths
    context.set_offline(True)
    page = context.new_page()
    page.goto(url)
    expect(page.locator("#place")).to_have_text("八王子市")
    expect(page.locator("#version")).to_have_text("v" + RELEASE)
    print("Network-first HTML and JS, then offline launch passed.")
    context.close()


if __name__ == "__main__":
    with TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1", 0), Site) as server:
        with ZipFile(BytesIO(check_output(["git", "archive", "--format=zip", "2249698"], cwd=ROOT))) as v1:
            v1.extractall(tmp)
        # zipfile extracts with today's mtime. Restore v1 timestamps so the
        # local server does not incorrectly reply 304 for the newer sw.js.
        stamp = int(check_output(["git", "show", "-s", "--format=%ct", "2249698"], cwd=ROOT))
        for item in Path(tmp).iterdir():
            utime(item, (stamp, stamp))
        server.site = Path(tmp)
        server.log = []
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(executable_path=which("chromium"))
                check(browser, server)
                browser.close()
        finally:
            server.shutdown()
