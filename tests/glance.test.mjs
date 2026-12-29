import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addHours } from '../weather.js'
import { firstEcho, parseUTC, strength, tilePoint } from '../radar.js'
import { glance, turning, nextPressure, nextWet, watchTrend, curve, pane, weekRange } from '../glance.js'
const today = '2026-12-29'
const sample = () =>
  Array.from({ length: 72 }, (_, h) => ({
    time: addHours(today + 'T22:00', h),
    temp: 10,
    prob: 4,
    probCount: 3,
    level: 0,
    speed: 2,
    code: 1,
    rain: 0,
    pressure: 1000,
  }))
test('翌日・翌々日の降水を区別し、確率だけでは雨としない', () => {
  const r = sample()
  Object.assign(r[44], { rain: 0.3, code: 61 })
  assert.deepEqual(nextWet(r, today), ['次の雨', '12/31 18時台', '4%・0.3mm', false])
  r[3].prob = 60
  assert.deepEqual(nextWet(r, today), ['降水の可能性', '明日 1時', '60%', true])
})
test('現在から12時間の変化と欠測・翌日の気圧段階', () => {
  const r = sample()
  r[8].temp = 1
  assert.deepEqual(turning(r, today), ['気温 ↘', '1.0℃', '明日 6時', true])
  r[25].level = 2
  assert.equal(nextPressure(r, today), '明日 23時から気圧 やや注意')
  r[4].incomplete = true
  r[8].temp = null
  assert.equal(turning(r, today)[1], '一部欠測')
  assert.equal(nextPressure(r, today), '')
})
test('公式発表優先中は服装や日常の強調を抑止', () => {
  const r = sample()
  r[0].rain = 5
  assert.match(glance(r, today, false), /服装の目安/)
  assert.match(glance(r, today, false), /emphasis/)
  assert.doesNotMatch(glance(r, today, true), /服装の目安|emphasis/)
})
test('地点比較は選択から12時間後を使い、欠測をつながない', () => {
  const r = sample()
  r[20].temp = 25.6
  assert.match(watchTrend(r, r[8].time), /25.6°/)
  assert.doesNotMatch(watchTrend(r, r[0].time), /25.6°/)
  assert.match(curve([1, null, 2], 1, 2, 50), /M0 .*M2 /)
  assert.doesNotMatch(weekRange([{ rows: [] }]), /NaN|Infinity/)
  assert.equal((pane(r.slice(0, 24), 'rain').match(/height:0px/g) || []).length, 24)
})
test('気象庁の色・透明・未知色を区別し、地点をタイル内で特定', () => {
  assert.equal(strength([160, 210, 255, 255]), 2)
  assert.equal(strength([242, 242, 255, 255]), 1)
  assert.equal(strength([0, 0, 0, 0]), 0)
  assert.equal(strength([127, 127, 127, 255]), null)
  assert.deepEqual(tilePoint({ lat: 0, lon: 0 }), { x: 512, y: 512, px: 0, py: 0 })
})
const frames = ['00', '05', '10'].map((m, i) => ({
  minutes: i * 5,
  time: '2026-12-29T22:' + m,
  validtime: '2026122913' + m + '00',
}))
const t = parseUTC(frames[0].validtime)
test('実況、初回の予測、画像の欠測、時刻切れを区別', () => {
  assert.equal(firstEcho(frames, [0, 0, 2], t).index, 2)
  assert.match(firstEcho(frames, [0, 0, 2], t).text, /22:10頃/)
  assert.match(firstEcho(frames, [1, 0, 0], t).text, /実況/)
  assert.match(firstEcho(frames, [0, null, 2], t).text, /開始不明/)
  assert.match(firstEcho(frames, [0, null, 0], t).text, /一部欠測/)
  assert.match(firstEcho(frames, [0, 0, 0], t).text, /表示なし/)
  assert.match(firstEcho(frames, [0, 0, 1], t + 16 * 60000).text, /更新/)
  assert.equal(firstEcho(frames, [0, 1, 2], t + 6 * 60000).index, 2)
  assert.match(firstEcho([frames[0], frames[2]], [0, 2], t).text, /開始不明/)
})
