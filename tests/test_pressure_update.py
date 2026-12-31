"""v5.0 -> current PWA update, preserved settings, new pressure logic, offline restart.

Run: python tests/test_pressure_update.py
The old release comes from Git. Weather hosts are blocked; local assets are real.
Simulates an online event handled by the app, without manually updating the worker.
"""
from http.server import ThreadingHTTPServer
from io import BytesIO
from os import utime
from shutil import which
from subprocess import check_output
from tempfile import TemporaryDirectory
from threading import Thread
from time import monotonic
from zipfile import ZipFile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from test_updates import Site, ROOT, PREFIX, RELEASE

OLD = '6b6b0cf01dbbca471a9800770afc0e1a78691b22'


def recurrence(page, version):
    return page.evaluate("""async ({prefix, version}) => {
      const {nextPressure} = await import(prefix + 'glance.js?v=' + version)
      return nextPressure([2,0,2].map((level,i) => ({level, incomplete:false,
        time:'2026-12-29T' + (10+i) + ':00'})), '2026-12-29')
    }""", {'prefix': PREFIX, 'version': version})


def check(browser, server):
    context = browser.new_context()
    context.route('https://**/*', lambda route: route.abort())
    url = f'http://127.0.0.1:{server.server_port}{PREFIX}'
    first = context.new_page()
    first.goto(url)
    expect(first.locator('#version')).to_have_text('v5.0')
    first.evaluate('navigator.serviceWorker.ready')
    first.wait_for_function('!!navigator.serviceWorker.controller')
    assert first.evaluate('caches.keys()') == ['sora-v5.0']
    assert recurrence(first, '5.0') == ''
    first.evaluate("localStorage.setItem('sora:layers', JSON.stringify(['rain']))")
    favorites = first.evaluate("localStorage.getItem('sora:favorites')")
    second = context.new_page()
    second.goto(url)
    expect(second.locator('#version')).to_have_text('v5.0')
    server.cutover = monotonic()
    server.site = ROOT
    first.evaluate("window.dispatchEvent(new Event('online'))")
    for page in [first, second]:
        expect(page.locator('#version')).to_have_text('v' + RELEASE, timeout=20000)
        page.wait_for_function('(release) => location.search.includes("v=" + release)', arg=RELEASE)
        assert page.evaluate('caches.keys()') == ['sora-v' + RELEASE]
        assert page.evaluate("localStorage.getItem('sora:favorites')") == favorites
        assert page.evaluate("JSON.parse(localStorage.getItem('sora:layers'))") == ['rain']
        assert recurrence(page, RELEASE) == '今日 12時から気圧 やや注意'
    context.set_offline(True)
    offline = context.new_page()
    offline.goto(url)
    expect(offline.locator('#version')).to_have_text('v' + RELEASE)
    assert recurrence(offline, RELEASE) == '今日 12時から気圧 やや注意'
    assert offline.evaluate('caches.keys()') == ['sora-v' + RELEASE]
    print(f'PASS: v5.0 -> v{RELEASE}, two open tabs, old cache removed, settings preserved, recurrence fixed, offline restart')
    context.close()


if __name__ == '__main__':
    with TemporaryDirectory() as tmp, ThreadingHTTPServer(('127.0.0.1', 0), Site) as server:
        with ZipFile(BytesIO(check_output(['git', 'archive', '--format=zip', OLD], cwd=ROOT))) as archive:
            archive.extractall(tmp)
        stamp = int(check_output(['git', 'show', '-s', '--format=%ct', OLD], cwd=ROOT))
        for item in Path(tmp).iterdir():
            utime(item, (stamp, stamp))
        server.site, server.log = Path(tmp), []
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(executable_path=which('chromium'))
                check(browser, server)
                browser.close()
        finally:
            server.shutdown()
