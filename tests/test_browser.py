"""Offline Chromium regression test. Run with Python 3.10+, Playwright >=1.45 and Chromium:
    python tests/test_browser.py
All traffic is intercepted, including the local app under a Pages-style subdirectory.
"""

import asyncio
import json
import shutil
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.async_api import async_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
PREFIX = "/Weather-dashboard/"
MODELS = "jma_msm,jma_gsm,ecmwf_ifs025,gfs_seamless,icon_seamless"
START = datetime(2026, 6, 1, tzinfo=timezone(timedelta(hours=9)))
CORS = {"Access-Control-Allow-Origin": "*"}
HACHIOJI, SHINJUKU, TACHIKAWA = 35.6669, 35.6896, 35.713889
AREAS = ["1320100", "1310400", "1320200"]


def meteo_data(grid):
    hours = range(48) if grid else range(-24, 192)
    fields = {"precipitation": 1, "rain": 1, "showers": 0, "snowfall": 0}
    if not grid:
        fields.update(
            temperature_2m=20, relative_humidity_2m=50, wind_speed_10m=2, wind_direction_10m=90,
            pressure_msl=1010, precipitation_probability=30, weather_code=1, uv_index=4,
            dew_point_2m=11, sunshine_duration=1800,
        )
    hourly = {"time": [(START + timedelta(hours=h)).strftime("%Y-%m-%dT%H:00") for h in hours]}
    for i, model in enumerate(MODELS.split(",")):
        for name, value in fields.items():
            # Different temperatures make the MSM double weighting visible (21.5 °C).
            hourly[f"{name}_{model}"] = [value + (i if name == "temperature_2m" else 0)] * len(hours)
    if grid:
        return [{"location_id": n, "hourly": hourly} for n in range(49)]
    return {"hourly": hourly}


def jma_data(path):
    if "warning/" in path:
        items = [{"areaCode": code, "kinds": [{"status": "発表警報・注意報はなし"}]} for code in AREAS]
        return [{"dataTypeCode": "TEST", "reportDatetime": START.isoformat(), "warning": {"class20Items": items}}]
    if "amedastable" in path:
        return {"1": {"lat": [35, 40], "lon": [139, 19], "kjName": "テスト地点"}}
    if "map/" in path:
        return {"1": {"temp": [21, 0]}}
    raise AssertionError(f"Unmocked JMA path: {path}")


