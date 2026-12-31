import { meteo } from './meteo.js?v=5.0.1'
import { el, fmt, request, failureReason, escapeText as esc } from './shared.js?v=5.0.1'
import { valid, jst, hour, addHours, models, modelUrl, weightedMedian } from './weather.js?v=5.0.1'

const side = 7,
  center = 24
const xy = (i) => [i % side, Math.floor(i / side)]
const project = (c, step) => ({ dy: step / 111.2, dx: step / (111.2 * Math.cos((c.lat * Math.PI) / 180)) })
export function gridURL(c, step = 25) {
  const lat = [],
    lon = [],
    { dx, dy } = project(c, step)
  for (let i = 0; i < 49; i++) {
    const [x, y] = xy(i)
    lat.push((c.lat + (3 - y) * dy).toFixed(5))
    lon.push((c.lon + (x - 3) * dx).toFixed(5))
  }
  return modelUrl(lat.join(','), lon.join(','), {
    forecast_days: 2,
    hourly: 'precipitation,rain,showers,snowfall',
    cell_selection: 'nearest',
  })
}

// Derive rain within each model before weighting. Never subtract one model's
// snowfall from another model's water-equivalent precipitation.
function precipitationAt(p, i) {
  const liquids = []
  const snowfall = []
  for (const model of models) {
    const get = (key) => p[key + '_' + model]?.[i]
    const rain = get('rain')
    const showers = get('showers')
    const total = get('precipitation')
    const snow = get('snowfall')
    let liquid = rain
    if (valid(rain) && valid(showers)) liquid = rain + showers
    else if (valid(total) && valid(snow)) liquid = Math.max(0, total - snow / 0.7)
    liquids.push(liquid)
    snowfall.push(snow)
  }
  return { rain: weightedMedian(liquids), snow: weightedMedian(snowfall) }
}

export function frames(data, start) {
  if (!Array.isArray(data) || data.length !== 49) throw Error('格子数が一致しません')
  const points = Array.from({ length: 49 })
  data.forEach((obj, i) => {
    points[obj.location_id ?? i] = obj.hourly
  })
  const list = Array.from({ length: 25 }, (_, h) => {
    const time = addHours(start, h)
    const values = points.map((p) => {
      const i = p?.time?.indexOf(time)
      if (!(i >= 0)) return { rain: null, snow: null }
      return precipitationAt(p, i)
    })
    return { time, values }
  })
  if (!list.some((f) => f.values.some((v) => valid(v.rain) || valid(v.snow)))) throw Error('雨雪データなし')
  return list
}
// Find separate precipitation regions before matching adjacent forecast hours.
export function regions(frame, key) {
  const todo = new Set(frame.values.flatMap((v, i) => (v[key] >= 0.1 ? [i] : []))),
    result = []
  while (todo.size) {
    const q = [todo.values().next().value]
    todo.delete(q[0])
    let x = 0,
      y = 0,
      w = 0
    for (const i of q) {
      const [a, b] = xy(i),
        v = frame.values[i][key]
      x += a * v
      y += b * v
      w += v
      for (const j of todo) {
        const [c, d] = xy(j)
        if (Math.abs(a - c) <= 1 && Math.abs(b - d) <= 1) {
          q.push(j)
          todo.delete(j)
        }
      }
    }
    result.push({ x: x / w, y: y / w })
  }
  return result
}
export function links(prev, next) {
  const candidates = []
  for (const a of prev)
    for (const b of next) {
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      if (d <= 3) candidates.push({ a, b, d })
    }
  return candidates.filter(
    (p) => !candidates.some((q) => p !== q && (p.a === q.a || p.b === q.b) && q.d <= p.d),
  )
}
const position = (i) => 40 + 80 * i
const axes = ['rain', 'snow'],
  titles = ['雨量', '降雪量'],
  units = ['mm', 'cm']
