import { el, request, failureReason } from './shared.js?v=5.0.1'
import { icon } from './icons.js?v=5.0.1'
import {
  catalogs,
  firstEcho,
  samplePoint,
  parseTimes,
  timeline,
  loadMap,
  loadTiles,
  tilesFor,
  draw,
  project,
  viewport,
  palette,
} from './radar.js?v=5.0.1'

import { jst } from './weather.js?v=5.0.1'
const markup = `
<div id="arrival"><div><small id="atPlace"></small><strong role="status" id="arrivalText">降水域を確認中…</strong></div><button id="jumpEcho" hidden>地図で見る</button><button id="retryEcho" hidden>再取得</button></div>
<div id="radarReceipt" class="receipt"></div><div class="radarMap">
  <canvas id="rainMap" aria-label="気象庁の雨雲レーダー。ドラッグまたは矢印キーで移動" tabindex="0"></canvas>
  <div class="radarClock"><b id="rType"></b><time id="rTime"></time><small id="rBase"></small></div>
  <div class="radarTools">
    <button id="rPlus" title="拡大" aria-label="拡大">${icon('plus')}</button>
    <button id="rMinus" title="縮小" aria-label="縮小">−</button>
    <button id="rReset" title="選択地点に戻る" aria-label="選択地点に戻る">${icon('aim')}</button>
  </div>
  <div id="rNotice" role="status"></div>
  <div id="rErrors" hidden><span></span><button id="rRetry">再取得</button></div>
</div>
<div class="radarLegend">
 <b>雨の強さ <small>mm/h</small></b>
 ${palette.map(([label, color]) => `<span><i style="background:${color}"></i>${label}</span>`).join('')}
</div>
<div class="radarControls">
  <div class="radarButtons">
   <button id="rBack" aria-label="前の時刻">◀</button>
   <button id="rPlay">▶ 再生</button>
   <button id="rNext" aria-label="次の時刻">▶</button>
  </div>
  <div class="radarRange">
   <input type="range" id="rSlider" aria-label="レーダーの時刻" min="0" value="0" step="1"/>
   <div><span id="rStart"></span><span id="rMiddle"></span><span id="rEnd"></span></div>
  </div>
  <button id="rNow">最新の実況</button>
</div>
<p>無色には観測範囲外も含みます。斜線は欠測です。</p>`

const clamp = (x, min, max) => Math.max(min, Math.min(x, max))
const [west, north] = project(119, 48),
  [east, south] = project(150, 20)
let dispose
export function stopRadar() {
  dispose?.()
  dispose = undefined
}

