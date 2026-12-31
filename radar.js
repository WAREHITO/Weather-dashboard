import { jst } from './weather.js?v=5.0.1'
import { request } from './shared.js?v=5.0.1'

export const root = 'https://www.jma.go.jp/bosai/jmatile/data/nowc/'
export const catalogs = ['targetTimes_N1.json', 'targetTimes_N2.json'].map((file) => root + file)
export const palette = [
  ['1未満', '#f2f2ff'],
  ['1', '#a0d2ff'],
  ['5', '#218cff'],
  ['10', '#0041ff'],
  ['20', '#faf500'],
  ['30', '#ff9900'],
  ['50', '#ff2800'],
  ['80以上', '#b40068'],
]

export function parseUTC(value) {
  if (typeof value !== 'string' || !/^\d{14}$/.test(value)) return NaN
  const ms = Date.UTC(
    +value.slice(0, 4),
    +value.slice(4, 6) - 1,
    +value.slice(6, 8),
    +value.slice(8, 10),
    +value.slice(10, 12),
    +value.slice(12),
  )
  return new Date(ms).toISOString().slice(0, 19).replace(/\D/g, '') === value ? ms : NaN
}
export function parseTimes(data) {
  const out = []
  for (const item of data) {
    const { basetime, validtime, elements } = item
    if (!Array.isArray(elements) || !elements.includes('hrpns')) continue
    const base = parseUTC(basetime),
      valid = parseUTC(validtime)
    const minutes = (valid - base) / 60000
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 60) continue
    out.push({ basetime, validtime, minutes, time: jst(valid), issued: jst(base) })
  }
  if (!out.length) throw Error('降水ナウキャストの時刻がありません')
  return out
}

export function timeline(lists) {
  // N1 can already contain the analysis for a time still listed as a forecast in N2.
  const byTime = new Map()
  for (const row of lists.flat()) {
    const old = byTime.get(row.validtime)
    if (!old || old.basetime < row.basetime) byTime.set(row.validtime, row)
  }
  const frames = [...byTime.values()].sort((a, b) => a.validtime.localeCompare(b.validtime))
  const latest = frames.findLastIndex((f) => f.minutes === 0)
  return { frames, latest }
}

export function tileUrl(frame, z, x, y) {
  return root + frame.basetime + '/none/' + frame.validtime + '/surf/hrpns/' + z + '/' + x + '/' + y + '.png'
}

// Normalized Web Mercator. XYZ at native zoom z uses 2^z tiles of 256 px.
export function project(lon, lat) {
  return [(lon + 180) / 360, (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2]
}
export function viewport(center, zoom, width, height) {
  const world = 256 * 2 ** zoom
  const left = center[0] * world - width / 2,
    top = center[1] * world - height / 2
  return { left, top, width, height, zoom, world }
}
export function tilesFor(frame, { left, top, width, height, world, zoom }) {
  // The JMA layer exists only at even zooms, up to native z=10.
  const z = Math.min(10, Math.floor(zoom / 2) * 2)
  const size = world / 2 ** z
  const tiles = []
  for (let x = Math.floor(left / size); x < Math.ceil((left + width) / size); x++) {
    for (let y = Math.floor(top / size); y < Math.ceil((top + height) / size); y++) {
      tiles.push({ url: tileUrl(frame, z, x, y), x: x * size - left, y: y * size - top, size })
    }
  }
  return tiles
}
const tileCache = new Map()
async function getTile(url, signal) {
  if (tileCache.has(url)) return tileCache.get(url)
  let response
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 12000)
  const stop = () => controller.abort()
  signal.addEventListener('abort', stop, { once: true })
  try {
    response = await fetch(url, { credentials: 'omit', signal: controller.signal })
    if (!response.ok) throw Error(response.statusText || '画像取得エラー')
    const blob = await response.blob()
    const img = new Image()
    img.src = URL.createObjectURL(blob)
    try {
      await img.decode()
    } finally {
      URL.revokeObjectURL(img.src)
    }
    if (img.naturalWidth !== 256 || img.naturalHeight !== 256) throw Error('タイルサイズが不正です')
    tileCache.set(url, img)
    if (tileCache.size > 120) tileCache.delete(tileCache.keys().next().value)
    return img
  } catch (error) {
    throw Error([url, response && 'HTTP ' + response.status, error.message].filter(Boolean).join(' ｜ '))
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', stop)
  }
}
export async function loadTiles(tiles, signal, read = getTile) {
  let next = 0
  // Limit bursts and stop issuing obsolete tiles when the slider moves.
  async function worker() {
    while (!signal.aborted && next < tiles.length) {
      const tile = tiles[next++]
      try {
        tile.image = await read(tile.url, signal)
      } catch (e) {
        tile.error = e.message
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, tiles.length) }, worker))
  return tiles
}

