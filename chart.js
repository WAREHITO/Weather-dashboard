import { pane, weekRange } from './glance.js?v=5.0.1'
import { el, fmt, signed, tone, dateLabel } from './shared.js?v=5.0.1'
import { valid, wind, jst } from './weather.js?v=5.0.1'
import { weather, icon } from './icons.js?v=5.0.1'
import { statuses, charm, pressureSummary } from './pressure.js?v=5.0.1'
import { trend, windows, summaryText, timeline, nightAt } from './outlook.js?v=5.0.1'
import { segments, interval } from './decision.js?v=5.0.1'

const dataRows = [
  ['天気', '', (r) => weather(r.code, r.night, 24).pic],
  ['気温', '°C', (r) => '<b>' + fmt(r.temp, 1) + '</b>'],
  ['降水', '%', (r) => fmt(r.prob) + (r.probCount > 0 && r.probCount < 3 ? '*' : '')],
  ['雨量', 'mm', (r) => fmt(r.rain, 1)],
  ['気圧', 'hPa', (r) => fmt(r.pressure, 1)],
  ['湿度', '%', (r) => fmt(r.rh)],
  ['風向', '', (r) => wind(r.direction)],
  ['風速', 'm/s', (r) => fmt(r.speed, 1)],
]
function band(g) {
  const s = statuses[g.level],
    count = g.end - g.start
  const style = `grid-column:span ${count}`
  if (!s) return `<div style="${style}" class="band unknown"><span>不明</span></div>`
  const stage = s.name + (g.partial ? '*' : '')
  return `<div class="band pressure-${g.level} ${count <= 2 ? 'short' : ''} ${count === 1 ? 'single' : ''}" style="${style}" data-start="${g.start}" aria-label="${g.start}時から${g.end}時まで 気圧 ${stage}">
  <span><span class="symbol">${charm(g.level)}<b>${s.arrow}</b></span><strong><small>${g.start}時〜</small>気圧 <span>${stage}</span></strong></span></div>`
}

// Place boundaries at the same fractional positions as the hourly grid.
// Midnight needs the previous day's last sample. Do not infer a start through gaps.
function onset(g, rows, previousHour) {
  const previous = g.start === 0 ? previousHour : rows[g.start - 1]
  if (
    !statuses[g.level] ||
    !statuses[previous?.level] ||
    previous.level === g.level ||
    previous.incomplete ||
    rows[g.start].incomplete
  )
    return ''
  const name = statuses[g.level].name
  return `<div class="onset ${g.end - g.start === 1 ? 'single' : ''}" data-start="${g.start}" style="left:${(g.start * 100) / 24}%;width:${((g.end - g.start) * 100) / 24}%"><b>${g.start}時<span>気圧 <span>${name}</span></span></b></div>`
}

