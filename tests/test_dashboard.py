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
        if url.hostname=="wxtech.weathernews.com":
            return route.fulfill(status=404,json={"errors":[{"message":"data does not exist"}]},headers=CORS)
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
                return route.fulfill(body=wet_tile if "/20260601010500/surf/" in url.path else tile,content_type="image/png",headers=CORS)
            if url.path.endswith("latest_time.txt"):
                return route.fulfill(body=START.isoformat(),headers=CORS)
            return route.fulfill(json=jma_data(url.path),headers=CORS)
        if url.hostname=="api.open-meteo.com":
            grid="," in parse_qs(url.query)["latitude"][0]
            d=meteo_data(grid)
            if grid:
                for name,values in d[0]['hourly'].items():
                    if name.startswith(('rain_','precipitation_')):
                        values[:]=[0.0]*len(values)
            if not grid:
                for k,v in d["hourly"].items():
                    if k.startswith("pressure_msl"):
                        v[:24]=[1015]*24
                        v[24:48]=[1015,1015.4,1015.9,1016,1016.4,1017,1017.5,1018,1018.3,1018.2,1017.8,1017.3,1016.8,1016.1,1015.2,1013.8,1012.5,1011.5,1009.6,1007.5,1006.3,1005.8,1006.5,1007.6]
                    if k.startswith("temperature_2m"):v[57:59]=[8,9]
                    if k.startswith("weather_code"):v[57:59]=[61,61]
                    if k.startswith("precipitation_probability"):v[35]=v[58]=80
                    elif k.startswith("precipitation_"):
                        v[49:73]=[0]*24
                        v[58:60]=[1.5,1.2]
            return route.fulfill(json=d,headers=CORS)
        return route.abort()
    from base64 import b64decode
    tile=b64decode(page.evaluate("""Object.assign(document.createElement('canvas'),
        {width:256,height:256}).toDataURL().split(',')[1]"""))
    wet_tile=b64decode(page.evaluate("""()=>{
      const c=document.createElement('canvas')
      c.width=c.height=256
      const ctx=c.getContext('2d')
      ctx.fillStyle='#218cff'
      ctx.fillRect(0,0,256,256)
      return c.toDataURL().split(',')[1]
    }"""))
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
    expect(loc('.conditions strong')).to_have_text("21.5°")
    page.click('#tomorrow')
    expect(loc('.when')).to_have_text("明日 9時の予報")
    expect(loc('#date')).to_contain_text('6/2')
    expect(loc('.conditions strong')).to_have_text("8.0°")
    expect(loc('.conditions')).to_contain_text("雨")
    expect(loc('.action')).to_contain_text("9–10時の降水確率 80%")
    expect(loc('#pressureNow')).to_contain_text("明日 9時")
    expect(loc('#quote')).to_contain_text("09:00")
    page.click('#later')
    expect(loc('.when')).to_have_text("明日 10時の予報")
    expect(loc('.conditions strong')).to_have_text("9.0°")
    page.select_option('#pickHour','9')
    expect(loc('.conditions strong')).to_have_text("8.0°")
    expect(loc('#glance')).to_contain_text('服装')
    expect(loc('#glance')).to_contain_text('雨の予報')
    expect(loc('.wTrend').first).to_be_attached()
    page.click('[data-layer=pressure]')
    page.click('[data-layer=rain]')
    expect(loc('[data-layer=temp]')).to_be_disabled()
    expect(loc('.series.temp')).to_be_visible()
    expect(loc('.series.rain')).to_be_hidden()
    assert page.evaluate("JSON.parse(localStorage.getItem('sora:layers'))")==['pressure','rain']
    page.click('[data-layer=pressure]')
    page.click('[data-layer=rain]')
    page.click('#today')
    expect(loc('.when')).to_have_text("現在の予報")
    expect(loc('.conditions strong')).to_have_text("21.5°")
    expect(loc('.hourStep')).to_have_count(168)
    expect(loc('.rainWindow').nth(1)).to_contain_text("雨 9–11時")
    for w in [390,320,430,1440,390]:
        page.set_viewport_size({"width":w,"height":920 if w>900 else 844})
        shot('m'+str(w))
    # Exact widths from the field report, plus consecutive single-hour changes.
    page.evaluate("""async () => {
      const {chart}=await import(document.querySelector('script[type=module]').src.replace('app.js','chart.js'))
      const rows=Array.from({length:24},(_,h)=>({time:'2026-06-01T'+String(h).padStart(2,'0')+':00',
        pressure:1010+h/5,code:1,level:h<14?2:h===14?1:h===15?4:h===16?3:h<19?0:h<23?1:0}))
      chart({date:'2026-06-01',rows,previousHour:{level:2}},rows[10].time,()=>{})
    }""")
    expect(loc('.onset')).to_have_count(6)
    for h in (14,15,16,17,19,23):
        band=loc(f'.band[data-start="{h}"]')
        expect(band.locator('small')).to_have_text(f"{h}時〜")
        expect(band.locator('.charm')).to_have_count(1)
        assert band.evaluate("""b=>{
           const line=document.querySelector('.onset[data-start="'+b.dataset.start+'"]')
           return Math.abs(b.getBoundingClientRect().left-line.getBoundingClientRect().left)<1 &&
             b.scrollWidth<=b.clientWidth+1 && line.scrollWidth<=line.clientWidth+1 &&
             line.querySelector('b').offsetHeight<=parseFloat(getComputedStyle(line).getPropertyValue('--onset-top'))
        }"""),h
    if out:=os.getenv('CAPTURE'):
        loc('#scroll').evaluate('e=>e.scrollLeft=e.scrollWidth')
        loc('#scroll').screenshot(path=out+'/last-hour.png')
    page.click('#dock [data-page=weekly]')
    expect(loc('.weekList summary')).to_have_count(7)
    expect(loc('#overview')).to_be_hidden()
    expect(loc('.seven button')).to_have_count(7)
    page.click('[data-week="1"]')
    wet=loc('.hourStrip').nth(1).locator('.hourStep').nth(9)
    expect(wet).to_be_in_viewport(ratio=0.9)
    expect(wet).to_contain_text('1.5')
    loc('.weekList summary').nth(1).click()
    loc('.weekList summary').first.click()
    expect(loc('.weekBody').first).to_contain_text("警戒")
    shot("week")
    page.click('#dock [data-page=radar]')
    expect(loc('#arrivalText')).to_contain_text('10:05頃に降水域')
    page.click('#jumpEcho')
    expect(loc('#rSlider')).to_have_value('1')
    page.click('#rNow')
    for button,slider in [('#rPlay','#rSlider'),('#play','#slider')]:
        if button=='#play':page.click('#trackTab')
        expect(loc(button)).to_be_enabled()
        if button=='#play':
            assert loc('.bars button').evaluate_all('''buttons=>buttons.length===25 &&
              buttons.every(b=>b.firstElementChild.getBoundingClientRect().height===0 &&
              getComputedStyle(b).backgroundColor==='rgba(0, 0, 0, 0)')''')
            page.click('#tNext')
            expect(loc('.bars [aria-pressed=true]')).to_have_attribute('data-hour','1')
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