let geography
export async function loadMap(cities) {
  if (geography) return geography
  const load = (file) => request(new URL(file, location.href).href, (d) => d)
  const [coast, { borders, lakes }] = await Promise.all([load('coast.json'), load('basemap.json')])
  const paths = (a) => a.map((line) => line.map(([lon, lat]) => project(lon, lat)))
  // Prefer major cities when labels compete for space.
  const capitals = new Set(
    '札幌 青森 盛岡 仙台 秋田 山形 福島 水戸 宇都宮 前橋 さいたま 千葉 新宿 横浜 新潟 富山 金沢 福井 甲府 長野 岐阜 静岡 名古屋 津 大津 京都 大阪 神戸 奈良 和歌山 鳥取 松江 岡山 広島 山口 徳島 高松 松山 高知 福岡 佐賀 長崎 熊本 大分 宮崎 鹿児島 那覇'
      .split(' ')
      .map((s) => (s === '新宿' ? '新宿区' : s + '市')),
  )
  const labels = cities
    .map((c) => ({
      id: c.id,
      name: c.name,
      point: project(c.lon, c.lat),
      priority: capitals.has(c.name) ? 2 : c.name.endsWith('市') ? 1 : 0,
    }))
    .sort((a, b) => b.priority - a.priority)
  geography = { coast: paths(coast), lakes: paths(lakes), borders: paths(borders), labels }
  return geography
}

function trace(ctx, lines, v) {
  ctx.beginPath()
  for (const line of lines) {
    let first = true
    for (const [lon, lat] of line) {
      const x = lon * v.world - v.left,
        y = lat * v.world - v.top
      if (first) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
      first = false
    }
  }
}
function hatch(ctx, { x, y, size }) {
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, size, size)
  ctx.clip()
  ctx.fillStyle = '#19152275'
  ctx.fillRect(x, y, size, size)
  ctx.beginPath()
  for (let i = 0; i < 2 * size; i += 12) {
    ctx.moveTo(x + i, y)
    ctx.lineTo(x + i - size, y + size)
  }
  ctx.strokeStyle = '#e5949950'
  ctx.stroke()
  ctx.restore()
}
export function draw(canvas, v, geo, city, tiles) {
  const { width, height, left, top, world } = v
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = Math.round(width * ratio)
  canvas.height = Math.round(height * ratio)
  const ctx = canvas.getContext('2d')
  ctx.scale(ratio, ratio)
  ctx.fillStyle = '#102137'
  ctx.fillRect(0, 0, width, height)
  if (!geo) return
  trace(ctx, geo.coast, v)
  ctx.fillStyle = '#31415a'
  ctx.fill()
  ctx.strokeStyle = '#607897'
  ctx.stroke()
  trace(ctx, geo.lakes, v)
  ctx.fillStyle = '#102137'
  ctx.fill()
  trace(ctx, geo.borders, v)
  ctx.strokeStyle = '#7588a2'
  ctx.lineWidth = 0.85
  ctx.stroke()
  ctx.imageSmoothingEnabled = false
  for (const t of tiles) {
    if (t.image) {
      ctx.globalAlpha = 0.87
      ctx.drawImage(t.image, t.x, t.y, t.size, t.size)
      ctx.globalAlpha = 1
    } else if (t.error) hatch(ctx, t)
  }
  // Keep the coastline legible under an extensive rain band.
  if (tiles.some((t) => t.image)) {
    trace(ctx, geo.coast, v)
    ctx.strokeStyle = '#0e203d99'
    ctx.lineWidth = 1.35
    ctx.stroke()
    trace(ctx, geo.borders, v)
    ctx.strokeStyle = '#0e203d5e'
    ctx.lineWidth = 0.8
    ctx.stroke()
  }
  // Draw text above precipitation and avoid overlapping nearby names.
  const boxes = []
  const selected = geo.labels.find((c) => c.id === city.id)
  for (const c of [selected, ...geo.labels]) {
    if (!c) continue
    const x = c.point[0] * world - left,
      y = c.point[1] * world - top
    const main = c === selected
    if (x < 0 || x > width || y < 0 || y > height) continue
    const size = main ? 16 : c.priority === 2 ? 14 : 12
    ctx.font = (main || c.priority === 2 ? 'bold ' : '') + size + 'px sans-serif'
    const w = ctx.measureText(c.name).width / 2
    if (!main && (x - w < 6 || x + w > width - 6 || y < 30 || y > height - 10)) continue
    if (
      !main &&
      ((x + w > width - 59 && y < 155) || (x - w < 180 && y < 85) || (x - w < 140 && y > height - 40))
    )
      continue
    if (boxes.some((b) => Math.abs(b.x - x) < w + b.w + 18 && Math.abs(b.y - y) < (b.main ? 54 : 39)))
      continue
    boxes.push({ x, y, w, main })
    ctx.textAlign = 'center'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#0a142a'
    ctx.lineWidth = main ? 5 : 3
    ctx.fillStyle = main ? '#fff' : c.priority === 2 ? '#edf4ff' : '#ccd9eb'
    ctx.strokeText(c.name, x, y - (main ? 17 : 8))
    ctx.fillText(c.name, x, y - (main ? 17 : 8))
    ctx.beginPath()
    ctx.arc(x, y, main ? 6 : 2, 0, Math.PI * 2)
    ctx.lineWidth = main ? 3 : 1.5
    if (main) {
      ctx.strokeStyle = '#fff'
      ctx.fillStyle = '#ffab22'
    }
    ctx.fill()
    ctx.stroke()
  }
  const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (top + height / 2)) / world)))
  const km = (40075 * Math.cos(lat)) / world
  const scale = [200, 100, 50, 20, 10, 5, 2, 1].find((n) => n / km < width * 0.25 && n / km < 120) || 1
  ctx.fillStyle = '#101928dc'
  ctx.fillRect(10, height - 38, scale / km + 14, 31)
  ctx.font = '11px sans-serif'
  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'left'
  ctx.fillText(scale + ' km', 17, height - 22)
  ctx.fillRect(17, height - 16, scale / km, 2)
}

