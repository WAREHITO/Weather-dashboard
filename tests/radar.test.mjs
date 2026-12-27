import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseTimes, timeline, tilesFor, viewport, project, loadTiles } from '../radar.js'

const entry = (basetime, validtime = basetime) => ({ basetime, validtime, elements: ['hrpns', 'hrpns_nd'] })
const t = '20260916010500'
test('降水の実時刻をJSTに変換し、時刻一覧の重複は実況、次に新しい基準時刻を優先', () => {
  const observation = parseTimes([entry(t), entry('20260916010000')])
  const forecast = parseTimes([
    entry('20260916010000', t),
    entry('20260916010000', '20260916011000'),
    entry(t, '20260916011000'),
    entry(t, '20260916020500'),
    entry(t, '20260916021000'),
    { ...entry(t, '20260916011500'), elements: ['thns'] },
  ])
  const { frames, latest } = timeline([forecast, observation])
  assert.equal(latest, 1)
  assert.deepEqual(
    frames.map((x) => x.minutes),
    [0, 0, 5, 60],
  )
  assert.equal(frames[latest].time, '2026-09-16T10:05')
  assert.equal(frames.at(-1).time, '2026-09-16T11:05')
  assert.equal(timeline([forecast]).latest, -1)
})
test('空の一覧・時刻エラー・hrpns非配信を無降水と扱わない', () => {
  for (const list of [
    [],
    [entry('20260230030500')],
    [{ ...entry(t), elements: ['thns'] }],
    [entry(t, '20260916010000')],
  ])
    assert.throws(() => parseTimes(list))
})
test('静岡市の表示領域と実況・予測タイルの座標・時刻が一致する', () => {
  const center = project(138.383, 34.976)
  const [obs, fc] = parseTimes([entry(t), entry(t, '20260916011000')])
  const a = tilesFor(obs, viewport(center, 9, 358, 360))
  assert.equal(a.length, 1)
  assert.equal(
    a[0].url,
    'https://www.jma.go.jp/bosai/jmatile/data/nowc/20260916010500/none/20260916010500/surf/hrpns/8/226/101.png',
  )
  assert.equal(a[0].size, 512)
  assert.match(
    tilesFor(fc, viewport(center, 12, 320, 360))[0].url,
    /20260916010500\/none\/20260916011000\/surf\/hrpns\/10\//,
  )
  for (let z = 6; z <= 12; z++) {
    const list = tilesFor(obs, viewport(center, z, 880, 450))
    assert.ok(list.every((t) => /hrpns\/(6|8|10)\//.test(t.url)))
  }
})
test('画像取得の同時数を制限し、失敗したタイルだけエラーを残す', async () => {
  const tiles = Array.from({ length: 12 }, (_, i) => ({ url: String(i) }))
  const ctrl = new AbortController()
  let active = 0,
    peak = 0
  const result = await loadTiles(tiles, ctrl.signal, async (url) => {
    peak = Math.max(peak, ++active)
    await new Promise((r) => setImmediate(r))
    active--
    if (url === '3') throw Error(url + ' HTTP 503')
    return url
  })
  assert.equal(peak, 4)
  assert.equal(result.filter((t) => t.image).length, 11)
  assert.match(result[3].error, /3 HTTP 503/)
  ctrl.abort()
  let calls = 0
  await loadTiles(tiles, ctrl.signal, async () => {
    calls++
  })
  assert.equal(calls, 0)
})
