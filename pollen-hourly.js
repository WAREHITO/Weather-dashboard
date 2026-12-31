import { el, request, logFailure, failureReason } from './shared.js?v=5.0.1'

const source = 'https://wxtech.weathernews.com/opendata/v1/pollen'
const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)

// Spring/summer availability, MM-DD. Provider ranges for 2022–25 and
// observations in Hachioji and Shinjuku for 2026. See README for provenance.
const seasons = [
  ['02-03', '07-03'],
  ['02-07', '07-30'],
  ['01-16', '07-24'],
  ['01-18', '08-10'],
  ['01-23', '08-12'],
]
const medianStart = seasons.map(([start]) => start).sort()[Math.floor(seasons.length / 2)]
const latestEnd = seasons
  .map(([, end]) => end)
  .sort()
  .at(-1)

export function expectedOpening(day) {
  const monthDay = day.slice(5)
  // A missing day during the season is not evidence of next year's closure.
  if (monthDay > medianStart && monthDay <= latestEnd) return null
  const year = Number(day.slice(0, 4)) + Number(monthDay > latestEnd)
  const [month, date] = medianStart.split('-').map(Number)
  return year + '年' + month + '月' + date + '日'
}

export function parseHourly(csv, id, day) {
  const [header, ...rows] = csv.trim().split(/\r?\n/)
  if (header !== 'citycode,date,pollen') throw Error('花粉CSVの形式が異なります')
  const hours = Array(24).fill(null)
  const seen = new Set()
  for (const row of rows) {
    const [city, date, value, extra] = row.split(',')
    const hour = date?.match(/^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):00:00\+09:00$/)
    if (!hour || hour[1] !== day || city.padStart(5, '0') !== id || seen.has(hour[2]) || extra !== undefined)
      throw Error('地点・観測時刻または列数が不正です')
    seen.add(hour[2])
    if (value === '-9999' || value === '') continue
    if (!/^\d+(\.\d+)?$/.test(value) || !Number.isFinite(+value)) throw Error('花粉飛散数が不正です')
    hours[+hour[2]] = +value
  }
  return hours
}

function drawHours(hours, day) {
  const last = hours.findLastIndex((v) => v !== null)
  const count = hours.filter((v) => v !== null).length
  const max = Math.max(1, ...hours)
  const plot = el('wxPlot')
  el('wxResult').innerHTML = '<span></span><b></b>'
  plot.innerHTML = hours
    .map((v, i) => {
      const label = i + '時　' + (v === null ? '記録なし' : v + ' 個/cm²')
      return `<button type="button" aria-label="${label}" title="${label}"><i class="${v === null ? 'gap' : ''}" style="height:${v === null ? 100 : Math.max(2, (100 * v) / max)}%"></i></button>`
    })
    .join('')
  const show = (i) => {
    el('wxResult').firstChild.textContent =
      (day === today() ? '今日' : '過去') + '　' + i + '時' + (i === last ? ' ・ 最終記録' : '')
    el('wxResult').lastChild.textContent = hours[i] === null ? '記録なし' : hours[i] + ' 個/cm²'
    Array.from(plot.children).forEach((bar, j) => bar.setAttribute('aria-pressed', i === j))
  }
  Array.from(plot.children).forEach((bar, i) => (bar.onclick = () => show(i)))
  plot.onpointerdown = (event) => plot.setPointerCapture(event.pointerId)
  plot.onpointermove = plot.onpointerup = (event) => {
    if (!plot.hasPointerCapture(event.pointerId)) return
    const box = plot.getBoundingClientRect()
    show(Math.min(23, Math.max(0, Math.floor((24 * (event.clientX - box.left)) / box.width))))
  }
  show(last)
  el('wxCount').textContent =
    count + '時間分の記録　' + (count === 24 ? 'グラフをなぞって確認' : '斜線は記録なし')
  el('wxGraph').hidden = false
}