// Read only the native pixel at the municipality's representative point.
// Transparent pixels can also mean no coverage. Do not equate them to 0 mm.
export function tilePoint(city) {
  const [x, y] = project(city.lon, city.lat).map((v) => Math.floor(v * 256 * 1024))
  return { x: Math.floor(x / 256), y: Math.floor(y / 256), px: x % 256, py: y % 256 }
}
export function strength([r, g, b, a]) {
  if (!a) return 0
  const n = palette.findIndex(([, hex]) => parseInt(hex.slice(1), 16) === r * 65536 + g * 256 + b)
  return a === 255 && n !== -1 ? n + 1 : null
}
export function firstEcho(frames, levels, now) {
  const latest = frames.findLastIndex((f) => f.minutes === 0)
  if (latest < 0) return { text: '実況時刻を取得不可' }
  const base = parseUTC(frames[latest].validtime)
  if (now - base > 15 * 60000 || base > now + 60000) return { text: '時刻一覧の更新が必要です' }
  let gap = false
  let last = base
  for (let i = latest; i < frames.length; i++) {
    const f = frames[i],
      stamp = parseUTC(f.validtime)
    if (stamp - last > 300000 || !Number.isInteger(levels[i])) gap = true
    last = stamp
    if (!levels[i] || (i !== latest && stamp < now)) continue
    const time =
      (f.time.slice(0, 10) !== jst(now).slice(0, 10) ? f.time.slice(5, 10).replace('-', '/') + ' ' : '') +
      f.time.slice(11)
    const text =
      i === latest ? time + ' 実況で降水域あり' : time + '頃に降水域' + (gap ? '・開始不明' : 'の予測')
    return { text, index: i, level: levels[i] }
  }
  if (last === base || last < now) return { text: '予測時刻を取得不可' }
  return { text: gap ? '一部欠測・到達時刻は不明' : frames.at(-1).time.slice(11) + 'まで降水域の表示なし' }
}
export async function samplePoint(city, frames, latest, signal) {
  const { x, y, px, py } = tilePoint(city)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const levels = [],
    errors = []
  let i = latest
  async function read() {
    while (!signal.aborted && i < frames.length) {
      const n = i++,
        url = tileUrl(frames[n], 10, x, y)
      try {
        const image = await getTile(url, signal)
        ctx.clearRect(0, 0, 1, 1)
        ctx.drawImage(image, px, py, 1, 1, 0, 0, 1, 1)
        levels[n] = strength(ctx.getImageData(0, 0, 1, 1).data)
        if (levels[n] === null) errors.push(url + ' ｜ 降水色を判別できません')
      } catch (e) {
        errors.push(e.message.includes(url) ? e.message : url + ' ｜ ' + e.message)
      }
    }
  }
  await Promise.all([read(), read()])
  return { levels, errors }
}
