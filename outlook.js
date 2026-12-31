import { valid } from './weather.js?v=5.0.1'
import { fmt, dateLabel } from './shared.js?v=5.0.1'
import { weather } from './icons.js?v=5.0.1'

export function nightAt(day, r) {
  const h = Number(r.time.slice(11, 13))
  return day.rise && day.set ? r.time < day.rise || r.time >= day.set : h < 6 || h >= 18
}

export function dayPressure(day) {
  const h = day.rows.findIndex((r) => r.level === 4 && !r.incomplete)
  const missing = day.rows.some((r) => !valid(r.level) || r.incomplete)
  if (h === -1) return [missing ? '気圧 警戒の時間は不明' : 'この日の気圧 警戒なし', '']
  const prior = h ? day.rows[h - 1] : day.previousHour
  if (!valid(prior?.level) || prior.incomplete) return [h + '時に気圧 警戒', '開始不明']
  return [prior.level === 4 ? '0時も気圧 警戒が継続' : h + '時から気圧 警戒', missing ? '一部欠測' : '']
}

// The forecast supplies water-equivalent precipitation. Do not infer snow depth.
export function windows(rows) {
  const groups = []
  rows.forEach((r, h) => {
    if (!valid(r.rain) || r.rain < 0.1) return
    const kind = [71, 73, 75, 77, 85, 86].includes(r.code)
      ? '雪'
      : valid(r.code) && r.code >= 51
        ? '雨'
        : '降水'
    const last = groups.at(-1)
    if (last?.end === h) {
      last.end++
      // One uninterrupted event can include hours with an ambiguous weather code.
      if (last.kind === '降水') last.kind = kind
      else if (kind !== '降水' && kind !== last.kind) last.kind = '雨・雪'
    } else groups.push({ kind, start: h, end: h + 1 })
  })
  return groups
}
const range = (g) => g.kind + ' ' + g.start + '–' + g.end + '時'
export function summaryText(rows, groups = windows(rows)) {
  const gap = rows.some((r) => !valid(r.rain))
  if (groups.length)
    return (
      range(groups[0]) + (groups.length > 1 ? ' ほか' + (groups.length - 1) + '回' : '') + (gap ? '*' : '')
    )
  if (gap) return '降水時間 不明'
  const likely = rows.findIndex((r) => valid(r.prob) && Math.round(r.prob) >= 50)
  if (likely >= 0) return likely + '時台に降水の可能性'
  if (rows.some((r) => r.code >= 51)) return '降水時間 未確定'
  return '降水 0.1mm/h 未満'
}
export function trend(rows, [lo, hi]) {
  const span = Math.max(hi - lo, 1)
  const path = rows
    .map((r, i) =>
      !valid(r.temp)
        ? ''
        : (valid(rows[i - 1]?.temp) ? 'L' : 'M') + i * 4 + ' ' + (29 - (26 * (r.temp - lo)) / span),
    )
    .join(' ')
  if (!path.trim()) return '—'
  return `<svg viewBox="0 0 92 32" aria-hidden="true" preserveAspectRatio="none"><path d="${path}" fill="none" stroke="currentColor" vector-effect="non-scaling-stroke" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
}
export function timeline(day, groups) {
  const rows = day.rows
  const peak = Math.max(1, ...rows.map((r) => r.rain).filter(valid))
  const label = groups.length
    ? groups.map(range).join('　／　') + (rows.some((r) => !valid(r.rain)) ? '　* 一部欠測' : '')
    : summaryText(rows, groups)
  const steps = rows
    .map(
      (r, i) => `<div class="hourStep">
 <b>${i}時</b>${weather(r.code, nightAt(day, r), 23).pic}
 <span>${fmt(r.temp, 1)}°</span>
 <span class="hourChance">${fmt(r.prob)}%${r.probCount > 0 && r.probCount < 3 ? '*' : ''}</span>
 <span>${fmt(r.rain, 1)}</span></div>`,
    )
    .join('')
  const temps = rows.map((r) => r.temp).filter(valid)
  const lo = Math.min(...temps),
    hi = Math.max(...temps)
  const y = (t) => 9 + (52 * (hi - t)) / Math.max(hi - lo, 1)
  const line = rows
    .map((r, i) =>
      valid(r.temp) ? (valid(rows[i - 1]?.temp) ? 'L' : 'M') + (i + 0.5) + ' ' + y(r.temp) : '',
    )
    .join(' ')
  const points = rows
    .map((r, i) =>
      valid(r.temp) ? `<i style="left:${(100 * (i + 0.5)) / 24}%;top:${y(r.temp)}px"></i>` : '',
    )
    .join('')
  const bars = rows
    .map((r) =>
      valid(r.rain)
        ? `<span style="height:${r.rain >= 0.1 ? Math.max(2, (30 * r.rain) / peak) : 0}px"></span>`
        : '<span class="noAmount"></span>',
    )
    .join('')
  return `<div class="dailyHeader"><b>${dateLabel(day.date)}　${weather(day.code).name}</b><span>${label}</span></div>
 <div class="daySamples">${[6, 12, 18, 21].map((h) => `<span>${h}時 <b>${fmt(rows[h].temp, 1)}°</b></span>`).join('')}</div>
 <section class="dailyPlot" aria-label="${dateLabel(day.date)} 時間別予報">
 <div class="axisNames"><span>気温<br>°C</span><span>降水量</span><b>時刻</b><span>天気</span><span>気温</span><span>降水％</span><span>mm</span></div>
 <div class="hourStrip" data-start="${groups[0]?.start ?? 0}" tabindex="0" role="region" aria-label="0時から23時までの気温・降水確率・降水量">
 <div class="dayCanvas"><div class="tempPlot"><svg aria-hidden="true" width="100%" height="70" viewBox="0 0 24 70" preserveAspectRatio="none"><path d="${line}" fill="none" vector-effect="non-scaling-stroke" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/></svg>${points}</div>
 <div class="rainPlot" aria-hidden="true">${bars}</div><div class="stepList">${steps}</div></div></div></section>`
}