export async function showRadar(city, cities, status, pointStatus = () => {}) {
  stopRadar()
  const root = el('radar')
  root.innerHTML = markup
  const canvas = el('rainMap'),
    play = el('rPlay'),
    slider = el('rSlider'),
    notice = el('rNotice')
  el('atPlace').textContent = city.name + ' 代表点'
  const home = project(city.lon, city.lat)
  let center = home,
    zoom = 9,
    geo,
    frames = [],
    index = 0,
    latest = -1,
    loaded = false
  let disposed = false,
    playing = false,
    timer,
    delay,
    controller,
    currentView,
    visible = [],
    observer
  let finger = null
  const controls = root.querySelectorAll('.radarControls button,input,.radarTools button')
  const sourceErrors = []
  const events = new AbortController()
  let expiry
  function stop() {
    clearTimeout(timer)
    playing = false
    play.textContent = '▶ 再生'
  }
  dispose = () => {
    disposed = true
    stop()
    controller?.abort()
    clearTimeout(delay)
    clearInterval(expiry)
    observer?.disconnect()
    events.abort()
  }
  function report(failures = [], total = 0) {
    const errors = [...sourceErrors, ...failures]
    el('rErrors').hidden = !errors.length
    const messages = sourceErrors.map((e) => e.name + '　' + failureReason(e.message))
    if (failures.length) {
      const label = failures.length < total ? '斜線部' : '降水画像'
      messages.push(label + '　' + failureReason(failures[0].message))
    }
    el('rErrors').querySelector('span').textContent = messages.join(' ／ ')
    status(errors.length ? '取得不可' : '取得済み', errors.map((e) => e.message).join('\n'))
  }
  function view() {
    return viewport(center, zoom, canvas.clientWidth, canvas.clientHeight)
  }
  document.addEventListener('sora-pause', stop, { signal: events.signal })
  document.addEventListener('sora-safety', updateButtons, { signal: events.signal })
  function updateButtons() {
    el('rMinus').disabled = zoom <= 6
    el('rPlus').disabled = zoom >= 12
    el('rBack').disabled = index === 0
    el('rNext').disabled = index === frames.length - 1
    el('rNow').disabled = latest < 0
    slider.disabled = frames.length < 2
    play.disabled = slider.disabled || document.body.classList.contains('hasWarnings')
  }
  function stamp(i) {
    const row = frames[i]
    el('rType').textContent = row.minutes ? '予測' : '実況'
    el('rType').classList.toggle('future', row.minutes > 0)
    el('rTime').textContent = row.time.slice(5).replace('-', '/').replace('T', ' ')
    el('rBase').textContent = row.minutes
      ? row.issued.slice(5).replace('-', '/').replace('T', ' ') + ' 基準 ・ ' + row.minutes + '分先'
      : ''
    slider.value = i
    slider.setAttribute('aria-valuetext', row.time.replace('T', ' ') + (row.minutes ? ' 予測' : ' 実況'))
  }
  function queueNext() {
    if (!playing || !loaded) return
    clearTimeout(timer)
    timer = setTimeout(() => display((index + 1) % frames.length), index === frames.length - 1 ? 1500 : 800)
  }
  async function display(i, debounce = 0) {
    clearTimeout(delay)
    clearTimeout(timer)
    controller?.abort()
    controller = new AbortController()
    const { signal } = controller
    const v = view()
    index = i
    loaded = false
    updateButtons()
    // Keep the last complete timestamp and layer together while playing.
    if (!playing || !currentView) {
      stamp(i)
      visible = []
      draw(canvas, v, geo, city, visible)
    }
    notice.textContent = playing && currentView ? '' : '読込中…'
    el('rErrors').hidden = true
    const run = async () => {
      const tiles = await loadTiles(tilesFor(frames[i], v), signal)
      if (signal.aborted || disposed) return
      visible = tiles
      currentView = v
      draw(canvas, v, geo, city, tiles)
      stamp(i)
      const failures = tiles.filter((t) => t.error).map((t) => ({ message: t.error }))
      report(failures, tiles.length)
      notice.textContent = ''
      loaded = true
      if (failures.length === tiles.length) stop()
      else queueNext()
    }
    if (debounce) delay = setTimeout(run, debounce)
    else await run()
  }
  function go(i, wait = 0) {
    stop()
    display(clamp(i, 0, frames.length - 1), wait)
  }
  for (const b of controls) b.disabled = true
  notice.textContent = '雨雲レーダーを取得中…'
  status('取得中')
  el('rRetry').onclick = () => showRadar(city, cities, status, pointStatus)
  const result = await Promise.allSettled([
    ...catalogs.map((url) => request(url, parseTimes)),
    loadMap(cities),
  ])
  if (disposed) return
  result.forEach((r, i) => {
    if (r.status === 'rejected')
      sourceErrors.push({ name: ['実況時刻', '予測時刻', '背景地図'][i], message: r.reason.message })
  })
  geo = result[2].value
  ;({ frames, latest } = timeline(result.slice(0, 2).map((r) => r.value || [])))
  if (!frames.length || !geo) {
    el('arrivalText').textContent = '降水予測を取得不可'
    el('retryEcho').hidden = false
    el('retryEcho').onclick = () => showRadar(city, cities, status, pointStatus)
    notice.textContent = '雨雲レーダー 取得不可'
    draw(canvas, view(), geo, city, [])
    report()
    return
  }
  for (const b of controls) b.disabled = false
  el('radarReceipt').textContent =
    '気象庁　配信時刻一覧 ' + jst().slice(5).replace('-', '/').replace('T', ' ') + ' 取得'
  slider.max = frames.length - 1
  const label = (i) => frames[i].time.slice(11)
  el('rStart').textContent = label(0)
  el('rEnd').textContent = label(frames.length - 1)
  if (latest > 0 && latest < frames.length - 1) {
    const fraction = (100 * latest) / (frames.length - 1)
    slider.style.setProperty('--analysis', fraction + '%')
    if (fraction >= 15 && fraction <= 85) {
      el('rMiddle').textContent = label(latest) + ' 実況'
      el('rMiddle').style.left = fraction + '%'
    }
  }
  slider.oninput = () => go(+slider.value, 120)
  el('rBack').onclick = () => go(index - 1)
  el('rNext').onclick = () => go(index + 1)
  const checked = Date.now()
  el('rNow').onclick = () => {
    if (Date.now() - checked >= 5 * 60000) showRadar(city, cities, status, pointStatus)
    else go(latest)
  }
  play.onclick = () => {
    if (document.body.classList.contains('hasWarnings')) return
    if (playing) {
      stop()
      if (!loaded) go(index)
      return
    }
    playing = true
    play.textContent = 'Ⅱ 停止'
    if (loaded) display((index + 1) % frames.length)
  }
  function move(dx, dy) {
    const scale = 256 * 2 ** zoom
    center = [clamp(center[0] + dx / scale, west, east), clamp(center[1] + dy / scale, north, south)]
  }
  function magnify(amount) {
    zoom = clamp(zoom + amount, 6, 12)
    go(index, 80)
  }
  el('rMinus').onclick = () => magnify(-1)
  el('rPlus').onclick = () => magnify(1)
  el('rReset').onclick = () => {
    center = home
    zoom = 9
    go(index)
  }
  canvas.onkeydown = (e) => {
    const delta = { ArrowRight: [75, 0], ArrowLeft: [-75, 0], ArrowDown: [0, 75], ArrowUp: [0, -75] }[e.key]
    if (delta) {
      e.preventDefault()
      move(...delta)
      go(index, 90)
    }
    if (e.key === '+' || e.key === '-') magnify(e.key === '+' ? 1 : -1)
  }
  canvas.onpointerdown = (e) => {
    if (finger || e.button !== 0) return
    stop()
    canvas.setPointerCapture(e.pointerId)
    finger = e
  }
  canvas.onpointermove = (e) => {
    if (finger?.pointerId !== e.pointerId) return
    controller?.abort()
    clearTimeout(delay)
    move(finger.clientX - e.clientX, finger.clientY - e.clientY)
    finger = e
    const v = view()
    draw(
      canvas,
      v,
      geo,
      city,
      currentView?.zoom === zoom
        ? visible.map((t) => ({ ...t, x: t.x + currentView.left - v.left, y: t.y + currentView.top - v.top }))
        : [],
    )
  }
  canvas.onlostpointercapture = (e) => {
    if (finger?.pointerId === e.pointerId) {
      finger = null
      go(index)
    }
  }
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) stop()
    },
    { signal: events.signal },
  )
  let width = canvas.clientWidth,
    height = canvas.clientHeight
  observer = new ResizeObserver(() => {
    if (width === canvas.clientWidth && height === canvas.clientHeight) return
    width = canvas.clientWidth
    height = canvas.clientHeight
    go(index, 90)
  })
  observer.observe(canvas)
  await display(Math.max(0, latest))
  if (disposed) return
  const jump = el('jumpEcho'),
    retry = el('retryEcho')
  retry.onclick = () => showRadar(city, cities, status, pointStatus)
  const { levels, errors } =
    latest < 0 ? { levels: [], errors: [] } : await samplePoint(city, frames, latest, events.signal)
  if (disposed) return
  const update = () => {
    const echo = firstEcho(frames, levels, Date.now())
    const unavailable = latest < 0 || !levels.some(Number.isInteger)
    const label = unavailable ? '地点の降水域を取得不可' : echo.text
    el('arrivalText').textContent = label
    el('arrival').classList.toggle('wet', !!echo.level)
    jump.hidden = !echo.level
    retry.hidden = !(
      errors.length ||
      unavailable ||
      Date.now() - checked >= 300000 ||
      label.includes('必要') ||
      label.includes('取得不可')
    )
    jump.onclick = () => {
      center = home
      zoom = 10
      go(echo.index)
    }
  }
  pointStatus(
    errors.length || latest < 0 ? '取得不可' : '取得済み',
    errors.join('\n') || (latest < 0 ? '実況時刻なし' : ''),
  )
  update()
  expiry = setInterval(update, 30000)
}
