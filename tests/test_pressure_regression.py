"""Fourteen pressure display regressions in the real app, with no live traffic.

Run: python tests/test_pressure_regression.py
Requires Python Playwright and Chromium, like test_dashboard.py.
Only the routed app response receives a fixture hook. Production files expose no hook.
The hook supplies classified hourly rows to the real cache; overview/chart, DOM, events,
freshness checks and warning presentation are unmodified. I01 in next-pressure.test.mjs
separately covers raw pressure -> classification -> nextPressure.
"""
import shutil
import unittest
from datetime import timedelta
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from test_browser import ROOT, PREFIX, CORS, START, meteo_data, jma_data


FIXTURE_HOOK = """
window.__pressureFixture = ({transitions = [], missing = [], incomplete = [], state = 'fresh'} = {}) => {
  const origin = now()
  const midnight = origin.slice(0, 10) + 'T00:00'
  const currentHour = Number(origin.slice(11, 13))
  const hours = Array.from({length: 216}, (_, i) => {
    const h = i - 24 - currentHour
    let level = 0
    for (const [offset, next] of transitions) if (h >= offset) level = next
    return {time: addHours(midnight, i - 24), level: missing.includes(h) ? null : level,
      incomplete: incomplete.includes(h), pressure: 1000, change: 0,
      temp: 20, rh: 50, speed: 2, direction: 90, rain: 0, prob: 0, probCount: 3,
      rainSources: 5, rainVotes: 0, code: 1, uv: 1, dew: 10, sun: 1800}
  })
  forecasts.set(city.id, {hours, solar: {}, models: [],
    at: Date.now() - (state === 'expired' ? 3600001 : 0)})
  if (state === 'saved') fresh.delete(city.id)
  else fresh.add(city.id)
  activeDay = 0
  panel = 'pressure'
  document.body.dataset.view = 'pressure'
  resetSelection()
  render()
}
"""


class PressureDisplayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(executable_path=shutil.which('chromium'))

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()

    def setUp(self):
        self.context = self.browser.new_context(viewport={'width': 1440, 'height': 1000}, service_workers='block')
        self.page = self.context.new_page()
        self.page.set_default_timeout(5000)
        self.time = START + timedelta(hours=10)
        self.page.clock.install(time=self.time)
        self.errors = []
        self.unexpected = []
        self.warning = False
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.page.route('http*://**/*', self.intercept)
        self.page.goto('http://localhost' + PREFIX)
        expect(self.page.locator('#place')).to_have_text('八王子市')
        self.page.wait_for_function("soraStatus().length && soraStatus().every(r => !r.state.startsWith('取得中'))")
        expect(self.page.locator('#bulletin')).to_contain_text('なし')
        expect(self.page.locator('#refresh')).to_be_enabled()

    def tearDown(self):
        try:
            self.assertEqual(self.errors, [], 'Browser exceptions')
            self.assertEqual(self.unexpected, [], 'Unmocked requests')
        finally:
            self.context.close()

    def intercept(self, route):
        url = urlsplit(route.request.url)
        if url.hostname == 'localhost' and url.path.startswith(PREFIX):
            path = ROOT / (url.path[len(PREFIX):] or 'index.html')
            if path.is_file() and path.parent == ROOT:
                if path.name == 'app.js':
                    return route.fulfill(body=path.read_text() + FIXTURE_HOOK, content_type='text/javascript')
                return route.fulfill(path=path)
        if url.hostname == 'api.open-meteo.com':
            return route.fulfill(json=meteo_data(False), headers=CORS)
        if url.hostname == 'wxtech.weathernews.com':
            return route.fulfill(status=404, json={'errors': [{'message': 'data does not exist'}]}, headers=CORS)
        if url.hostname == 'www.jma.go.jp':
            if 'warning/' in url.path:
                data = []
                for i in range(55, 62):
                    kinds = [{'code': '03', 'status': '発表'}] if self.warning and i == 55 else [{'status': '発表警報・注意報はなし'}]
                    data.append({'dataTypeCode': f'VPWW{i}', 'reportDatetime': self.time.isoformat(),
                                 'warning': {'class20Items': [{'areaCode': '1320100', 'kinds': kinds}]}})
                return route.fulfill(json=data, headers=CORS)
            if url.path.endswith('latest_time.txt'):
                return route.fulfill(body=self.time.isoformat(), headers=CORS)
            return route.fulfill(json=jma_data(url.path), headers=CORS)
        self.unexpected.append(route.request.url)
        return route.abort()

    def fixture(self, transitions=(), *, time=None, **kwargs):
        if time is not None:
            self.time = time
            self.page.clock.set_fixed_time(time)
        self.page.evaluate('(data) => window.__pressureFixture(data)', {'transitions': transitions, **kwargs})

    def note(self, text):
        expect(self.page.locator('#pressureNow .nextEvent small')).to_have_text(text)

    def title(self, text):
        expect(self.page.locator('#pressureNow .nextEvent > b')).to_have_text(text)

    def starts(self, hours):
        self.assertEqual(self.page.locator('.onset').evaluate_all('(xs) => xs.map(x => Number(x.dataset.start))'), hours)

    def test_UI01_reworsening(self):
        self.fixture([[0, 2], [1, 0], [2, 2]])
        self.note('今日 12時から気圧 やや注意')
        self.title('24時間以内の気圧 警戒なし')

    def test_UI02_warning_at_24_has_priority(self):
        self.fixture([[2, 2], [24, 4]])
        self.title('明日 10時から気圧 警戒')
        self.note('あと24時間')

    def test_UI03_warning_at_25_uses_supplement(self):
        self.fixture([[25, 4]])
        self.title('24時間以内の気圧 警戒なし')
        self.note('明日 11時から気圧 警戒')

    def test_UI04_48_included_49_excluded(self):
        for offset, text in [(48, '6/3 10時から気圧 やや注意'), (49, '')]:
            with self.subTest(offset=offset):
                self.fixture([[offset, 2]])
                self.note(text)

    def test_UI05_incomplete_within_24_suppresses_supplement(self):
        self.fixture([[2, 2]], incomplete=[20])
        self.note('')
        self.title('気圧 警戒の開始は不明')

    def test_UI06_incomplete_after_event_does_not_erase_it(self):
        self.fixture([[26, 2]], incomplete=[30])
        self.note('明日 12時から気圧 やや注意')

    def test_UI07_gap_before_event_stops_search(self):
        self.fixture([[30, 2]], missing=[26])
        self.note('')

    def test_UI08_current_warning_hides_next_event(self):
        self.fixture([[0, 4], [1, 0], [2, 2]])
        expect(self.page.locator('#pressureNow .pressureSummary')).to_contain_text('警戒')
        expect(self.page.locator('#pressureNow .nextEvent')).to_have_count(0)

    def test_UI09_saved_expired_and_selected_times(self):
        # The hour select is a mobile control; desktop uses the chart instead.
        self.page.set_viewport_size({'width': 390, 'height': 844})
        expect(self.page.locator('#pickHour')).to_be_visible()
        for state in ['saved', 'expired']:
            with self.subTest(state=state):
                self.fixture([[0, 2], [1, 0], [2, 2]], state=state)
                self.note('')
                expect(self.page.locator('#glance')).to_be_hidden()
        self.fixture([[0, 2], [1, 0], [2, 2]])
        self.note('今日 12時から気圧 やや注意')
        for hour in ['9', '11']:
            with self.subTest(selected_hour=hour):
                self.page.select_option('#pickHour', hour)
                self.title('この日の気圧 警戒なし')
                self.note('')
        self.page.select_option('#pickHour', '10')
        self.note('今日 12時から気圧 やや注意')

    def test_UI10_midnight_continuation_not_start(self):
        self.fixture([[-24, 2], [2, 3]], time=START + timedelta(hours=23))
        self.note('明日 1時から気圧 注意')
        self.page.click('#tomorrow')
        self.starts([1])
        expect(self.page.locator('.onset[data-start="1"]')).to_contain_text('注意')

    def test_UI11_midnight_start_and_reworsening(self):
        for transitions, expected, hours in [
            ([[1, 2]], '明日 0時から気圧 やや注意', [0]),
            ([[-24, 2], [1, 0], [2, 2]], '明日 1時から気圧 やや注意', [0, 1]),
        ]:
            with self.subTest(expected=expected):
                self.fixture(transitions, time=START + timedelta(hours=23))
                self.note(expected)
                self.page.click('#tomorrow')
                self.starts(hours)
                expect(self.page.locator(f'.onset[data-start="{hours[-1]}"]')).to_contain_text('やや注意')

    def test_UI12_missing_or_incomplete_midnight_has_no_start(self):
        for kind in ['missing', 'incomplete']:
            for offset in [0, 1]:
                with self.subTest(kind=kind, offset=offset):
                    self.fixture([[1, 2]], time=START + timedelta(hours=23), **{kind: [offset]})
                    self.note('一部欠測' if offset == 0 else '')
                    self.page.click('#tomorrow')
                    expect(self.page.locator('.onset[data-start="0"]')).to_have_count(0)
                    expect(self.page.locator('.onset')).to_have_count(0)

    def test_UI13_first_of_multiple_changes_and_all_chart_boundaries(self):
        self.fixture([[-24, 2], [1, 0], [2, 2], [3, 3], [4, 2], [5, 3]])
        self.note('今日 12時から気圧 やや注意')
        self.starts([11, 12, 13, 14, 15])
        for hour, label in [(11, '通常'), (12, 'やや注意'), (13, '注意'), (14, 'やや注意'), (15, '注意')]:
            expect(self.page.locator(f'.onset[data-start="{hour}"]')).to_contain_text(label)

    def test_UI14_official_warning_blocks_emphasis_then_restores_it(self):
        # Actual warning responses, not a direct body-class toggle.
        self.fixture([[2, 4]])
        self.title('12時から気圧 警戒')
        expect(self.page.locator('#pressureNow')).to_have_class('strongChange')
        for warning in [True, False]:
            self.warning = warning
            self.page.click('#bulletin')
            self.page.click('#retryAlerts')
            expect(self.page.locator('#bulletin')).to_contain_text('レベル３大雨警報' if warning else 'なし')
            self.page.click('#dismissReports')
            expect(self.page.locator('#pressureNow')).to_have_class('' if warning else 'strongChange')
            self.title('12時から気圧 警戒')
            if warning:
                # Blocked affects emphasis, not the supplement's display conditions.
                self.fixture([[0, 2], [1, 0], [2, 2]])
                self.note('今日 12時から気圧 やや注意')
                self.fixture([[2, 4]])


if __name__ == '__main__':
    unittest.main(verbosity=2)
