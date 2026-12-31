import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextPressure } from '../glance.js'
import { addHours } from '../weather.js'
import { applyPressure } from '../pressure.js'

// Audit case IDs are stable so the release report can map each requirement to a test.
const today = '2026-12-29'
const start = today + 'T10:00'
const rows = (levels, origin = start) =>
  levels.map((level, h) => ({ time: addHours(origin, h), level, incomplete: false }))
const event = (hour, name = 'やや注意') => `今日 ${hour}時から気圧 ${name}`
const cases = []
const add = (id, label, input, expected, day = today) => cases.push({ id, label, input, expected, day })
add('R01', '起点と同じ段階への再悪化', rows([2, 0, 2]), event(12))
add('R02', '注意まで戻る再悪化', rows([3, 2, 3]), event(12, '注意'))
add('R03', '起点より弱い再悪化', rows([3, 0, 2]), event(12))
add('R04', '上昇注意を挟む再悪化', rows([2, 1, 2]), event(12))
add('R05', '後の強化より先の再悪化を優先', rows([2, 0, 2, 3]), event(12))
add('R06', '警戒から改善後の再悪化・関数単体', rows([4, 0, 2]), event(12))
add('S01', '単純な低下区分入り', rows([0, 2]), event(11))
add('S02', '上昇側から低下側へ', rows([1, 2]), event(11))
add('S03', '単調な強化は最初だけ', rows([0, 2, 3, 4]), event(11))
add('S04', '継続後に強化', rows([2, 2, 3, 4]), event(12, '注意'))
add('S05', '同段階の継続', rows([2, 2, 2]), '')
add('S06', '改善だけ', rows([3, 2, 0]), '')
add('S07', '上昇注意だけ', rows([0, 1, 1]), '')
add('S08', '途中の改善でも比較対象を更新', rows([1, 0, 1, 0, 2, 3]), event(14))
add('D01', '同日23時', rows([0, 2], today + 'T22:00'), event(23))
add('D02', '日付またぎ0時', rows([0, 2], today + 'T23:00'), '明日 0時から気圧 やや注意')
add('D03', '日付またぎで継続を新規開始にしない', rows([2, 2, 3], today + 'T23:00'), '明日 1時から気圧 注意')
add('D04', '日付またぎで再悪化', rows([2, 0, 2], today + 'T23:00'), '明日 1時から気圧 やや注意')
const atOffset = (h, level = 2, origin = start) =>
  rows(Array.from({ length: h + 1 }, (_, i) => (i === h ? level : 0)), origin)
add('D05', '翌々日の絶対日付', atOffset(26, 2, today + 'T22:00'), '12/31 0時から気圧 やや注意')
add('D06', '年越し翌々日', atOffset(26, 2, '2026-12-30T22:00'), '1/1 0時から気圧 やや注意', '2026-12-30')
add('D07', '年越し翌日', rows([0, 2], '2026-12-31T23:00'), '明日 0時から気圧 やや注意', '2026-12-31')
add('B01', '48時間ちょうどを含む', atOffset(48), '12/31 10時から気圧 やや注意')
add('B02', '49時間先を除外', atOffset(49), '')
add('M01', '起点欠測', rows([null, 2]), '')
const incompleteStart = rows([0, 2])
incompleteStart[0].incomplete = true
add('M02', '起点不完全', incompleteStart, '')
add('M03', '途中欠測を越えない', rows([0, null, 2]), '')
const incompleteMiddle = rows([0, 0, 2])
incompleteMiddle[1].incomplete = true
add('M04', '途中不完全を越えない', incompleteMiddle, '')
const incompleteEvent = rows([0, 2])
incompleteEvent[1].incomplete = true
add('M05', '候補自身が不完全', incompleteEvent, '')
add('M06', '再悪化前の欠測を越えない', rows([2, 0, null, 2]), '')
add('M07', '検出後の欠測・関数単体', rows([0, 2, null]), event(11))
add('M08', 'NaNを欠測として扱う', rows([0, NaN, 2]), '')
add('M09', 'undefinedを欠測として扱う', rows([0, undefined, 2]), '')
add('E01', '1行のみ', rows([2]), '')
add('E02', '空配列を例外にしない・追加堅牢化', [], '')

// Synthetic +/-6-hour pressure data: no artificial assignment of levels.
const raw = Array.from({ length: 97 }, (_, i) => {
  const h = i - 24
  return { time: addHours(start, h), pressure: h < 0 ? 1000 : h < 24 ? 997 : 994 }
})
applyPressure(raw)
const actual = raw.slice(24, 73)
add('I01', '合成気圧系列→判定→再悪化', actual, '明日 4時から気圧 やや注意')

for (const { id, label, input, expected, day } of cases) {
  test(`${id}: ${label}`, () => {
    if (id === 'I01') {
      assert.equal(input[0].level, 2)
      assert.equal(input[7].level, 0)
      assert.equal(input[18].level, 2)
      assert.ok(input.every((r) => !r.incomplete && r.level !== 4))
    }
    assert.equal(nextPressure(input, day), expected)
  })
}