export function hourlyPanel() {
  const panel = el('wxPanel')
  panel.innerHTML = `<div class="pollenHeading"><strong id="wxPlace"></strong><span>時間別 ・ 日本時間</span></div>
    <div class="wxControls"><input type="date" id="wxDay" aria-label="時間別の観測日" min="2022-02-03"/>
    <button id="wxToday">今日</button></div>
    <div id="wxResult" aria-live="polite"></div>
    <div id="wxGraph" hidden><div id="wxPlot"></div>
    <div class="pollenMonths"><span>0時</span><span>6時</span><span>12時</span><span>18時</span></div>
    <small id="wxCount"></small></div>`
  const picker = el('wxDay')
  picker.value = picker.max = today()
  const gate = el('wxGate'),
    live = el('wxLive'),
    archive = el('pollenArchive')
  const cache = new Map()
  let selected,
    active = '',
    timer,
    sequence = 0,
    unlocked = ''
  const fresh = (data) => data && Date.now() - data.time < 15 * 60000

  function lock(label, estimate = null) {
    unlocked = ''
    live.hidden = true
    archive.open = el('pollenCalc').open = false
    gate.hidden = false
    el('gateLabel').textContent = label
    el('unlockDate').textContent = estimate ? 'アンロックは' + estimate + '頃です' : ''
  }

  async function load(id, day, force) {
    const key = id + '/' + day
    const cached = cache.get(key)
    if (!force && fresh(cached)) return cached
    const date = day.replaceAll('-', '')
    const url = source + '?' + new URLSearchParams({ citycode: id, start: date, end: date })
    try {
      const hours = await request(url, (csv) => parseHourly(csv, id, day), true, 8000)
      return { hours, time: Date.now() }
    } catch (error) {
      logFailure('時間別花粉 ' + id + ' ' + day, error.message)
      return { error, time: Date.now() }
    }
  }

  function remember(key, data) {
    if (cache.size >= 48) cache.delete(cache.keys().next().value)
    cache.set(key, data)
  }
  const noReport = (error) => error?.status === 404 && error.message.includes('data does not exist')
  function unavailable({ error, hours }) {
    if (error) return noReport(error) ? 'この日の配信データはありません' : failureReason(error.message)
    return hours.some((v) => v !== null) ? '' : 'この日の観測値はすべて欠測です'
  }

  function update(force = false) {
    if (!selected) return
    const id = selected.id,
      now = today(),
      current = id + '/' + now
    picker.max = now
    if (current !== unlocked) picker.value = now
    const day = picker.value,
      key = id + '/' + day
    el('wxPlace').textContent = selected.name + 'の花粉'
    if (!force && active === key && fresh(cache.get(current)) && fresh(cache.get(key))) return
    const turn = ++sequence
    clearTimeout(timer)
    active = ''
    if (unlocked !== current) lock('配信を確認中…')
    el('wxGraph').hidden = true
    if (!day || !picker.validity.valid) {
      if (unlocked !== current) lock('当日の配信を確認できません')
      el('wxResult').textContent = '2022年2月3日から今日までの日付を選んでください'
      return
    }
    el('wxResult').textContent = '観測記録を確認中…'
    active = key
    timer = setTimeout(async () => {
      // Always verify today's feed before exposing a historical selection.
      const latest = await load(id, now, force)
      if (turn !== sequence) return
      if (today() !== now) return update()
      remember(current, latest)
      const reason = unavailable(latest)
      if (reason) {
        const noData = !latest.error || noReport(latest.error)
        const estimate = noData && expectedOpening(now)
        lock(estimate ? '花粉データの配信待ち' : reason, estimate)
        return
      }
      unlocked = current
      gate.hidden = true
      live.hidden = false
      const data = day === now ? latest : await load(id, day, force)
      if (turn !== sequence) return
      if (today() !== now) return update()
      if (day !== now) remember(key, data)
      const missing = unavailable(data)
      if (missing) el('wxResult').textContent = missing
      else drawHours(data.hours, day)
    }, 250)
  }
  picker.onchange = () => update()
  el('wxToday').onclick = () => {
    picker.value = today()
    update()
  }
  new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting && !el('pollen').getClientRects().length) {
      archive.open = el('pollenCalc').open = false
      if (picker.value !== today()) {
        picker.value = today()
        update()
      }
    }
  }).observe(el('pollen'))
  return (city, force) => {
    selected = city
    update(force)
  }
}