const color = ['#21c8ff', '#d4acff']
function mapHTML(data, coast, city, cities, h, k, point, step) {
  const { dx, dy } = project(city, step)
  const projectXY = (lon, lat) => [position(3 + (lon - city.lon) / dx), position(3 + (city.lat - lat) / dy)]
  const coastPath = coast
    .map((poly) => {
      const coords = poly.map(([x, y]) => projectXY(x, y).map(Math.round))
      if (!coords.some(([x, y]) => x >= -100 && x <= 660 && y >= -100 && y <= 660)) return ''
      return 'M' + coords.join('L') + 'Z'
    })
    .join('')
  const key = axes[k],
    ink = color[k]
  let grid = '',
    labels = '',
    line = '',
    dots = ''
  const tags = []
  for (const c of [city, ...cities.filter((c) => c.name.endsWith('市')), ...cities]) {
    const [x, y] = projectXY(c.lon, c.lat)
    if (
      x < 36 ||
      y < 35 ||
      x > 524 ||
      y > 525 ||
      tags.some(([a, b]) => Math.abs(x - a) < 110 && Math.abs(y - b) < 82)
    )
      continue
    tags.push([x, y])
    labels += `<text x="${x}" y="${y - 15}" fill="${c === city ? 'white' : '#afbdd2'}">${c.name}</text>`
  }
  const values = data[h].values
  values.forEach((v, i) => {
    const [x, y] = xy(i).map(position),
      a = v[key]
    const fill = !valid(a) ? 'url(#gap)' : a < 0.1 ? 'none' : ink
    grid += `<rect x="${x - 40}" y="${y - 40}" width="80" height="80" stroke="#546682" stroke-opacity=".33" fill="${fill}" fill-opacity="${valid(a) ? Math.min(0.86, 0.15 + Math.log1p(a) * 0.21) : 1}"/>`
    dots += `<circle cx="${x}" cy="${y}" r="${i === point ? 9 : i === center ? 6 : 2}" fill="${i === center ? '#ffc44e' : '#d9e6fa'}" stroke="${i === point ? '#2962ff' : 'none'}" stroke-width="4"/>`
  })
  const parts = data.map((f) => regions(f, key))
  for (let i = 1; i <= 24; i++)
    for (const { a, b, d } of links(parts[i - 1], parts[i])) {
      if (d < 0.03) continue
      line += `<path d="M${position(a.x)} ${position(a.y)}L${position(b.x)} ${position(b.y)}" stroke="${ink}" stroke-width="${i === h + 1 ? 4 : 2}" opacity="${i === h + 1 ? 1 : i > h ? 0.62 : 0.2}" marker-end="url(#arrow)"/>`
    }
  for (const a of parts[h])
    line += `<circle cx="${position(a.x)}" cy="${position(a.y)}" fill="${ink}" r="7" stroke="white" stroke-width="2"/>`
  return `<svg id="map" viewBox="0 0 560 560" aria-label="北が上、格子間隔${step}km">
 <defs><marker id="arrow" markerWidth="5" markerHeight="5" refX="4" refY="2" orient="auto"><path fill="${ink}" d="M0 0L4 2L0 4Z"/></marker>
 <pattern id="gap" patternUnits="userSpaceOnUse" width="8" height="8"><path d="M0 8L8 0" stroke="#59607a"/></pattern></defs>
 <path d="${coastPath}" fill="#28374a" stroke="#67809c"/>${grid}${labels}${line}${dots}
 </svg>`
}
let playback,
  version = 0,
  scale = 25
