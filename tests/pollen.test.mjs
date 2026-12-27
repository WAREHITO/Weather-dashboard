import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ranks, pollenRank, kitten, peakDay } from '../pollen.js'

test('学会基準の境界値、欠測、5つの表情を確認', () => {
  assert.deepEqual(
    ranks.map((r) => r[1]),
    ['少ない', 'やや多い', '多い', '非常に多い', '極めて多い'],
  )
  assert.deepEqual(
    [0, 9.99, 10, 29.99, 30, 49.99, 50, 99.99, 100, 201].map(pollenRank),
    [0, 0, 1, 1, 2, 2, 3, 3, 4, 4],
  )
  for (const invalid of [null, undefined, -1, NaN, Infinity, '0']) assert.equal(pollenRank(invalid), null)
  assert.equal(new Set(ranks.map((_, i) => kitten(i))).size, 5)
  assert.equal(peakDay([null, null]), -1)
  assert.equal(peakDay([null, 0, 0]), 1)
})
test('環境省による28観測地点、千代田区の実測値と飛散総数', () => {
  const data = JSON.parse(readFileSync(new URL('../pollen-2026.json', import.meta.url)))
  assert.equal(new Set(data.map((r) => r.id)).size, 28)
  for (const r of data)
    for (const values of [r.cedar, r.cypress]) {
      assert.equal(values.length, 151)
      assert.ok(values.every((v) => v === null || pollenRank(v) !== null))
    }
  const { cedar, cypress } = data.find((r) => r.id === '13101')
  assert.equal(peakDay(cedar), 77)
  assert.equal(cedar[77], 323.5)
  assert.equal(cypress[86], 495.1)
  assert.equal(cedar[0], null)
  assert.equal(cedar.reduce((n, v) => n + (v ?? 0), 0).toFixed(1), '3513.9')
  assert.equal(cypress.reduce((n, v) => n + (v ?? 0), 0).toFixed(1), '1776.2')
})

import { parseHourly, expectedOpening } from '../pollen-hourly.js'

test('花粉の時間別CSVは欠測とゼロを区別し、別地点・別日・重複・異常値を拒否する', () => {
  const line = '13201,2026-03-01T01:00:00+09:00,0'
  const parse = (body) => parseHourly('\uFEFFcitycode,date,pollen\r\n' + body + '\r\n', '13201', '2026-03-01')
  const hourly = parse(line + '\n13201,2026-03-01T02:00:00+09:00,-9999\n13201,2026-03-01T03:00:00+09:00,8')
  assert.equal(hourly.length, 24)
  assert.deepEqual(hourly.slice(0, 4), [null, 0, null, 8])
  for (const invalid of [
    line.replace('13201', '13104'),
    line.replace('03-01', '03-02'),
    line + '\n' + line,
    line + 'bad',
    line.replace('T01', 'T24'),
  ])
    assert.throws(() => parse(invalid))
})
test('5段階のシャム猫は各ランクの色と固有の数字を表示する', () => {
  const digits = ranks.map((rank, level) => {
    const svg = kitten(level)
    assert.ok(svg.includes('<circle') && svg.includes(`fill="${rank[3]}"`))
    return svg.match(/<path d="([^"]+)"[^>]*stroke-width="4.3"/)[1]
  })
  assert.equal(new Set(digits).size, 5)
})

test('花粉の解禁目安は年をまたぎ、配信期間中の一時欠測を翌年扱いしない', () => {
  for (const day of ['2026-08-13', '2026-12-27', '2027-01-01', '2027-01-23'])
    assert.equal(expectedOpening(day), '2027年1月23日')
  for (const day of ['2027-01-24', '2027-03-19', '2027-08-12']) assert.equal(expectedOpening(day), null)
  assert.equal(expectedOpening('2027-12-31'), '2028年1月23日')
})
