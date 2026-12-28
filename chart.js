import { el, fmt, signed, tone, dateLabel } from './shared.js?v=4.0'
import { valid, wind, jst } from './weather.js?v=4.0'
import { weather, icon } from './icons.js?v=4.0'
import { statuses, charm, pressureSummary } from './pressure.js?v=4.0'
import { segments, interval } from './decision.js?v=4.0'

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
  if (!s) return '<div style="grid-column:span ' + count + '" class="band unknown"><span>不明</span></div>'
  const label = '気圧 ' + s.name + (g.partial ? '*' : '')
  return `<div class="band pressure-${g.level} ${count === 1 ? 'single' : count === 2 ? 'pair' : ''}" style="grid-column:span ${count}" aria-label="${g.start}時から${g.end}時まで ${label}">
 <span>${charm(g.level)}<b>${s.arrow}</b><strong><small>${count > 2 ? g.start + '時〜 ' : ''}気圧</small>${count === 1 && s.name.length === 4 ? s.name.slice(0, 2) + '<span>' + s.name.slice(2) + '</span>' : s.name}${g.partial ? '*' : ''}</strong></span></div>`
}
function pressureGuide() {
  return (
    '<details class="pressureGuide"><summary>気圧変化の区分</summary><p>各正時とその前後６時間の最大差</p>' +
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
export function chart(day, now, selected, comparison = []) {
  const rows = day.rows.map((r) => ({
    ...r,
    night:
      day.rise && day.set
        ? r.time < day.rise || r.time >= day.set
        : +r.time.slice(11, 13) < 6 || +r.time.slice(11, 13) >= 18,
  }))
  const here = rows.findIndex((r) => r.time === now)
  const init = Math.max(here, 0)
  const scroll = el('scroll'),
    grid = el('grid')
  const compact = document.body.classList.contains('compact')
  const width = scroll.clientWidth - parseFloat(getComputedStyle(grid).getPropertyValue('--label'))
  const minWidth = 48
  const count = Math.max(
    1,
    Math.min(document.body.classList.contains('half') ? 12 : 24, Math.floor(width / minWidth)),
  )
  grid.style.width = 'calc(var(--label) + ' + 24 * Math.max(minWidth, width / count) + 'px)'
  const height = document.body.classList.contains('wide') ? 320 : compact ? 160 : 244
  const pressures = rows.map((r) => r.pressure).filter(valid)
  const lo = Math.min(...pressures, ...comparison),
    hi = Math.max(...pressures, ...comparison)
  const step = [1, 2, 3, 5, 10, 20, 50].find((v) => hi - lo <= 5 * v) || 50
  const base = pressures.length ? Math.round((lo + hi) / 2) - 3 * step : 0
  const x = (i) => (100 * i) / 24
  const y = (p) => height - 16 - ((height - 32) * (p - base)) / (6 * step)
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
    svg += line(x(i), x(i), 0, height)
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
      : `<div id="liveLine" style="left:${x(here + Number(jst().slice(14)) / 60)}%"><b>現在</b></div>`
  grid.innerHTML = `<div class="graph"><div class="area" style="height:${height}px"><svg aria-hidden="true" width="100%" height="${height}">
 ${svg}<svg width="100%" height="${height}" viewBox="0 0 100 ${height}" preserveAspectRatio="none">
 <path d="${path}" fill="none" stroke="var(--line)" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>${dots}</svg>
 ${marks}<div id="cross"><b></b></div><i class="point" hidden></i>${pressures.length ? '' : '<span class="empty">気圧データなし</span>'}</div><div class="axis" aria-label="気圧 hPa">${tags}</div></div>
 <div class="row bands"><div class="label">気圧<br>変化</div>${segments(rows).map(band).join('')}</div>
 <div class="row times" id="hourly"><div class="label">時刻 JST</div>${col((r, i) => '<button aria-label="' + r.time.replace('T', ' ') + ' を選択">' + i + '時</button>')}</div>
 ${dataRows.map(([name, unit, fn], j) => '<div class="row ' + (j > 2 ? 'extra' : '') + '"><div class="label">' + name + '<small>' + unit + '</small></div>' + col(fn) + '</div>').join('')}`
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
    active = -1
    inspect(i)
    const cell = el('hourly').children[i + 1],
      left = (grid.querySelector('.area').clientWidth * i) / 24
    if (left < scroll.scrollLeft || left + cell.offsetWidth > scroll.scrollLeft + width)
      scroll.scrollLeft = left - width / 2
  }
  function locate(e) {
    if (e.target.closest('.label,.axis')) return -1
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
  el('earlier').onclick = () => show(active - 1)
  el('later').onclick = () => show(active + 1)
  inspect(indexOfLock() >= 0 ? indexOfLock() : init)
  if (scroll.clientWidth && scroll.dataset.date !== day.date) {
    scroll.dataset.date = day.date
    scroll.scrollLeft =
      (Math.max(0, active - (compact ? 1 : Math.floor(count * 0.27))) *
        grid.querySelector('.area').clientWidth) /
      24
  }
}
export function week(days) {
  const root = el('weekly')
  const open = new Set([...root.querySelectorAll('details[open]')].map((d) => d.dataset.date))
  root.innerHTML =
    `<h2>${icon('calendar')}週間予報</h2><p>最高 / 最低・最高の前日差・最大降水確率</p><div class="weekList">` +
    days
      .map((d, i) => {
        const groups = segments(d.rows),
          peak = groups.find((g) => g.level === d.level)
        const rise = groups.some((g) => g.level === 1) && d.level > 1
        const wx = weather(d.code)
        const incomplete = d.rows.some((r) => r.probCount < 3 || !valid(r.prob))
        return `<details data-date="${d.date}" ${open.has(d.date) ? 'open' : ''}><summary>
   <span class="weekDate">${i === 0 ? '今日' : i === 1 ? '明日' : dateLabel(d.date)}</span>${wx.pic}
   <span><b class="hot">${fmt(d.high)}°</b> / <b class="cold">${fmt(d.low)}°</b></span>
   <span class="${tone(d.diff)}">${signed(d.diff)}°</span><span>降水 ${fmt(d.prob)}%${incomplete ? '*' : ''}</span>
   <span class="weekPressure">${pressureSummary(d.level, d.incomplete)} ${peak ? peak.start + '時〜' : ''} ${rise ? '・気圧 ↑ 上昇注意あり' : ''}</span>
   </summary><div class="weekBody"><b>${dateLabel(d.date)}　${wx.name}　気圧の時間帯</b>
   ${groups.map((g) => '<div>' + g.start + '–' + g.end + '時 ' + pressureSummary(g.level, g.partial) + '</div>').join('')}
   ${i < 2 ? '<button data-day="' + i + '">この日のチャートへ</button>' : ''}</div></details>`
      })
      .join('') +
    '</div><p>* 一部欠測　— データなし</p>'
}
