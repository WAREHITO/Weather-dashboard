import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assessWarnings, presentation } from '../alerts.js'
import { decide, upcoming, segments } from '../decision.js'
import { addHours, moment, days } from '../weather.js'
const start = '2026-06-01T23:00'
const city = { areas: { 1320100: '八王子市' } }
const now = moment(start)
const inputs = () =>
  Array.from({ length: 7 }, (_, i) => ({
    dataTypeCode: 'VPWW' + (55 + i),
    reportDatetime: start + '+09:00',
    warning: { class20Items: [{ areaCode: '1320100', kinds: [{ status: '発表警報・注意報はなし' }] }] },
  }))
test('全対象照合時だけ「なし」を許し、部分欠測・時刻矛盾・確認期限切れでは提案しない', () => {
  const data = inputs()
  const record = assessWarnings(data, city, null, now)
  assert.equal(presentation(record, '', now).blocked, false)
  assert.equal(presentation(record, '', now + 600001).blocked, true)
  assert.equal(presentation(record, '', now - 1).blocked, true)
  assert.equal(presentation(record, '通信失敗', now).blocked, true)
  assert.equal(presentation(assessWarnings(data.slice(1), city, record, now), '', now).partial, true)
  assert.equal(presentation(assessWarnings(data, city, null, now - 90000), '', now).blocked, true)
})
test('警報を優先し、空の配列や未知コードで解除せず、解除と格下げを区別する', () => {
  const data = inputs()
  const rain = data[0].warning.class20Items[0],
    other = data[6].warning.class20Items[0]
  rain.kinds = [{ code: '03', status: '発表' }]
  other.kinds = [{ code: '14', status: '継続' }]
  const a = assessWarnings(data, city, null, now)
  assert.deepEqual(
    a.active.map((x) => x.rank),
    [2, 1],
  )
  for (const kinds of [[], [{ code: '99', status: '発表' }]]) {
    rain.kinds = kinds
    const b = assessWarnings(data, city, a, now)
    assert.equal(b.active[0].saved, true)
    assert.ok(b.missing.length)
  }
  rain.kinds = [{ code: '10', status: '警報から注意報' }]
  const c = assessWarnings(data, city, a, now)
  assert.deepEqual(
    c.active.map((x) => x.rank),
    [1, 1],
  )
  rain.kinds = [{ code: '10', status: '解除' }]
  const d = assessWarnings(data, city, c, now)
  assert.deepEqual(
    d.active.map((x) => x.code),
    ['14'],
  )
  assert.equal(assessWarnings(data, city, d, now).history.length, 1)
})
test('広域の特別警報・危険警報を優先。古い電文の再取得で発表を消さない', () => {
  const area = { areas: { 1320100: '市北部', 1320101: '市南部' } }
  const data = inputs()
  for (const r of data)
    r.warning.class20Items.push({ areaCode: '1320101', kinds: [{ status: '発表警報・注意報はなし' }] })
  data[0].warning.class20Items[0].kinds = [{ code: '43', status: '発表' }]
  data[1].warning.class20Items[1].kinds = [{ code: '39', status: '発表' }]
  const a = assessWarnings(data, area, null, now)
  assert.deepEqual(
    a.active.map((x) => x.rank),
    [4, 3],
  )
  const older = inputs()
  older[0].reportDatetime = '2026-06-01T22:59+09:00'
  const b = assessWarnings(older, area, a, now)
  assert.deepEqual(
    b.active.map((x) => x.rank),
    [4, 3],
  )
  assert.ok(b.active.every((x) => x.saved))
})
test('降水の２区間・境界の丸め・少数系列・雪・実況矛盾', () => {
  const a = { time: start, prob: 10, probCount: 3 }
  const b = { ...a, time: addHours(start, 1), prob: 49.5 }
  assert.deepEqual(decide([a, b]), ['傘を持って出よう', '0–1時の降水確率 50%'])
  assert.match(decide([a, { ...b, prob: 29.5 }])[0], /折りたたみ/)
  assert.match(decide([a, { ...b, probCount: 2 }])[0], /保留/)
  assert.match(decide([a, { ...b, code: 71 }])[0], /雪/)
  assert.match(decide([a, a], true)[0], /差/)
  const row = days({ hours: [a, b], solar: {} }, start.slice(0, 10))[0].rows[23]
  assert.equal(row.prob, b.prob)
  assert.equal(row.time, a.time)
})
test('翌日開始・途中欠測・連続区間の統合', () => {
  const rows = [0, 2, 4, 4].map((level, i) => ({ time: addHours(start, i), level }))
  assert.deepEqual(upcoming(rows, now), ['明日 1時から気圧 警戒', 'あと2時間'])
  rows[1].level = null
  assert.equal(upcoming(rows, now)[1], '開始不明')
  assert.deepEqual(
    segments(rows).map((g) => g.end - g.start),
    [1, 1, 2],
  )
})
