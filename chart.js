import { el, fmt, signed, tone, dateLabel } from './shared.js?v=3.0'
import { valid, wind } from './weather.js?v=3.0'
import { weather, icon } from './icons.js?v=3.0'
import { statuses, charm, pressureSummary } from './pressure.js?v=3.0'

function pressureCell(row) {
  const { level, incomplete, time } = row
  const status = statuses[level]
  if (!status) return '—'
  const label = time.slice(11) + ' ' + status.name + ' ' + status.advice + (incomplete ? '（一部欠測）' : '')
  return `<button class="hourCharm pressure-${level}" aria-label="${label}" title="${status.advice}">
    ${charm(level)}<b>${status.name}</b>${incomplete ? '<sup>*</sup>' : ''}</button>`
}

function pressureGuide() {
  return `<details class="pressureGuide"><summary>気圧と体調の目安</summary>
   <p>選んだ時刻と前後6時間の気圧を比べ、最も大きな変化で判定します。体調への影響には個人差があります。</p>
   ${statuses.map((status, i) => `<div>${pressureSummary(i)}<small>${status.threshold}</small></div>`).join('')}
   </details>`
}

const x = (i) => ((i + 0.5) * 100) / 24
const line = (a, b, c, d, color, dash = '') =>
  `<line x1="${a}%" x2="${b}%" y1="${c}" y2="${d}" stroke="${color}" stroke-dasharray="${dash}"/>`
