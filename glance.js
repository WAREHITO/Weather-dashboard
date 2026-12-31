import { statuses } from './pressure.js?v=5.0.1'
import { valid, clothes, addHours } from './weather.js?v=5.0.1'
import { fmt } from './shared.js?v=5.0.1'
import { icon } from './icons.js?v=5.0.1'
import { windows } from './outlook.js?v=5.0.1'

function when(time, today) {
  const date = time.slice(0, 10)
  const prefix =
    date === today
      ? '今日'
      : date === addHours(today + 'T00:00', 24).slice(0, 10)
        ? '明日'
        : +date.slice(5, 7) + '/' + +date.slice(8)
  return prefix + ' ' + +time.slice(11, 13) + '時'
}
export function nextWet(rows, today) {
  const group = windows(rows)[0]
  const limit = group?.start ?? rows.length
  const uncertain = rows.slice(0, limit).find((r) => valid(r.prob) && Math.round(r.prob) >= 50)
  const gap = rows.slice(0, limit).some((r) => !valid(r.rain))
  if (uncertain)
    return [
      '降水の可能性',
      when(uncertain.time, today),
      fmt(uncertain.prob) + '%' + (uncertain.probCount < 3 ? '*' : ''),
      rows.indexOf(uncertain) <= 3,
    ]
  if (!group) return ['降水', gap ? '一部欠測' : '0.1mm/h 未満', '週間予報内', false]
  const r = rows[limit]
  const name = limit === 0 ? group.kind + 'の予報' : gap ? group.kind + 'の予報*' : '次の' + group.kind
  return [
    name,
    when(r.time, today) + '台',
    fmt(r.prob) + '%' + (r.probCount < 3 ? '*' : '') + '・' + fmt(r.rain, 1) + 'mm',
    limit <= 3,
  ]
}
export function turning(rows, today) {
  const sample = rows.slice(0, 13)
  const start = sample[0].temp
  if (!valid(start) || sample.some((r) => !valid(r.temp))) return ['気温の推移', '一部欠測', '', false]
  const high = sample.reduce((a, b) => (a.temp >= b.temp ? a : b))
  const low = sample.reduce((a, b) => (a.temp <= b.temp ? a : b))
  const extreme = high.temp - start > start - low.temp ? high : low
  const change = extreme.temp - start
  const r = Math.abs(change) < 0.1 ? sample.at(-1) : extreme
  return [
    Math.abs(change) < 0.1 ? 'ほぼ横ばい' : change > 0 ? '気温 ↗' : '気温 ↘',
    fmt(r.temp, 1) + '℃',
    when(r.time, today),
    Math.abs(change) >= 7 || high.temp >= 35,
  ]
}
export function nextPressure(rows, today) {
  let previous = rows[0]
  if (!valid(previous?.level) || previous.incomplete) return ''
  const near = rows.slice(1, 49)
  for (const t of near) {
    if (!valid(t.level) || t.incomplete) return ''
    if (t.level >= 2 && t.level > previous.level)
      return when(t.time, today) + 'から気圧 ' + statuses[t.level].name
    // An improvement can be followed by a new worsening below the initial level.
    previous = t
  }
  return ''
}
export function glance(rows, today, blocked) {
  const r = rows[0]
  const wet = nextWet(rows, today)
  const temp = turning(rows, today)
  const outfit = clothes(r)
  const coat = outfit[0][1],
    sleeve = outfit[3][1]
  const wear = ['服装の目安', coat === '不要' ? sleeve : coat, coat === '不要' ? '' : sleeve, false]
  const items = [
    ['drop', wet],
    ['chart', temp],
  ]
  if (!blocked && wear[1]) items.push(['shirt', wear])
  const priority = blocked ? -1 : items.findIndex(([, a]) => a[3])
  return items
    .map(
      ([key, [title, value, note]], i) =>
        `<div class="cue ${priority === i ? 'emphasis' : ''}"><span>${icon(key, 16)}${title}</span><b>${value}</b><small>${note}</small></div>`,
    )
    .join('')
}

