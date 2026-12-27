import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frames, gridURL } from '../track.js'
import { models } from '../weather.js'

const start = '2026-06-30T23:00'
const makeGrid = (hourly) =>
  Array.from({ length: 49 }, (_, location_id) => ({ location_id, hourly: { time: [start], ...hourly } }))

test('24時間予測は両縮尺とも49地点・5モデルを一括指定', () => {
  for (const step of [25, 5]) {
    const { searchParams } = new URL(gridURL({ lat: 35.6669, lon: 139.316 }, step))
    assert.deepEqual(searchParams.getAll('models'), [models.join(',')])
    for (const key of ['latitude', 'longitude']) assert.equal(searchParams.get(key).split(',').length, 49)
  }
})

test('各地点の雨と雪を独立に合成。時間・地点・モデルごとの欠測を0にしない', () => {
  const points = makeGrid({
    rain_jma_msm: [0],
    showers_jma_msm: [0],
    snowfall_jma_msm: [0],
    rain_jma_gsm: [3],
    showers_jma_gsm: [1],
    snowfall_jma_gsm: [0.2],
    precipitation_ecmwf_ifs025: [9],
    snowfall_ecmwf_ifs025: [0.7],
    rain_gfs_seamless: [10],
    snowfall_gfs_seamless: [0.8],
    rain_icon_seamless: [20],
    snowfall_icon_seamless: [1],
  })
  points[0].hourly = { time: [start], rain_gfs_seamless: [0], snowfall_gfs_seamless: [null] }
  points[1].hourly = { time: [start], precipitation_icon_seamless: [5], snowfall_jma_gsm: [0.7] }
  points[48].hourly = { time: [start], rain: [10], snowfall: [2] }
  const result = frames(points.reverse(), start)
  assert.equal(result.length, 25)
  assert.equal(result[0].values[24].rain, 6)
  assert.ok(Math.abs(result[0].values[24].snow - 0.45) < 1e-10)
  assert.deepEqual(result[0].values[0], { rain: 0, snow: null })
  assert.deepEqual(result[0].values[1], { rain: null, snow: 0.7 })
  assert.deepEqual(result[0].values[48], { rain: null, snow: null })
  assert.deepEqual(result[24].values[24], { rain: null, snow: null })
  assert.throws(() => frames(makeGrid({ rain: [1], snowfall: [0] }), start), /雨雪データなし/)
})
