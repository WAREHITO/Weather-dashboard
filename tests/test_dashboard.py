"""Dashboard regression with simulated JMA bulletins. No live traffic."""
import os
from playwright.sync_api import expect, sync_playwright
from test_browser import START, ROOT, PREFIX, CORS, timedelta, shutil, urlsplit, parse_qs, meteo_data, jma_data


def check(browser):
    page = browser.new_page(viewport={"width":390,"height":844},has_touch=True,service_workers="block")
    page.clock.install(time=START+timedelta(hours=10))
    page.set_default_timeout(4500)
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    warning=False
    def intercept(route):
        url=urlsplit(route.request.url)
        if url.hostname=="localhost" and url.path.startswith(PREFIX):
            return route.fulfill(path=ROOT/(url.path[len(PREFIX):] or "index.html"))
        if url.hostname=="www.jma.go.jp":
            if "warning/" in url.path:
                data=[]
                for i in range(55,62):
                    kinds=[{"status":"発表警報・注意報はなし"}]
                    if warning and i==55:
                        kinds=[{"code":"03","status":"発表"}]
                    items=[{"areaCode":"1320100","kinds":kinds}]
                    data.append({"dataTypeCode":f"VPWW{i}","reportDatetime":START.isoformat(),"warning":{"class20Items":items}})
                return route.fulfill(json=data,headers=CORS)
            if "jmatile" in url.path:
                if "targetTimes" in url.path:
                    return route.fulfill(json=[dict(basetime="20260601010000",validtime="2026060101"+m+"00",elements=["hrpns"]) for m in ("00","05","10")],headers=CORS)
                return route.fulfill(body=tile,content_type="image/png",headers=CORS)
            if url.path.endswith("latest_time.txt"):
                return route.fulfill(body=START.isoformat(),headers=CORS)
            return route.fulfill(json=jma_data(url.path),headers=CORS)
        if url.hostname=="api.open-meteo.com":
            grid="," in parse_qs(url.query)["latitude"][0]
            d=meteo_data(grid)
            if not grid:
                for k,v in d["hourly"].items():
                    if k.startswith("pressure_msl"):
                        v[:24]=[1015]*24
                        v[24:48]=[1015,1015.4,1015.9,1016,1016.4,1017,1017.5,1018,1018.3,1018.2,1017.8,1017.3,1016.8,1016.1,1015.2,1013.8,1012.5,1011.5,1009.6,1007.5,1006.3,1005.8,1006.5,1007.6]
                    if k.startswith("precipitation_probability"):v[35]=80
            return route.fulfill(json=d,headers=CORS)
        return route.abort()
    from base64 import b64decode
    tile=b64decode(page.evaluate("""Object.assign(document.createElement('canvas'),
        {width:256,height:256}).toDataURL().split(',')[1]"""))
    page.route("http*://**/*",intercept)
    page.goto("http://localhost"+PREFIX)
    loc=page.locator
    def shot(name):
        page.wait_for_timeout(160)
        if out:=os.getenv('CAPTURE'):
            page.screenshot(path=out+'/'+name+'.png')
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"),name
    expect(loc('#bulletin')).to_contain_text("なし")
    expect(loc('.action')).to_contain_text("10–11時の降水確率 80%")
    expect(loc('#pressureNow')).to_contain_text("12時から気圧 警戒")
    expect(loc('#station')).to_contain_text('テスト地点')
    assert loc('.band').count()==loc('.band .charm').count()
    for w in [390,320,430,1440,390]:
        page.set_viewport_size({"width":w,"height":920 if w>900 else 844})
        shot('m'+str(w))
    page.click('#dock [data-page=weekly]')
    expect(loc('.weekList summary')).to_have_count(7)
    expect(loc('#overview')).to_be_hidden()
    loc('.weekList summary').first.click()
    expect(loc('.weekBody').first).to_contain_text("警戒")
    shot("week")
    page.click('#dock [data-page=radar]')
    for button,slider in [('#rPlay','#rSlider'),('#play','#slider')]:
        if button=='#play':page.click('#trackTab')
        expect(loc(button)).to_be_enabled()
        shot(button[1:])
        if button=="#rPlay": expect(loc("#rErrors")).to_be_hidden()
        page.click(button)
        expect(loc(button)).to_contain_text("停止")
        for warning in (True,False):
            page.click('#bulletin')
            page.click('#retryAlerts')
            expect(loc('#bulletin')).to_contain_text("レベル３大雨警報" if warning else "なし")
            page.click('#dismissReports')
            if warning:
                expect(loc(button)).to_be_disabled()
                expect(loc(slider)).to_be_enabled()
                expect(loc('.action')).to_have_count(0)
                shot(button[1:]+'Warning')
            else:expect(loc(button)).to_be_enabled()
            expect(loc(button)).to_contain_text("再生")
            before=loc(slider).input_value()
            page.wait_for_timeout(1650)
            assert before==loc(slider).input_value()
    page.click('#dock [data-page=pressure]')
    page.click('#prefs')
    page.select_option('#scheme','light')
    page.click('#credits form button')
    shot('light')
    assert not errors,errors
    print("PASS: dashboard, weekly, pressure, JMA priority, stop and no automatic resume on both views")


if __name__=="__main__":
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=shutil.which("chromium"))
        check(b)
        b.close()