function pressureGuide() {
  return (
    '<details class="pressureGuide"><summary>気圧変化の区分</summary><p>各正時と前後6時間の各正時を比較。時間順の差を0.1 hPa単位に丸め、変化幅が最大のものを採用します。同幅なら低下を優先します。</p>' +
    statuses
      .map((s, i) => '<div>' + pressureSummary(i) + '<small>' + s.threshold + '</small></div>')
      .join('') +
    '</details>'
  )
}
let locked
export function resetSelection() {
  locked = null
}
export function focusHour(day, current) {
  const pin = day.rows.findIndex((row) => row.time === locked)
  if (pin !== -1) return pin
  const hour = day.rows.findIndex((row) => row.time === current)
  return hour === -1 ? 9 : hour
}
export function chart(day, now, selected, comparison = [], onPin = () => {}) {
  const rows = day.rows.map((r) => ({ ...r, night: nightAt(day, r) }))
  const here = rows.findIndex((r) => r.time === now)
  const init = here === -1 ? 9 : here
  const scroll = el('scroll'),
    grid = el('grid')
  const compact = document.body.classList.contains('compact')
  const width = scroll.clientWidth - parseFloat(getComputedStyle(grid).getPropertyValue('--label'))
  const groups = segments(rows)
  const transitions = groups.map((g) => onset(g, rows, day.previousHour)).join('')
  // Expand every column equally so single-hour labels fit without distorting time.
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
  const minWidth = Math.ceil(
    Math.max(
      48,
      ...groups.map((g) => {
        const letters = (statuses[g.level]?.name.length || 0) + (g.partial ? 1 : 0)
        return g.end - g.start === 1
          ? rem * Math.max(3.5, letters * 0.875 + 0.6)
          : (rem * (letters * 0.875 + 3.1)) / (g.end - g.start)
      }),
    ),
  )
  const count = Math.max(
    1,
    Math.min(document.body.classList.contains('half') ? 12 : 24, Math.floor(width / minWidth)),
  )
  grid.style.width = 'calc(var(--label) + ' + 24 * Math.max(minWidth, width / count) + 'px)'
  const top = transitions ? Math.ceil(rem * (groups.some((g) => g.end - g.start === 1) ? 3.8 : 2.8)) : 0
  const height = (document.body.classList.contains('wide') ? 320 : compact ? 160 : 244) + top
  const pressures = rows.map((r) => r.pressure).filter(valid)
  const lo = Math.min(...pressures, ...comparison),
    hi = Math.max(...pressures, ...comparison)
  const step = [1, 2, 3, 5, 10, 20, 50].find((v) => hi - lo <= 5 * v) || 50
  const base = pressures.length ? Math.round((lo + hi) / 2) - 3 * step : 0
  const x = (i) => (100 * i) / 24
  const y = (p) => height - 16 - ((height - top - 32) * (p - base)) / (6 * step)
  const line = (x1, x2, y1, y2) =>
    `<line x1="${x1}%" x2="${x2}%" y1="${y1}" y2="${y2}" stroke="var(--grid)"/>`
  let svg = '',
    tags = '',
    path = '',
    dots = ''
  for (let i = 0; i <= 6; i++) {
    const p = base + step * i
    svg += line(0, 100, y(p), y(p))
    if (pressures.length) tags += '<span style="top:' + (100 * y(p)) / height + '%">' + fmt(p) + '</span>'
  }
  rows.forEach((r, i) => {
    svg += line(x(i), x(i), top, height)
    if (!valid(r.pressure)) return
    path += (valid(rows[i - 1]?.pressure) ? 'L' : 'M') + x(i) + ' ' + y(r.pressure) + ' '
    if (!valid(rows[i - 1]?.pressure) && !valid(rows[i + 1]?.pressure))
      dots += '<circle cx="' + x(i) + '%" cy="' + y(r.pressure) + '" r="3" fill="var(--line)"/>'
  })
  const col = (fn) =>
    rows.map((r, i) => '<div class="cell" data-i="' + i + '">' + fn(r, i) + '</div>').join('')
  const marks =
    here < 0
      ? ''
      : `<div id="liveLine" class="${here === 23 ? 'end' : ''}" style="left:${x(here + Number(jst().slice(14)) / 60)}%"><b>現在</b></div>`
  grid.innerHTML = `<div class="graph"><div class="area" style="height:${height}px;--onset-top:${top}px"><svg aria-hidden="true" width="100%" height="${height}">
 ${svg}<svg width="100%" height="${height}" viewBox="0 0 100 ${height}" preserveAspectRatio="none">
 <path d="${path}" fill="none" stroke="var(--line)" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>${dots}</svg>
 ${transitions}${marks}<div id="cross"><b></b></div><i class="point" hidden></i>${pressures.length ? '' : '<span class="empty">気圧データなし</span>'}</div><div class="axis" aria-label="気圧 hPa">${tags}</div></div>
 <div class="row bands"><div class="label">気圧<br>変化</div>${groups.map(band).join('')}</div>
 ${pane(rows, 'temp')}${pane(rows, 'rain')}
 <div class="row times" id="hourly"><div class="label">時刻 JST</div>${col((r, i) => '<button aria-label="' + r.time.replace('T', ' ') + ' を選択">' + i + '時</button>')}</div>
 ${dataRows.map(([name, unit, fn], j) => '<div class="row ' + (j > 2 ? 'extra' : '') + '"><div class="label">' + name + '<small>' + unit + '</small></div>' + col(fn) + '</div>').join('')}`
  // Hide partial callouts at the scroll edges, retaining their boundary lines.
  const labels = grid.querySelectorAll('.onset b')
  const align = () => {
    const boundary = grid.querySelector('.axis').getBoundingClientRect().right
    const edge = scroll.getBoundingClientRect().right
    const visible = [...labels].map((label) => {
      const box = label.getBoundingClientRect()
      return box.left >= boundary - 1 && box.right <= edge + 1
    })
    labels.forEach((label, i) => (label.style.visibility = visible[i] ? 'visible' : 'hidden'))
  }
  scroll.onscroll = align
  const opened = el('readout').querySelector('details')?.open
  el('readout').innerHTML =
    '<div class="fine">降水確率・雨量は各時刻から１時間　* 一部欠測</div>' + pressureGuide()
  if (opened) el('readout').querySelector('details').open = true
  let active = -1
  const indexOfLock = () => rows.findIndex((r) => locked === r.time)
  function inspect(i) {
    if (active === i || !rows[i]) return
    active = i
    const r = rows[i],
      wx = weather(r.code, r.night)
    const cross = el('cross')
    cross.style.left = x(i) + '%'
    cross.classList.toggle('end', i === 23)
    const point = grid.querySelector('.point')
    point.hidden = !valid(r.pressure) || (i === here && indexOfLock() < 0)
    if (!point.hidden) {
      point.style.left = x(i) + '%'
      point.style.top = y(r.pressure) + 'px'
    }
    cross.hidden = i === here && indexOfLock() < 0
    cross.querySelector('b').textContent = '選択 ' + i + '時'
    const prev = rows[i - 1]?.pressure
    const diff = valid(prev) && valid(r.pressure) ? signed(r.pressure - prev) : '—'
    grid.querySelectorAll('.selected').forEach((n) => n.classList.remove('selected'))
    grid.querySelectorAll('[data-i="' + i + '"]').forEach((n) => n.classList.add('selected'))
    el('selected').innerHTML =
      '<b>' +
      dateLabel(day.date) +
      ' ' +
      i +
      '時　' +
      wx.name +
      ' ' +
      fmt(r.temp, 1) +
      '°</b><span>気圧 ' +
      fmt(r.pressure, 1) +
      ' hPa　前時比 ' +
      diff +
      '　' +
      (statuses[r.level]
        ? '気圧 ' + statuses[r.level].arrow + ' ' + statuses[r.level].name + (r.incomplete ? '*' : '')
        : '気圧 判定不可') +
      '</span><span>' +
      interval(r) +
      ' 降水 ' +
      fmt(r.prob) +
      '%　' +
      fmt(r.rain, 1) +
      ' mm</span>'
    el('selected').hidden = compact && i === here && !locked
    selected(r)
  }
  const show = (i) => {
    i = Math.max(0, Math.min(23, i))
    locked = rows[i].time
    onPin()
    active = -1
    inspect(i)
    const cell = el('hourly').children[i + 1],
      left = (grid.querySelector('.area').clientWidth * i) / 24
    if (left < scroll.scrollLeft || left + cell.offsetWidth > scroll.scrollLeft + width)
      scroll.scrollLeft = left - width / 2
  }
  function locate(e) {
    if (e.target.closest('.label,.axis,.scale')) return -1
    const box = grid.querySelector('.area').getBoundingClientRect()
    return Math.floor((24 * (e.clientX - box.left)) / box.width)
  }
  grid.onclick = (e) => {
    const cell = e.target.closest('[data-i]')
    const i = cell ? +cell.dataset.i : locate(e)
    if (i >= 0) show(i)
  }
  grid.onpointermove = (e) => {
    if (!compact && e.pointerType === 'mouse' && indexOfLock() < 0) inspect(locate(e))
  }
  grid.onpointerleave = () => {
    if (indexOfLock() < 0 && !compact) inspect(init)
  }
  const key = (e) => {
    let i
    if (e.key === 'ArrowLeft') i = active - 1
    else if (e.key === 'ArrowRight') i = active + 1
    else if (e.key === 'Home') {
      el('nowButton').click()
      el('scroll').focus()
      return
    } else if (e.key === 'Escape') {
      locked = null
      onPin()
      active = -1
      inspect(init)
      return
    } else return
    e.preventDefault()
    show(i)
    if (e.target.closest('button'))
      el('hourly').children[active + 1].querySelector('button').focus({ preventScroll: true })
  }
  scroll.onkeydown = key
  el('pickHour').onchange = () => show(+el('pickHour').value)
  el('earlier').onclick = () => show(active - 1)
  el('later').onclick = () => show(active + 1)
  inspect(indexOfLock() >= 0 ? indexOfLock() : init)
  if (scroll.clientWidth && scroll.dataset.date !== day.date) {
    scroll.dataset.date = day.date
    scroll.scrollLeft =
      (Math.max(0, active - (compact ? Number(count > 3) : Math.floor(count * 0.27))) *
        grid.querySelector('.area').clientWidth) /
      24
  }
  align()
}
export function week(days) {
  const root = el('weekly')
  const open = new Set([...root.querySelectorAll('details[open]')].map((d) => d.dataset.date))
  const offsets = new Map(
    [...root.querySelectorAll('details[open] .hourStrip')].map((n) => [
      n.closest('details').dataset.date,
      n.scrollLeft,
    ]),
  )
  const temps = days.flatMap((d) => d.rows.map((r) => r.temp)).filter(valid)
  const scale = [Math.min(...temps), Math.max(...temps)]
  root.innerHTML =
    `<h2>${icon('calendar')}週間予報</h2>${weekRange(days)}<p>最高 / 最低・前日差・最大降水確率・気温推移</p><div class="weekList">` +
    days
      .map((d, i) => {
        const groups = segments(d.rows),
          peak = groups.find((g) => g.level === d.level)
        const rise = groups.some((g) => g.level === 1) && d.level > 1
        const wx = weather(d.code)
        const incomplete = d.rows.some((r) => r.probCount < 3 || !valid(r.prob))
        const periods = windows(d.rows)
        return `<details data-date="${d.date}" ${open.has(d.date) ? 'open' : ''}><summary>
       <span class="weekDate">${i === 0 ? '今日' : i === 1 ? '明日' : dateLabel(d.date)}</span>${wx.pic}
       <span class="minmax"><b class="hot">${fmt(d.high)}°</b> / <b class="cold">${fmt(d.low)}°</b></span>
       <span class="${tone(d.diff)}">${signed(d.diff)}°</span>
       <span class="chance">降水 ${fmt(d.prob)}%${incomplete ? '*' : ''}</span>
       <span class="rainWindow ${periods.length ? 'wet' : ''}">${summaryText(d.rows, periods)}</span>
       <span class="miniTrend">${trend(d.rows, scale)}</span>
       <span class="weekPressure">${pressureSummary(d.level, d.incomplete)} ${peak ? peak.start + '時〜' : ''} ${rise ? '・気圧 ↑ 上昇注意あり' : ''}</span>
      </summary><div class="weekBody">
      ${timeline(d, periods)}
      <div class="weekPhase"><b>気圧の時間帯</b>${groups.map((g) => '<span>' + g.start + '–' + g.end + '時 ' + pressureSummary(g.level, g.partial) + '</span>').join('')}</div>
      ${i < 2 ? '<button data-day="' + i + '">この日のチャートへ →</button>' : ''}</div></details>`
      })
      .join('') +
    '</div><p>降水量 0.1 mm/h 以上の予測を1時間単位で表示　* 一部欠測　— データなし</p>'
  for (const details of root.querySelectorAll('details')) {
    const strip = details.querySelector('.hourStrip')
    if (details.open) strip.scrollLeft = offsets.get(details.dataset.date) ?? 0
    details.ontoggle = () => {
      if (!details.open || offsets.has(details.dataset.date)) return
      // Show the first wet hour with context on narrow screens.
      strip.scrollLeft = (Math.max(0, Number(strip.dataset.start) - 2) * strip.scrollWidth) / 24
      if (strip.getBoundingClientRect().bottom > innerHeight - el('dock').offsetHeight)
        details.scrollIntoView({ block: 'start' })
    }
  }
}
