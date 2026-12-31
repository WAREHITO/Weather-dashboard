import { applyPressure } from './pressure.js?v=5.0.1'
export const models = ['jma_msm', 'jma_gsm', 'ecmwf_ifs025', 'gfs_seamless', 'icon_seamless']
export const names = ['MSM', 'GSM', 'ECMWF', 'GFS', 'ICON']
export const valid = Number.isFinite
export const jst = (ms = Date.now()) => new Date(ms + 32400000).toISOString().slice(0, 16)
export const moment = (t) => Date.parse(t + ':00+09:00')
export const hour = (ms) => jst(ms).slice(0, 13) + ':00'
export const addHours = (t, n) => jst(moment(t) + 3600000 * n)
export const fields = {
  temp: 'temperature_2m',
  rh: 'relative_humidity_2m',
  speed: 'wind_speed_10m',
  direction: 'wind_direction_10m',
  rain: 'precipitation',
  prob: 'precipitation_probability',
  pressure: 'pressure_msl',
  uv: 'uv_index',
  code: 'weather_code',
  dew: 'dew_point_2m',
  sun: 'sunshine_duration',
}

export function modelUrl(latitude, longitude, variables) {
  const params = new URLSearchParams({
    latitude,
    longitude,
    timezone: 'Asia/Tokyo',
    models: models.join(','),
    ...variables,
  })
  return 'https://api.open-meteo.com/v1/forecast?' + params
}
export function forecastUrl(city) {
  return modelUrl(city.lat, city.lon, {
    wind_speed_unit: 'ms',
    past_days: 1,
    forecast_days: 8,
    hourly: Object.values(fields).join(','),
    daily: 'sunrise,sunset',
  })
}
export function normalize(data, model) {
  const h = data.hourly,
    d = data.daily
  if (!Array.isArray(h?.time) || !h.time.length) throw Error(data.reason || '時間別データなし')
  const col = (obj, k) => obj?.[k + '_' + model] ?? (obj === d ? obj?.[k] : null) ?? []
  const hours = {}
  let usable = false
  h.time.forEach((t, i) => {
    const row = {}
    for (const [k, v] of Object.entries(fields)) {
      const x = col(h, v)[i]
      if (valid(x)) {
        row[k] = x
        usable = true
      }
    }
    hours[t] = row
  })
  if (!usable) throw Error('予報値がすべて欠測')
  const solar = {}
  const solarTime = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? v : null)
  d?.time?.forEach((date, i) => {
    solar[date] = { rise: solarTime(col(d, 'sunrise')[i]), set: solarTime(col(d, 'sunset')[i]) }
  })
  return { hours, solar }
}
// The multi-model API shares the time axis, but each weather column
// belongs to just one model. Do not duplicate another model into a gap.
export function parseForecast(data, now) {
  const day = now.slice(0, 10),
    payload = {},
    states = []
  for (const [i, model] of models.entries()) {
    try {
      const n = normalize(data, model)
      if (!Object.keys(n.hours).some((t) => t.startsWith(day) && Object.keys(n.hours[t]).length))
        throw Error('本日の予報なし')
      payload[model] = n
      const r = n.hours[now] || {}
      const missing = Object.entries({
        temp: '気温',
        pressure: '気圧',
        rh: '湿度',
        rain: '降水',
        speed: '風',
        code: '天気',
        uv: 'UV',
        dew: '露点',
        sun: '日照',
        ...(i >= 2 ? { prob: '確率' } : {}),
      })
        .filter(([k]) => !valid(r[k]))
        .map(([, v]) => v)
      states.push(missing.length ? '欠測 ' + missing.join('・') : '取得済み')
    } catch (e) {
      states.push('欠測 ・ ' + e.message)
    }
  }
  if (!Object.keys(payload).length) throw Error(data.reason || states[0])
  return { forecast: combine(payload, day), states }
}
function median(a) {
  a.sort((x, y) => x - y)
  const n = a.length
  return !n ? null : n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2
}
export function weightedMedian(a) {
  return median([a[0], ...a].filter(valid))
}
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)
const max = (a) => (a.length ? Math.max(...a) : null)
const min = (a) => (a.length ? Math.min(...a) : null)
export const discomfort = (t, h) =>
  [t, h].every(valid) ? 0.81 * t + 0.01 * h * (0.99 * t - 14.3) + 46.3 : null

