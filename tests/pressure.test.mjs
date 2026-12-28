import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addHours, combine, days } from '../weather.js'
import { applyPressure, statuses, charm, pressureSummary } from '../pressure.js'

function sample(past = 1000, future = 1000) {
  const window = Array.from({ length: 13 }, () => ({ pressure: 1000, level: 3 }))
  window[0].pressure = past
  window[12].pressure = future
  return applyPressure(window)[6]
}
test('前後6時間の最大変化を時間順に比較し、通常と上昇注意と3段階の低下を区別', () => {
  assert.deepEqual(
    statuses.map((s) => s.name),
    ['通常', '上昇注意', 'やや注意', '注意', '警戒'],
  )
  assert.equal(sample().level, 0)
  assert.equal(sample(1001.94, 1001.94).level, 0)
  assert.equal(sample(1001.95, 1001.95).level, 2)
  assert.equal(sample(998).level, 1)
  assert.equal(sample(1000, 1008).level, 1)
  assert.equal(sample(1002).level, 2)
  assert.equal(sample(1000, 996).level, 3)
  assert.equal(sample(1006).level, 4)
  assert.equal(sample(1000, 993).change, 7)
  assert.equal(sample().incomplete, false)
})
test('上昇と低下が同じ変化幅なら低下を優先する。7時間前の外れ値は除外', () => {
  assert.equal(sample(994, 994).level, 4)
  assert.equal(sample(1006, 1006).level, 4)
  const hours = Array.from({ length: 15 }, () => ({ pressure: 1000 }))
  hours[0].pressure = 1030
  hours[14].pressure = 990
  assert.equal(applyPressure(hours)[7].level, 0)
})
test('欠測は通常扱いせず、時刻が一部のみそろう場合は目印を付ける', () => {
  assert.equal(sample(null).incomplete, true)
  assert.equal(sample(null, 996).level, 3)
  const rows = applyPressure([{ pressure: 1000 }, { pressure: null }])
  for (const r of rows) {
    assert.equal(r.change, null)
    assert.equal(r.level, null)
    assert.equal(r.incomplete, true)
  }
  assert.equal(charm(null), '')
  assert.match(pressureSummary(null), /判定できません/)
})
test('5種類のイラスト、気圧ラベルと矢印を表示し、助言を含めない', () => {
  assert.equal(new Set(statuses.map((_, i) => charm(i))).size, 5)
  for (const [i, s] of statuses.entries()) {
    assert.ok(pressureSummary(i).includes(s.name))
    assert.ok(pressureSummary(i).includes('気圧 ' + s.arrow))
    assert.equal('advice' in s, false)
    assert.doesNotMatch(pressureSummary(i), /休憩|頭痛|体調|ペース/)
    assert.ok(pressureSummary(i).includes(charm(i)))
  }
})
test('日をまたぐ急低下と上昇の両方がある日は週間予報で強い方を採用', () => {
  const date = '2026-03-10'
  const hours = {}
  for (let i = -24; i < 192; i++) {
    hours[addHours(date + 'T00:00', i)] = { pressure: i < 0 ? 1007 : i < 14 ? 1000 : 1003 }
  }
  const [first, second] = days(combine({ gfs_seamless: { hours } }, date), date)
  assert.equal(first.rows[0].level, 4)
  assert.equal(first.rows[14].level, 1)
  assert.equal(first.level, 4)
  assert.equal(second.level, 0)
})
test('G02は3時間で4 hPa低下なら注意、24時間で12 hPaの一様低下ならやや注意', () => {
  const rows = Array.from({ length: 25 }, (_, i) => ({ pressure: 1018 - i * 0.5 }))
  assert.equal(applyPressure(rows)[12].level, 2)
  rows.forEach((r) => (r.pressure = 1010))
  rows[15].pressure = 1006
  assert.equal(applyPressure(rows)[12].level, 3)
  rows[18].pressure = 1004
  assert.equal(applyPressure(rows)[12].level, 4)
})