// One common zero-based hour axis. Missing samples break the line.
export function curve(values, lo, hi, height, offset = 0) {
  const span = hi - lo
  const y = (v) => (span > 0 ? 5 + ((height - 10) * (hi - v)) / span : height / 2)
  const path = values
    .map((v, i) =>
      valid(v) ? (valid(values[i - 1]) ? 'L' : 'M') + (i + offset) + ' ' + y(v).toFixed(2) : '',
    )
    .join(' ')
  return `<path d="${path}" vector-effect="non-scaling-stroke" stroke="currentColor" fill="none" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`
}
export function watchTrend(hours, time) {
  const start = hours?.findIndex((r) => r.time === time)
  if (!(start >= 0)) return ''
  const sample = hours.slice(start, start + 13)
  return (
    '<div class="wTrend">' +
    [
      ['temp', '気温', '°'],
      ['pressure', '気圧', ' hPa'],
    ]
      .map(([key, name, unit]) => {
        const a = sample.map((r) => r[key]),
          known = a.filter(valid)
        if (known.length < 2) return '<small>' + name + ' —</small>'
        const final = a[12]
        return `<small class="${key}"><svg aria-hidden="true" viewBox="0 0 12 30" preserveAspectRatio="none">${curve(a, Math.min(...known), Math.max(...known), 30)}</svg><b aria-label="12時間後の${name}">${fmt(final, 1)}${unit}</b></small>`
      })
      .join('') +
    '</div>'
  )
}
export function weekRange(days) {
  const temps = days.flatMap((d) => [d.high, d.low]).filter(valid)
  if (!temps.length) return ''
  const lo = Math.floor(Math.min(...temps)),
    hi = Math.ceil(Math.max(...temps))
  const y = (v) => (hi === lo ? 37 : 5 + (64 * (hi - v)) / (hi - lo))
  const lines = ['high', 'low']
    .map(
      (key) =>
        `<g class="${key}">${curve(
          days.map((d) => d[key]),
          lo,
          hi,
          74,
          0.5,
        )}</g>`,
    )
    .join('')
  const cell = (d, i) => {
    const label = i === 0 ? '今日' : i === 1 ? '明日' : +d.date.slice(5, 7) + '/' + +d.date.slice(8)
    const missing = d.rows.some((r) => !valid(r.prob) || r.probCount < 3)
    const dot = (v, k) => (valid(v) ? `<b class="${k}" style="top:${y(v)}px">${fmt(v)}°</b>` : '')
    return `<button data-week="${i}" aria-label="${label} 最高${fmt(d.high)}度 最低${fmt(d.low)}度 最大降水確率${fmt(d.prob)}% 時間別予報へ">
 <strong>${label}</strong><div>${dot(d.high, 'high')}${dot(d.low, 'low')}</div>
 <span><i style="height:${valid(d.prob) ? d.prob : 0}%"></i></span><small>${fmt(d.prob)}%${missing ? '*' : ''}</small></button>`
  }
  return `<div class="sevenKey"><span class="high">● 最高</span><span class="low">● 最低</span><span>▥ 最大降水確率</span></div>
 <div class="seven"><svg aria-hidden="true" viewBox="0 0 7 74" preserveAspectRatio="none">${lines}</svg>${days.map(cell).join('')}</div>`
}
export function pane(rows, key) {
  const heat = key === 'temp'
  const values = rows.map((r) => r[key]),
    known = values.filter(valid)
  const hi = heat ? Math.ceil(Math.max(...known)) : Math.max(1, Math.ceil(Math.max(...known)))
  const lo = heat ? Math.floor(Math.min(...known)) : 0
  const height = heat ? 74 : 50
  const scale = known.length
    ? hi === lo
      ? '<span>' + hi + '</span>'
      : '<span>' + hi + '</span><span>' + lo + '</span>'
    : '—'
  const line = heat
    ? `<svg viewBox="0 0 24 ${height}" preserveAspectRatio="none" aria-hidden="true">${curve(values, lo, hi, height)}</svg>`
    : ''
  const bars = values
    .map((v, i) => {
      const bar = heat
        ? `<i style="top:${hi === lo ? height / 2 : 5 + ((height - 10) * (hi - v)) / (hi - lo)}px"></i>`
        : `<b style="height:${v > 0 ? Math.max(2, Math.round((v / hi) * (height - 4))) : 0}px"></b>`
      return `<div data-i="${i}" class="${valid(v) ? '' : 'gap'}">${valid(v) ? bar : ''}</div>`
    })
    .join('')
  return `<div class="series ${key}" style="--ht:${height}px"><div class="scale"><small>${heat ? '°C' : 'mm'}</small>${scale}</div><div class="trace">${line}${bars}</div></div>`
}