export function blend(rows) {
  const get = (key) => rows.map((r) => r?.[key])
  const out = {}
  for (const k of ['temp', 'rh', 'speed', 'rain', 'pressure', 'dew', 'sun']) {
    out[k] = weightedMedian(get(k))
  }
  const p = get('prob').slice(2).filter(valid)
  const amounts = get('rain').filter(valid)
  out.rainSources = amounts.length
  out.rainVotes = amounts.filter((x) => x > 0.1).length
  out.prob = mean(p)
  out.probCount = p.length
  out.uv = max(get('uv').filter(valid))
  out.code = get('code').find(valid) ?? null
  out.direction = get('direction').find(valid) ?? null
  return out
}

export function combine(sources, day) {
  const start = day + 'T00:00'
  const hours = Array.from({ length: 216 }, (_, i) => {
    const time = addHours(start, i - 24)
    return { time, ...blend(models.map((m) => sources[m]?.hours[time])) }
  })
  if (!hours.slice(24, 48).some((r) => valid(r.pressure) || valid(r.temp) || valid(r.code)))
    throw Error('本日分の予報なし')
  applyPressure(hours)
  const solar = {}
  for (const m of models)
    for (const [date, x] of Object.entries(sources[m]?.solar || {})) {
      if (!solar[date]?.rise && x.rise) solar[date] = x
    }
  return { hours, solar, at: Date.now(), models: Object.keys(sources) }
}
export function days(data, day) {
  const start = day + 'T00:00'
  const index = new Map(data?.hours.map((r) => [r.time, r]))
  const list = []
  for (let i = -1; i < 7; i++) {
    const rows = Array.from({ length: 24 }, (_, h) => {
      const time = addHours(start, i * 24 + h)
      // Open-Meteo timestamps accumulation and probability at the END of the hour.
      // Keep raw caches intact across upgrades. Only project interval fields for display.
      const next = index.get(addHours(time, 1))
      return {
        time,
        ...index.get(time),
        rain: next?.rain ?? null,
        prob: next?.prob ?? null,
        probCount: next?.probCount ?? 0,
        rainSources: next?.rainSources,
        rainVotes: next?.rainVotes,
      }
    })
    const date = rows[0].time.slice(0, 10)
    const values = (k) => rows.map((r) => r[k]).filter(valid)
    const high = max(values('temp')),
      prev = list.at(-1)?.high
    const code = max(values('code'))
    list.push({
      date,
      previousHour: index.get(addHours(rows[0].time, -1)),
      rows,
      high,
      low: min(values('temp')),
      code,
      prob: max(values('prob')),
      diff: [high, prev].every(valid) ? high - prev : null,
      level: max(values('level')),
      incomplete: rows.some((r) => !valid(r.level) || r.incomplete),
      ...data?.solar[date],
    })
  }
  return list.slice(1)
}
const clamp = (x) => Math.max(0, Math.min(1, x))
export function laundry(rows) {
  // Daytime dry-air potential, airflow and solar heating, discounted for rain.
  const a = rows.slice(9, 17)
  if (a.length < 8 || a.some((r) => ![r.prob, r.rain, r.rh, r.speed, r.sun].every(valid))) return null
  const avg = (k) => mean(a.map((r) => r[k]))
  const drying =
    0.45 * clamp((100 - avg('rh')) / 60) + 0.2 * clamp(avg('speed') / 4) + 0.35 * clamp(avg('sun') / 3600)
  return Math.round(
    100 * drying * clamp(1 - max(a.map((r) => r.prob)) / 100) * Math.exp((-avg('rain') * 8) / 2),
  )
}
export function clothes({ temp: t, speed: w, prob: p, uv: u }) {
  const feel = [t, w].every(valid) ? t - Math.min(5, w * 0.6) : null
  return [
    ['コート', !valid(feel) ? null : feel < 8 ? '厚手のコート' : feel < 16 ? '薄手の上着' : '不要'],
    [
      '帽子',
      ![u, w, t].every(valid)
        ? null
        : w >= 8
          ? '風で飛ばされやすい'
          : t < 6
            ? '防寒帽'
            : u >= 3 || t >= 27
              ? 'つば広帽子'
              : 'お好みで',
    ],
    ['スーツ', !valid(feel) ? null : feel < 13 ? '冬物' : feel >= 24 ? '夏物・軽装' : '春秋物'],
    ['袖丈', !valid(feel) ? null : feel >= 23 ? '半袖' : feel >= 16 ? '長袖' : '長袖＋重ね着'],
    ['革靴', !valid(p) ? null : p >= 40 ? '防水靴がおすすめ' : '履いてOK'],
    [
      '傘',
      ![w, p, u].every(valid)
        ? null
        : w >= 10 && p >= 30
          ? 'レインコート'
          : p >= 60
            ? '長傘'
            : p >= 30
              ? '折りたたみ傘'
              : u >= 6 && w < 8
                ? '日傘'
                : '不要',
    ],
  ]
}
export function distance(a, b) {
  const rad = Math.PI / 180
  const h =
    Math.sin(((a.lat - b.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((a.lon - b.lon) * rad) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}
export const nearest = (a, items) =>
  items.reduce((best, b) => (!best || distance(a, b) < distance(a, best) ? b : best), null)
export function wind(deg) {
  return valid(deg)
    ? '北 北北東 北東 東北東 東 東南東 南東 南南東 南 南南西 南西 西南西 西 西北西 北西 北北西'.split(' ')[
        Math.round(deg / 22.5) % 16
      ]
    : '—'
}

export const warningNames = {
  '02': '暴風雪警報',
  '03': 'レベル３大雨警報',
  '04': '洪水警報',
  '05': '暴風警報',
  '06': '大雪警報',
  '07': '波浪警報',
  '08': 'レベル３高潮警報',
  '09': 'レベル３土砂災害警報',
  10: 'レベル２大雨注意報',
  12: '大雪注意報',
  13: '風雪注意報',
  14: '雷注意報',
  15: '強風注意報',
  16: '波浪注意報',
  17: '融雪注意報',
  18: '洪水注意報',
  19: 'レベル２高潮注意報',
  20: '濃霧注意報',
  21: '乾燥注意報',
  22: 'なだれ注意報',
  23: '低温注意報',
  24: '霜注意報',
  25: '着氷注意報',
  26: '着雪注意報',
  27: 'その他の注意報',
  29: 'レベル２土砂災害注意報',
  32: '暴風雪特別警報',
  33: 'レベル５大雨特別警報',
  35: '暴風特別警報',
  36: '大雪特別警報',
  37: '波浪特別警報',
  38: 'レベル５高潮特別警報',
  39: 'レベル５土砂災害特別警報',
  43: 'レベル４大雨危険警報',
  48: 'レベル４高潮危険警報',
  49: 'レベル４土砂災害危険警報',
}
export function warnings(data, areas) {
  const newest = new Map()
  for (const r of [data].flat()) {
    if (!r.reportDatetime || !r.warning?.class20Items) throw Error('警報の形式を判別できません')
    const prev = newest.get(r.dataTypeCode)
    if (!prev || r.reportDatetime > prev.reportDatetime) newest.set(r.dataTypeCode, r)
  }
  const found = new Set(),
    seen = new Set()
  for (const r of newest.values())
    for (const item of r.warning.class20Items) {
      if (!Object.hasOwn(areas, item.areaCode)) continue
      for (const k of item.kinds) {
        if (!k.status) continue
        seen.add(item.areaCode)
        if (/解除|発表警報・注意報はなし|取消/.test(k.status)) continue
        const label = warningNames[k.code] || '警報等 コード ' + (k.code ?? '不明')
        found.add(areas[item.areaCode] + '　' + label + '（' + k.status + '）')
      }
    }
  if (seen.size !== Object.keys(areas).length) throw Error('対象区域の発表状況を確認できません')
  return [...found]
}
export function observation(city, stations, map) {
  const candidates = []
  for (const [id, s] of Object.entries(stations)) {
    if (!s.lat || !s.lon || !map[id]) continue
    const r = map[id],
      get = (k) => (r[k]?.[1] === 0 && valid(r[k][0]) ? r[k][0] : null)
    const obs = {
      temp: get('temp'),
      speed: get('wind'),
      rain: get('precipitation1h'),
      sun: get('sun1h'),
      rh: get('humidity'),
      dir: get('windDirection'),
    }
    if (!Object.values(obs).some(valid)) continue
    candidates.push({ ...obs, name: s.kjName, lat: s.lat[0] + s.lat[1] / 60, lon: s.lon[0] + s.lon[1] / 60 })
  }
  const first = nearest(city, candidates)
  if (!first) throw Error('有効な観測値なし')
  const full = nearest(
    city,
    candidates.filter((r) => valid(r.temp)),
  )
  return [...new Set([first, full].filter(Boolean))].map((r) => ({ ...r, km: distance(city, r) }))
}
