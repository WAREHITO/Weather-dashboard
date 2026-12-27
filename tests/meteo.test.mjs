import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMeteoQueue, retryDelay } from '../meteo.js'
import { models, parseForecast } from '../weather.js'
import { request } from '../shared.js'

const now = '2026-04-01T17:00'
const payload = {
  hourly: {
    time: [now],
    temperature_2m_jma_msm: [0],
    temperature_2m_jma_gsm: [4],
    temperature_2m_ecmwf_ifs025: [8],
    temperature_2m_gfs_seamless: [10],
    temperature_2m_icon_seamless: [20],
    precipitation_probability_gfs_seamless: [30],
    precipitation_probability_icon_seamless: [50],
    precipitation_probability_ecmwf_ifs025: [10],
    precipitation_probability_jma_gsm: [100],
    wind_speed_10m: [99],
  },
  daily: {
    time: ['2026-04-01'],
    sunrise_jma_msm: ['2026-04-01T05:30'],
    sunset_jma_msm: ['2026-04-01T18:10'],
  },
}
test('1つの応答からモデルごとの列を抽出。共通の時間軸・日の出・合成を保持', () => {
  const { forecast } = parseForecast(payload, now)
  assert.deepEqual(forecast.models, models)
  const r = forecast.hours.find((h) => h.time === now)
  assert.equal(r.temp, 6)
  assert.equal(r.prob, 30)
  assert.equal(r.speed, null)
  assert.equal(forecast.solar['2026-04-01'].rise, '2026-04-01T05:30')
})
test('モデルの欠測を重複カウントせず、他のモデルの値を使う', () => {
  const partial = structuredClone(payload)
  delete partial.hourly.temperature_2m_gfs_seamless
  partial.hourly.precipitation_probability_gfs_seamless = [null]
  const { forecast, states } = parseForecast(partial, now)
  assert.match(states[3], /欠測/)
  assert.equal(forecast.models.length, 4)
  assert.equal(forecast.hours.find((h) => h.time === now).prob, 30)
  assert.throws(() => parseForecast({ hourly: { time: [now], temperature_2m: [99] } }, now))
})
test('同一URLを共有し、再試行待ちも含めて地点・24h取得を直列化', async () => {
  const events = []
  let requests = 0,
    active = 0
  const send = async (url) => {
    assert.equal(active++, 0)
    events.push(url)
    await new Promise((resolve) => setImmediate(resolve))
    active--
    if (++requests <= 3) throw Object.assign(Error('Too many concurrent requests'), { status: 429 })
    return url
  }
  const get = createMeteoQueue(send, async (ms) => events.push(Math.floor(ms / 1000)))
  const result = await Promise.all(['A', 'B', 'A', '24h'].map((u) => get(u, (x) => x)))
  assert.deepEqual(result, ['A', 'B', 'A', '24h'])
  assert.deepEqual(events, ['A', 2, 'A', 5, 'A', 10, 'A', 'B', '24h'])
})
test('429が解消しない場合のみ最終エラーを伝え、次の地点を取得する', async (t) => {
  let count = 0
  t.mock.method(globalThis, 'fetch', async (url) =>
    url === 'A'
      ? Response.json(
          { reason: 'Too many concurrent requests ' + ++count },
          { status: 429, headers: { 'Retry-After': '7' } },
        )
      : Response.json({ ok: true }),
  )
  const get = createMeteoQueue(request, async (ms) => assert.ok(ms >= 7000))
  const fail = get('A', (x) => x),
    next = get('B', (x) => x)
  await assert.rejects(fail, /A ｜ HTTP 429 ｜ Too many concurrent requests 4/)
  assert.equal(count, 4)
  assert.deepEqual(await next, { ok: true })
})
test('Retry-After は秒とHTTP日時を尊重。429以外のエラーを再試行しない', async () => {
  assert.equal(
    retryDelay('9', 0, 0, () => 0),
    9000,
  )
  assert.equal(
    retryDelay('Thu, 01 Jan 1970 00:00:11 GMT', 1, 0, () => 0),
    11000,
  )
  const get = createMeteoQueue(
    async () => {
      throw Object.assign(Error('invalid'), { status: 400 })
    },
    () => assert.fail(),
  )
  await assert.rejects(
    get('bad', (x) => x),
    /invalid/,
  )
})