async def check(page):
    errors = []
    logs = []
    page.on("console", lambda msg: logs.append(msg.text) if "[そらチャート]" in msg.text else None)
    calls = []
    retries = 0
    active = 0
    responses = {grid: json.dumps(meteo_data(grid)) for grid in (False, True)}
    page.on("pageerror", lambda error: errors.append(str(error)))

    delayed = asyncio.Event()
    release = asyncio.Event()
    async def intercept(route):
        nonlocal retries, active
        url = urlsplit(route.request.url)
        if url.hostname == "localhost" and url.path.startswith(PREFIX):
            path = ROOT / (url.path[len(PREFIX):] or "index.html")
            if path.parent == ROOT and path.is_file():
                return await route.fulfill(path=path)
        if url.hostname == "wxtech.weathernews.com":
            query = parse_qs(url.query)
            if query["start"] == ["20260601"]:
                body = "citycode,date,pollen\n13104,2026-06-01T03:00:00+09:00,0"
                return await route.fulfill(body=body, headers=CORS)
            if query["start"] == ["20260302"]:
                delayed.set()
                await release.wait()
                body = "citycode,date,pollen\n13104,2026-03-02T03:00:00+09:00,99"
                return await route.fulfill(body=body, headers=CORS)
            if query["start"] == ["20260301"]:
                body = "citycode,date,pollen\n13104,2026-03-01T03:00:00+09:00,12"
                return await route.fulfill(body=body, headers=CORS)
            return await route.fulfill(status=404, json={"errors":[{"message":"data does not exist"}]}, headers=CORS)
        if url.hostname == "www.jma.go.jp":
            if url.path.endswith("latest_time.txt"):
                return await route.fulfill(body=START.isoformat(), headers=CORS)
            return await route.fulfill(json=jma_data(url.path), headers=CORS)
        if url.hostname != "api.open-meteo.com" or url.path != "/v1/forecast":
            errors.append(f"Unexpected URL: {url}")
            return await route.abort()

        query = parse_qs(url.query)
        latitudes = query["latitude"][0].split(",")
        grid = len(latitudes) > 1
        if query.get("models") != [MODELS]:
            errors.append(f"Wrong models: {query.get('models')}")
        if active:
            errors.append("Overlapping Open-Meteo requests")
        calls.append((float(latitudes[len(latitudes)//2]), grid, time.monotonic()))
        active += 1
        # Keep the request in flight while concurrent UI work is dispatched.
        await asyncio.sleep(0.08)
        active -= 1
        if retries:
            retries -= 1
            return await route.fulfill(status=429, json={"reason": "Too many concurrent requests"}, headers=CORS)
        await route.fulfill(body=responses[grid], content_type="application/json", headers=CORS)

    async def ready():
        await expect(page.locator("#refresh")).to_be_enabled()
        await page.wait_for_function("soraStatus().every(r => !r.state.startsWith('取得中'))")
        await expect(page.locator("#sources, footer, a[href^=http]")).to_have_count(0)
        await expect(page.locator("#detail")).to_contain_text("21.5°")
        assert not errors, errors

    def sequence():
        return [(lat, grid) for lat, grid, _ in calls]

    await page.route("**/*", intercept)
    await page.clock.install(time=START + timedelta(hours=10))
    await page.add_init_script("localStorage.setItem('sora:cat', '3')")  # v3.2 mask selection
    await page.goto("http://localhost" + PREFIX)
    assert not errors, errors
    await expect(page.locator("#favorites")).to_contain_text("21.5")
    await ready()
    assert sequence() == [(HACHIOJI, False), (SHINJUKU, False)], calls

    # Force a 429 during refresh. Opening the forecast map must wait for the retry.
    calls.clear()
    retries = 1
    await page.locator("#refresh").click()
    await page.locator("#trackTab").click()
    await page.wait_for_function("soraStatus().some(r => r.state.startsWith('取得中'))")
    await expect(page.locator("#notice")).to_be_empty()
    await expect(page.locator("#amount")).to_contain_text("24.0 mm", timeout=10000)
    await ready()
    assert sequence() == [(HACHIOJI, False), (HACHIOJI, False), (HACHIOJI, True)], calls
    assert calls[1][2] - calls[0][2] >= 2
    await expect(page.locator("#notice")).to_be_empty()
    assert await page.evaluate("soraStatus().every(r => !r.error)")

    # Selecting another city from the search field starts both forecasts.
    calls.clear()
    await page.locator("#query").fill("立川市")
    await page.locator("#query").press("Enter")
    await expect(page.locator("#place")).to_have_text("立川市")
    await expect(page.locator("#amount")).to_contain_text("24.0 mm")
    await ready()
    assert sequence() == [(TACHIKAWA, False), (round(TACHIKAWA, 5), True)], calls

    # A timer refresh must use the same queue as interactive changes.
    await page.locator("#pressureTab").click()
    calls.clear()
    await page.clock.fast_forward(16 * 60 * 1000)
    await expect(page.locator("#timestamp")).to_contain_text("10:16")
    await ready()
    assert sequence() == [(TACHIKAWA, False), (HACHIOJI, False), (SHINJUKU, False)], calls
    await page.locator('#favorites [data-city="13104"]').click()
    await expect(page.locator("#place")).to_have_text("新宿区")
    await ready()
    assert len(calls) == 3, "Selecting a just-updated watchlist city should reuse its result"

    async def exhaust_backoff(failures):
        nonlocal retries
        retries = failures
        calls.clear()
        for attempt in range(4):
            async with page.expect_response(lambda r: "api.open-meteo.com" in r.url, timeout=5000) as pending:
                if attempt == 0:
                    await page.locator("#refresh").click()
                else:
                    await page.clock.fast_forward(14000)
            response = await pending.value
            assert response.status == (429 if attempt < failures else 200)
            await page.wait_for_load_state("networkidle")
            assert sequence() == [(SHINJUKU, False)] * (attempt + 1), calls
            if attempt < 3:
                await expect(page.locator("#notice")).to_be_empty()
                await page.wait_for_function(f"soraStatus().some(r => r.state.includes('再試行 {attempt + 1}/3'))")
                assert await page.evaluate("soraStatus().every(r => !r.error)")
        await ready()

    # Exhaust retries. Keep the earlier forecast visible, then recover on the third retry.
    await exhaust_backoff(4)
    await expect(page.locator("#notice")).to_contain_text("同時アクセスが集中")
    await expect(page.locator(".watchError")).to_contain_text("同時アクセスが集中")
    assert any("HTTP 429" in msg and "Too many concurrent requests" in msg and "https://" in msg for msg in logs)
    for raw in ["HTTP 429", "https://", "Too many concurrent requests"]:
        await expect(page.locator("body")).not_to_contain_text(raw)
    await expect(page.locator("#detail")).to_contain_text("保存値")
    await exhaust_backoff(3)
    await expect(page.locator(".watchError")).to_have_count(0)
    await expect(page.locator("#notice")).to_be_empty()
    assert await page.evaluate("soraStatus().every(r => !r.error)")
    await expect(page.locator("#detail")).not_to_contain_text("保存値")
    # A phone can switch views and inspect the archive without polling a new forecast.
    before = len(calls)
    for width in (320, 390, 430):
        await page.set_viewport_size({"width": width, "height": 844})
        await page.locator('#dock [data-page="pollen"]').click()
        await expect(page.locator("#pollen")).to_be_visible()
        await expect(page.locator("a[href^=http], #wxError, #sources")).to_have_count(0)
        await expect(page.locator("#credits")).to_be_hidden()
        await expect(page.locator(".pollenRanks .kitten")).to_have_count(5)
        await expect(page.locator("#wxResult")).to_contain_text("0 個/cm²")
        await expect(page.locator("#wxGate")).to_be_hidden()
        await expect(page.locator("#pollenValue")).to_be_hidden()
        await page.locator("#wxDay").fill("2026-03-03")
        await expect(page.locator("#wxResult")).to_contain_text("配信データはありません")
        assert any("HTTP 404" in msg and "wxtech.weathernews.com" in msg for msg in logs)
        await expect(page.locator("#pollen")).not_to_contain_text("HTTP 404")
        if width == 320:
            await page.locator("#wxDay").fill("2026-03-02")
            await asyncio.wait_for(delayed.wait(), 5)
        await page.locator("#wxDay").fill("2026-03-01")
        await expect(page.locator("#wxResult")).to_contain_text("12 個/cm²")
        if width == 320:
            release.set()
            await page.wait_for_timeout(300)
            await expect(page.locator("#wxResult")).to_contain_text("12 個/cm²")
        await expect(page.locator("#wxPlot .gap")).to_have_count(23)
        await page.locator("#wxToday").click()
        await expect(page.locator("#wxResult")).to_contain_text("0 個/cm²")
        await page.locator("#pollenArchive summary").click()
        await expect(page.locator("#pollenValue")).to_contain_text("過去")
        await expect(page.locator("#catOptions")).to_have_count(0)
        await expect(page.locator(".pollenRanks .kitten circle")).to_have_count(5)
        await expect(page.locator("#pollenValue .kitten circle")).to_have_count(1)
        await expect(page.locator("#pollen h2 circle")).to_have_count(0)
        await page.locator("#cedar").click()
        await expect(page.locator("#pollenValue")).to_contain_text("323.5")
        await page.locator("#cypress").click()
        await expect(page.locator("#pollenValue")).to_contain_text("495.1")
        await page.locator("#pollenDay").press("Home")
        await expect(page.locator("#pollenValue")).to_contain_text("記録なし")
        await page.locator("#peakPollen").click()
        assert await page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        await page.locator('#dock [data-page="weekly"]').click()
        await expect(page.locator("#weekly")).to_be_visible()
        await page.locator('#dock [data-page="pressure"]').click()
        await expect(page.locator("#forecast")).to_be_visible()
        await page.locator("#tomorrow").click()
        await page.locator("#nowButton").click()
        await expect(page.locator("#today")).to_have_class("on")
    assert len(calls) == before and not errors, errors
    print("PASS: phone tabs, dated pollen reports, console diagnostics, missing samples and return to current time")
    print("PASS: one five-model request per city, serialized watchlist, refresh, search, grid and timer")
    print("PASS: HTTP 429 backoff, recovery, terminal failure and retained forecast")


async def main():
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(executable_path=shutil.which("chromium"))
        try:
            page = await browser.new_page(service_workers="block", viewport={"width": 1440, "height": 900})
            await check(page)
        finally:
            await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
