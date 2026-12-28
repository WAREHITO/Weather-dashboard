"""Exercise pollen access in isolation with a JST clock and simulated API responses."""
from pathlib import Path
from shutil import which
from urllib.parse import urlsplit, parse_qs
import os
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
CORS = {"Access-Control-Allow-Origin": "*"}


def check(browser):
    page = browser.new_page(viewport={"width": 320, "height": 720}, service_workers="block")
    page.clock.install(time="2026-12-27T13:00:00Z")
    mode = "empty"
    calls = []
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))

    def intercept(route):
        url = urlsplit(route.request.url)
        if url.hostname == "localhost":
            if url.path == "/":
                return route.fulfill(content_type="text/html", body="""<!doctype html><meta charset=utf-8>
                <link rel=stylesheet href=style.css><link rel=stylesheet href=pollen.css>
                <div style="height:200vh"></div><section id=pollen></section><script type=module>
                import {initPollen} from './pollen.js'
                const cities = await (await fetch('cities.json')).json()
                const show = await initPollen(cities)
                window.selectCity = (id, force = false) => show(cities.find(c=>c.id===id),force)
                selectCity('13201')
                </script>""")
            return route.fulfill(path=ROOT / url.path[1:])
        assert url.hostname == "wxtech.weathernews.com"
        params = parse_qs(url.query)
        day = params["start"][0]
        city = params["citycode"][0]
        calls.append((city, day))
        if mode == "empty":
            return route.fulfill(status=404, json={"errors":[{"message":"data does not exist"}]}, headers=CORS)
        if mode == "failed":
            return route.fulfill(status=503, body="maintenance", headers=CORS)
        date = f"{day[:4]}-{day[4:6]}-{day[6:]}"
        csv = f"citycode,date,pollen\n{city},{date}T00:00:00+09:00,{mode}"
        return route.fulfill(body=csv, headers=CORS)

    page.route("**/*", intercept)
    page.goto("http://localhost/")
    gate = page.locator("#wxGate")
    expect(gate).to_contain_text("アンロックは2027年1月23日頃です")
    assert page.evaluate("scrollY===0")
    expect(page.locator(".lockedCat")).to_be_visible()
    assert calls == [("13201", "20261227")]
    for hidden in ["#pollenValue", "#pollenArchive", "#pollenCalc", "#wxDay", "#wxGraph"]:
        expect(page.locator(hidden)).to_be_hidden()
    assert "3月19日" not in page.inner_text("body")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    mode = "-9999"
    page.evaluate("selectCity('13104')")
    expect(gate).to_contain_text("配信待ち")
    mode = "failed"
    page.evaluate("selectCity('13104', true)")
    expect(gate).to_contain_text("配信元でエラー")
    expect(page.locator("#unlockDate")).to_be_empty()
    mode = "0"
    page.clock.fast_forward(16 * 60 * 1000)
    page.evaluate("selectCity('13104')")
    expect(page.locator("#wxResult")).to_contain_text("0 個/cm²")
    expect(gate).to_be_hidden()
    expect(page.locator("#pollenValue")).to_be_hidden()
    page.locator("#pollenArchive summary").click()
    expect(page.locator("#pollenValue")).to_contain_text("過去　2026年3月19日")
    mode = "empty"
    page.evaluate("selectCity('13201')")
    expect(gate).to_contain_text("配信待ち")
    expect(page.locator("#pollenValue")).to_be_hidden()
    page.clock.fast_forward(2 * 60 * 60 * 1000)
    page.evaluate("selectCity('13201')")
    expect(gate).to_contain_text("配信待ち")
    assert calls[-1] == ("13201", "20261228")
    assert not errors, errors
    print("PASS: unavailable, missing, outage, valid zero, archive isolation, city and JST date changes")


if __name__ == "__main__":
    with sync_playwright() as p:
        webkit = os.environ.get("WEBKIT_RUNNER")
        browser = (p.webkit if webkit else p.chromium).launch(executable_path=webkit or which("chromium"))
        try:
            check(browser)
        finally:
            browser.close()
