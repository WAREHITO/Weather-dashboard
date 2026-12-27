import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  addHours,
  blend,
  clothes,
  combine,
  days,
  discomfort,
  forecastUrl,
  laundry,
  models,
  nearest,
  normalize,
  observation,
  risk,
  warnings,
  wind,
} from '../weather.js'
import { frames, gridURL, links, regions } from '../track.js'
const cities = JSON.parse(readFileSync(new URL('../cities.json', import.meta.url)))
const city = cities.find((c) => c.id === '13201')
test('47都道府県、政令市の行政区、初期地点と警報区域', () => {
  assert.equal(cities.length, 1912)
  assert.equal(new Set(cities.map((c) => c.id)).size, 1912)
  assert.equal(new Set(cities.map((c) => c.pref)).size, 47)
  assert.ok(cities.every((c) => /^\d{6}$/.test(c.office) && Object.keys(c.areas).length > 0))
  assert.equal(nearest({ lat: 35.6669, lon: 139.316 }, cities).name, '八王子市')
  assert.equal(nearest({ lat: 35.6896, lon: 139.6917 }, cities).name, '新宿区')
  assert.deepEqual(
    cities.filter((c) => c.name.startsWith('浜松市')).map((c) => c.name),
    ['浜松市', '浜松市中央区', '浜松市浜名区', '浜松市天竜区'],
  )
})
test('MSM を二重加重、降水確率は後ろ3モデル限定、UVは最大、コード0を優先', () => {
  const data = [0, 4, 8, 10, 20].map((x) => ({ temp: x, rain: x, speed: x, rh: x, code: x, prob: x, uv: x }))
  const r = blend(data)
  for (const key of ['temp', 'rain', 'speed', 'rh']) assert.equal(r[key], 6)
  assert.equal(r.prob, 38 / 3)
  assert.equal(r.uv, 20)
  assert.equal(r.code, 0)
  assert.equal(blend([null, data[1]]).prob, null)
  assert.equal(blend([null, null, null, data[3]]).code, 10)
  assert.equal(blend([]).pressure, null)
})
test('予報リクエストは地点とモデルごと。欠測と0を区別', () => {
  for (const m of models) {
    const u = new URL(forecastUrl(city, m))
    assert.equal(u.searchParams.get('models'), m)
    assert.equal(u.searchParams.get('wind_speed_unit'), 'ms')
    assert.equal(u.hostname, 'api.open-meteo.com')
  }
  const a = normalize({ hourly: { time: ['a'], temperature_2m: [null], wind_speed_10m: [0] } }, models[0])
  assert.deepEqual(a.hours.a, { speed: 0 })
  assert.throws(() => normalize({ hourly: { time: ['a'] } }, models[0]))
})
test('前後6時間、日境界、前日差、7日間、判定の境界値', () => {
  const date = '2026-01-01',
    start = date + 'T00:00'
  const hours = {}
  for (let i = -24; i < 192; i++)
    hours[addHours(start, i)] = {
      pressure: i === -6 ? 1006 : i === 6 ? 998 : i === 7 ? 1012 : 1000,
      temp: i < 0 ? 15 : 17,
    }
  const a = days(combine({ gfs_seamless: { hours } }, date), date)
  assert.equal(a.length, 7)
  assert.equal(a[0].rows[0].change, 6)
  assert.equal(a[0].rows[1].change, 12)
  assert.equal(a[0].diff, 2)
  assert.equal(a[6].rows[23].incomplete, false)
  assert.deepEqual([null, 0, 1.99, 2, 4, 5.99, 6].map(risk), [null, 0, 0, 1, 2, 2, 3])
})
test('洗濯指数、欠測、コーデ、風向、不快指数', () => {
  const dry = Array(24).fill({ prob: 0, rain: 0, rh: 40, speed: 4, sun: 3600 })
  assert.equal(laundry(dry), 100)
  assert.equal(laundry(dry.map((r) => ({ ...r, prob: 100 }))), 0)
  assert.equal(laundry(dry.map((r) => ({ ...r, sun: null }))), null)
  assert.equal(clothes({ temp: 20, prob: 80, speed: 2, uv: 2 }).at(-1)[1], '長傘')
  assert.equal(clothes({}).length, 6)
  assert.equal(wind(360), '北')
  assert.equal(discomfort(20, 50).toFixed(2), '65.25')
})
test('新体系の警報を種別ごとに更新し解除済み・別地点を除外', () => {
  const r = (type, time, code, status) => ({
    dataTypeCode: type,
    reportDatetime: time,
    warning: {
      class20Items: [
        { areaCode: '1320100', kinds: [{ code, status }] },
        { areaCode: '1310400', kinds: [{ code: '14', status: '発表' }] },
      ],
    },
  })
  const a = warnings(
    [r('A', '01', '43', '発表'), r('B', '02', '15', '継続'), r('A', '03', '43', '解除')],
    city.areas,
  )
  assert.deepEqual(a, ['八王子市　強風注意報（継続）'])
  assert.throws(() => warnings([], city.areas))
})
test('最寄りが雨量局なら、最寄りの気温観測点も表示。品質フラグを尊重', () => {
  const a = observation(
    city,
    { a: { lat: [35, 40], lon: [139, 19] }, b: { lat: [35, 45], lon: [139, 24] } },
    { a: { precipitation1h: [0, 0], temp: [3, 1] }, b: { temp: [12, 0] } },
  )
  assert.equal(a.length, 2)
  assert.equal(a[0].rain, 0)
  assert.equal(a[0].temp, null)
  assert.equal(a[1].temp, 12)
})
test('雨雪は49格子、現在から24時間先まで。欠測の時刻を雨なしとしない', () => {
  const u = new URL(gridURL(city)),
    start = '2026-03-01T21:00'
  assert.equal(u.searchParams.get('latitude').split(',').length, 49)
  const a = frames(Array(49).fill({ hourly: { time: [start], precipitation: [2], snowfall: [0.7] } }), start)
  assert.equal(a.length, 25)
  assert.equal(a.at(-1).time, '2026-03-02T21:00')
  assert.equal(a[0].values[24].rain, 1)
  assert.equal(a[1].values[24].rain, null)
})
test('降水域を分離し、対応が一意の近接点だけ結ぶ', () => {
  const a = regions(
    { values: Array.from({ length: 49 }, (_, i) => ({ rain: [0, 1, 48].includes(i) ? 1 : 0 })) },
    'rain',
  )
  assert.deepEqual(a, [
    { x: 0.5, y: 0 },
    { x: 6, y: 6 },
  ])
  assert.equal(links(a, [{ x: 1, y: 0 }]).length, 1)
  assert.equal(
    links(a, [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ]).length,
    0,
  )
  assert.equal(links(a, [{ x: 3, y: 3 }]).length, 0)
})