const saved = new Map()
function pauseTrack() {
  clearInterval(playback)
  if (el('play')) el('play').textContent = '▶ 再生'
}
function lockTrack() {
  if (el('play')) el('play').disabled = document.body.classList.contains('hasWarnings')
}
if (typeof document !== 'undefined') {
  document.addEventListener('sora-pause', pauseTrack)
  document.addEventListener('sora-safety', lockTrack)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseTrack()
  })
}
export function stopTrack() {
  clearInterval(playback)
  version++
}
export async function showTrack(city, cities, status, force = false, initialHour = 0, initialKind = 0) {
  stopTrack()
  const step = scale,
    cacheKey = city.id + '-' + step
  const ticket = version,
    root = el('track'),
    url = gridURL(city, step),
    start = hour(Date.now())
  root.innerHTML = '<p>周辺49地点の予報を取得中…</p>'
  status('取得中')
  let data, coast
  try {
    const cached = saved.get(cacheKey)
    const use = !force && cached?.start === start
    ;[data, coast] = await Promise.all([
      use
        ? cached.data
        : meteo(
            url,
            (d) => frames(d, start),
            (n, limit) => {
              if (ticket === version) status('取得中 ・ 再試行 ' + n + '/' + limit)
            },
          ),
      request(new URL('./coast.json', location.href).href, (d) => d),
    ])
    saved.set(cacheKey, { data, start, at: use ? cached.at : Date.now() })
    if (saved.size > 10) saved.delete(saved.keys().next().value)
    if (ticket !== version) return
    status(data.some((f) => f.values.some((v) => !valid(v.rain) || !valid(v.snow))) ? '一部欠測' : '取得済み')
  } catch (e) {
    if (ticket !== version) return
    root.textContent = '雨雪の24時間予測　' + failureReason(e.message)
    status('失敗', e.message)
    return
  }
  let h = initialHour,
    k = initialKind,
    point = center
  const stamp = (t) => t.slice(5).replace('-', '/').replace('T', ' ')
  root.innerHTML = `<div class="receipt">予測の起点 ${stamp(start)}　${stamp(jst(saved.get(cacheKey).at))} 取得</div><div class="pathbar"><button id="rain">雨雲</button><button id="snow">雪雲</button><button id="zoom">${step === 25 ? '詳細 5 kmへ' : '広域 25 kmへ'}</button><button id="home">中心へ</button><span class="space"></span><b id="future"></b></div>
 <div class="mapCols"><div><div id="mapBox"></div><div id="scale"></div><div class="pathbar"><button id="play">▶ 再生</button><button id="tBack" aria-label="１時間前">‹</button><input type="range" id="slider" aria-label="何時間先" min="0" max="24" value="0"><button id="tNext" aria-label="１時間先">›</button></div></div>
 <div id="amount"></div></div>
 <p>1マス約${step} km　黄色は選択地点、矢印は移動予測、斜線は欠測</p>`
  function paint() {
    el('slider').value = h
    el('tBack').disabled = h === 0
    el('tNext').disabled = h === 24
    el('slider').setAttribute('aria-valuetext', stamp(data[h].time))
    lockTrack()
    el('rain').classList.toggle('on', k === 0)
    el('snow').classList.toggle('on', k === 1)
    el('future').textContent = (h ? '+' + h + 'h' : '現在') + '　' + data[h].time.slice(5).replace('T', ' ')
    el('scale').innerHTML =
      [0, 0.1, 1, 3, 10, 20]
        .map(
          (v) =>
            '<span style="background:color-mix(in srgb,' +
            color[k] +
            ' ' +
            (v ? Math.min(86, 15 + Math.log1p(v) * 21) : 0) +
            '%,#151928)">' +
            v +
            '</span>',
        )
        .join('') +
      ' ' +
      units[k] +
      '/h'
    el('mapBox').innerHTML = mapHTML(data, coast, city, cities, h, k, point, step)
    const offset = el('amount').querySelector('.amounts')?.scrollTop || 0
    const vals = data.map((f) => f.values[point])
    const sums = axes.map((a) =>
      vals.slice(1).every((v) => valid(v[a])) ? vals.slice(1).reduce((n, v) => n + v[a], 0) : null,
    )
    const [x, y] = xy(point),
      { dx, dy } = project(city, step)
    const label =
      point === center
        ? city.name
        : fmt(city.lat + (3 - y) * dy, 3) + '°N ' + fmt(city.lon + (x - 3) * dx, 3) + '°E'
    // Use the displayed precision for the plot but sum raw values for the 24-hour total.
    const quantities = vals.map((v) => (valid(v[axes[k]]) ? Number(fmt(v[axes[k]], 1)) : null))
    const peak = Math.max(1, ...quantities.filter(valid))
    const bars = quantities
      .map((value, i) => {
        const height = valid(value) ? (100 * value) / peak : 0
        const label = valid(value) ? fmt(value, 1) + ' ' + units[k] : '欠測'
        return `<button data-hour="${i}" aria-pressed="${i === h}" title="+${i}h ${label}" aria-label="+${i}h ${label}"><i style="height:${height}%;background:${color[k]}"></i>${valid(value) ? '' : '?'}</button>`
      })
      .join('')
    el('amount').innerHTML = `<h3>${esc(label)} ・ 直前1時間</h3>
    <div class="metrics">${axes.map((a, i) => `<div>${titles[i]}<b style="color:${color[i]}">${fmt(vals[h][a], 1)} ${units[i]}</b>24h計 ${fmt(sums[i], 1)} ${units[i]}</div>`).join('')}</div>
    <p>24時間予測 ・ ${titles[k]} (${units[k]})</p><div class="bars">${bars}</div>
    <div class="ticks"><span>現在</span><span>6h</span><span>12h</span><span>18h</span><span>24h</span></div>
    <div class="amounts">${vals.map((v, i) => `<button data-hour="${i}" class="${i === h ? 'on' : ''}"><span>+${i}h</span><span>${data[i].time.slice(11)}</span><span>${fmt(v.rain, 1)} mm</span><span>${fmt(v.snow, 1)} cm</span></button>`).join('')}</div>`
    const list = el('amount').querySelector('.amounts')
    const chosen = list.querySelector('.on')
    list.scrollTop = offset
    const delta = chosen.getBoundingClientRect().top - list.getBoundingClientRect().top
    if (delta < 0 || delta + chosen.offsetHeight > list.clientHeight)
      list.scrollTop += delta - list.clientHeight / 2
  }
  el('tBack').onclick = () => {
    pauseTrack()
    h--
    paint()
  }
  el('tNext').onclick = () => {
    pauseTrack()
    h++
    paint()
  }
  el('slider').oninput = (e) => {
    pauseTrack()
    h = +e.target.value
    paint()
  }
  el('play').onclick = (e) => {
    if (document.body.classList.contains('hasWarnings')) return
    if (e.target.textContent.startsWith('▶')) {
      e.target.textContent = 'Ⅱ 停止'
      playback = setInterval(() => {
        h = (h + 1) % 25
        paint()
      }, 950)
    } else {
      clearInterval(playback)
      e.target.textContent = '▶ 再生'
    }
  }
  el('mapBox').onclick = (e) => {
    const b = el('map').getBoundingClientRect()
    point =
      Math.min(6, Math.floor(((e.clientX - b.left) * 7) / b.width)) +
      7 * Math.min(6, Math.floor(((e.clientY - b.top) * 7) / b.height))
    paint()
  }
  el('amount').onclick = (e) => {
    const b = e.target.closest('button')
    if (b) {
      pauseTrack()
      h = +b.dataset.hour
      paint()
    }
  }
  el('zoom').onclick = () => {
    scale = step === 25 ? 5 : 25
    showTrack(city, cities, status, false, h, k)
  }
  el('home').onclick = () => {
    point = center
    paint()
  }
  axes.forEach(
    (a, i) =>
      (el(a).onclick = () => {
        k = i
        paint()
      }),
  )
  paint()
}