const dataRows = [
  ['天気', '', (r) => weather(r.code, r.night, 22).pic],
  [
    '気温',
    '°C',
    (r) =>
      `<b class="${r.temp >= 30 ? 'hot' : r.temp <= 5 && valid(r.temp) ? 'cold' : ''}">${fmt(r.temp, 1)}</b>`,
  ],
  ['気圧', 'hPa', (r) => fmt(r.pressure, 1)],
  ['降水確率', '%', (r) => fmt(r.prob) + (r.probCount > 0 && r.probCount < 3 ? '*' : '')],
  ['雨量', 'mm', (r) => fmt(r.rain, 1)],
  ['湿度', '%', (r) => fmt(r.rh)],
  [
    '風向',
    '',
    (r) =>
      valid(r.direction)
        ? `<span class="arrow" style="transform:rotate(${r.direction + 180}deg)">↑</span>${wind(r.direction)}`
        : '—',
  ],
  ['風速', 'm/s', (r) => fmt(r.speed, 1)],
]
export function chart(day, now) {
  const rows = day.rows.map((r) => ({
    ...r,
    night:
      day.rise && day.set
        ? r.time < day.rise || r.time >= day.set
        : +r.time.slice(11, 13) < 6 || +r.time.slice(11, 13) >= 18,
  }))
  const here = rows.findIndex((r) => r.time === now)
  const init = here < 0 ? 0 : here
  const pressures = rows.map((r) => r.pressure).filter(valid)
  const lo = Math.min(...pressures),
    hi = Math.max(...pressures)
  const step = Math.max(1, Math.ceil((hi - lo + 0.6) / 5))
  const base = pressures.length ? Math.floor((hi + lo) / 2) - 3 * step : 0
  const y = (p) => 264 - (40 * (p - base)) / step
  const grid = el('grid')
  let svg = '',
    tags = '',
    path = '',
    fill = '',
    points = '',
    last = null
  const close = () => {
    if (last !== null) {
      fill += ' L' + x(last) + ' 282 Z '
      last = null
    }
  }
  for (let i = 0; i <= 6; i++) {
    const p = base + step * i
    svg += line(0, 100, y(p), y(p), 'var(--grid)')
    if (pressures.length) tags += `<span style="top:${y(p)}px">${fmt(p, 1)}</span>`
  }
  rows.forEach((r, i) => {
    svg += line(x(i), x(i), 0, 282, 'var(--grid)')
    if (!valid(r.pressure)) {
      close()
      return
    }
    const pt = x(i) + ' ' + y(r.pressure)
    path += (last === null ? 'M' : 'L') + pt + ' '
    fill += (last === null ? 'M' + x(i) + ' 282 ' : '') + 'L' + pt + ' '
    points += `<circle cx="${x(i)}%" cy="${y(r.pressure)}" r="3.3" fill="var(--panel)" stroke="#4494ff" stroke-width="2"/>`
    last = i
  })
  close()
  const p = rows[here]?.pressure
  if (valid(p)) {
    svg += line(0, 100, y(p), y(p), '#4889ff', '3 4')
    tags += `<strong style="top:${y(p)}px">${fmt(p, 1)}</strong>`
  }
  const col = (fn, cls = '') =>
    rows
      .map((r, i) => `<div class="cell ${cls} ${i === here ? 'now' : ''}" data-i="${i}">${fn(r, i)}</div>`)
      .join('')
  grid.innerHTML = `<div class="graph">
  <div class="area"><svg width="100%" height="282">
  <defs><linearGradient id="fade" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#296aff" stop-opacity=".42"/><stop offset="1" stop-color="#296aff" stop-opacity=".02"/></linearGradient></defs>
  ${svg}<svg width="100%" height="282" viewBox="0 0 100 282" preserveAspectRatio="none">
  <path d="${fill}" fill="url(#fade)"/><path d="${path}" fill="none" stroke="#408aff" stroke-width="2.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>${points}
  </svg>
  <div id="cross"></div><div id="hline"></div><div id="tip" hidden></div>
  ${pressures.length ? '' : '<span class="empty">気圧データなし</span>'}
  </div><div class="axis">${tags}</div></div>
  <div class="row bands"><div class="label">体調目安</div>${col(pressureCell)}</div>
  <div class="row times" id="hourly"><div class="label">時刻 <small>JST</small></div>${col((r, i) => i + '時')}</div>
  ${dataRows.map(([name, unit, fn]) => `<div class="row"><div class="label">${name}<small>${unit}</small></div>${col(fn)}</div>`).join('')}`
  el('readout').innerHTML = pressureGuide() + '<span>* 一部の時間・モデルが欠測　— データなし</span>'
  function inspect(i, tooltip) {
    const r = rows[i],
      change = r.pressure - rows[i - 1]?.pressure
    const diff = [r.pressure, rows[i - 1]?.pressure].every(valid) ? change : null
    el('quote').innerHTML =
      `<strong>${fmt(r.pressure, 1)}</strong> hPa <span class="${tone(diff)}">前時比 ${signed(diff)}</span><span class="space"></span><small>${i === here ? '現在 ・ ' : ''}${r.time.slice(11)}</small>`
    const wx = weather(r.code, r.night)
    el('key').innerHTML = pressureSummary(r.level, r.incomplete) + '<small>海面更正気圧 ・ 1時間足</small>'
    el('cross').style.left = x(i) + '%'
    el('hline').hidden = !valid(r.pressure)
    if (valid(r.pressure)) el('hline').style.top = y(r.pressure) + 'px'
    grid.querySelectorAll('.selected').forEach((c) => c.classList.remove('selected'))
    grid.querySelectorAll('[data-i="' + i + '"]').forEach((c) => c.classList.add('selected'))
    const tip = el('tip')
    tip.hidden = !tooltip
    if (tooltip) {
      tip.innerHTML = `<b>${r.time.slice(5, 10)}　${r.time.slice(11)}</b><br>${wx.pic} ${wx.name}　${fmt(r.temp, 1)}°C<br>気圧　${fmt(r.pressure, 1)} hPa<br>降水　${fmt(r.prob)}% ／ ${fmt(r.rain, 1)} mm`
      const area = grid.querySelector('.area').getBoundingClientRect()
      const pos = (area.width * x(i)) / 100
      const box = el('scroll').getBoundingClientRect()
      const left = box.left - area.left + 4,
        right = box.right - area.left - 188
      tip.style.left =
        Math.max(left, Math.min(right, area.left + pos + 200 > box.right ? pos - 195 : pos + 10)) + 'px'
    }
  }
  inspect(init, false)
  for (const button of grid.querySelectorAll('.hourCharm')) {
    button.onfocus = () => inspect(+button.closest('[data-i]').dataset.i, false)
  }
  grid.onpointermove = (e) => {
    if (e.pointerType !== 'touch') select(e, true)
  }
  grid.onclick = (e) => {
    const cell = e.target.closest('[data-i]')
    if (cell) inspect(+cell.dataset.i, false)
    else select(e, true)
  }
  grid.onpointerleave = (e) => {
    if (e.pointerType !== 'touch') inspect(init, false)
  }
  function select(e, show) {
    const rect = grid.querySelector('.area').getBoundingClientRect()
    const i = Math.floor(((e.clientX - rect.left) / rect.width) * 24)
    if (i >= 0 && i < 24) inspect(i, show && e.clientY < rect.bottom)
  }
  const scroll = el('scroll')
  if (scroll.dataset.date !== day.date) {
    scroll.dataset.date = day.date
    const cell = grid.querySelector('.times .cell')
    const size = cell.getBoundingClientRect().width
    const count = Math.floor((scroll.clientWidth - grid.querySelector('.axis').offsetWidth) / size)
    scroll.scrollLeft = Math.max(0, init - Math.floor(count * 0.45)) * size
  }
}
export function week(days) {
  el('weekly').innerHTML = `<h2>${icon('calendar')}週間予報<small>最高気温の前日差</small></h2>
 <div class="week"><div><small>日付</small><small>天気</small><small>最高 / 最低</small><small>前日差</small><small>降水</small><small class="pressureHeader">気圧と体調の目安</small></div>
 ${days
   .map(
     (
       d,
       i,
     ) => `<div><span>${i === 0 ? '今日' : i === 1 ? '明日' : dateLabel(d.date)}</span><span>${weather(d.code).pic}</span>
 <span><b class="hot">${fmt(d.high)}°</b> / <b class="cold">${fmt(d.low)}°</b></span>
 <span class="${tone(d.diff)}">${signed(d.diff)}</span><span class="cold">${fmt(d.prob)}%</span>${pressureSummary(d.level, d.incomplete)}</div>`,
   )
   .join('')}</div>`
}
