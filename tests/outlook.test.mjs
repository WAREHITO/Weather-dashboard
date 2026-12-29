import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayPressure, nightAt, windows, summaryText, trend } from '../outlook.js'
import { focusHour } from '../chart.js'

const rows = () =>
  Array.from({ length: 24 }, (_, i) => ({
    time: '2026-06-02T' + String(i).padStart(2, '0') + ':00',
    rain: 0,
    prob: 0,
    code: 1,
    temp: 12,
    level: 0,
  }))
test('上部とチャートの初期値は当日なら現在、翌日は朝9時', () => {
  const day = { rows: rows(), rise: '2026-06-02T04:40', set: '2026-06-02T18:50' }
  assert.equal(focusHour(day, day.rows[21].time), 21)
  assert.equal(focusHour(day, '2026-06-01T21:00'), 9)
  assert.equal(nightAt(day, day.rows[21]), true)
  assert.equal(nightAt(day, day.rows[9]), false)
})
test('日内の警戒と日またぎの継続を区別する', () => {
  const a = rows()
  a[0].level = 4
  assert.match(dayPressure({ rows: a, previousHour: { level: 4 } })[0], /継続/)
  assert.equal(dayPressure({ rows: a })[1], '開始不明')
  a[0].level = 0
  a[14].level = 4
  assert.match(dayPressure({ rows: a })[0], /^14時から/)
})
test('連続した降水は天気コードが変わっても分けず、23時台を24時で閉じる', () => {
  const a = rows()
  a[18].rain = 0.1
  Object.assign(a[19], { rain: 1, code: 61 })
  Object.assign(a[23], { rain: 1, code: 71 })
  assert.deepEqual(windows(a), [
    { kind: '雨', start: 18, end: 20 },
    { kind: '雪', start: 23, end: 24 },
  ])
  assert.equal(summaryText(a), '雨 18–20時 ほか1回')
  a[18].code = 71
  assert.equal(windows(a)[0].kind, '雨・雪')
})
test('確率と雨量を混同せず、欠測時に雨なしと断定しない', () => {
  const a = rows()
  assert.match(summaryText(a), /未満/)
  a[14].prob = 55
  assert.equal(summaryText(a), '14時台に降水の可能性')
  a[12].rain = null
  assert.match(summaryText(a), /不明/)
  a[16].rain = 1
  assert.match(summaryText(a), /\*$/)
})
test('気温線は欠測で途切れ、全欠測なら線を描かない', () => {
  const a = rows()
  a[11].temp = null
  assert.equal(trend(a, [12, 12]).match(/M\d/g).length, 2)
  assert.equal(
    trend(
      a.map(() => ({ temp: null })),
      [0, 0],
    ),
    '—',
  )
})
