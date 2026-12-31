import { statuses } from './pressure.js?v=5.0.1'
import { valid, addHours, moment } from './weather.js?v=5.0.1'
export function interval(r) {
  const end = addHours(r.time, 1)
  return (
    Number(r.time.slice(11, 13)) + '–' + (end.slice(11, 13) === '00' ? 24 : Number(end.slice(11, 13))) + '時'
  )
}
export function decide(rows, observed = false) {
  const [a, b] = rows
  if (!a || !b) return ['予報を確認中', '']
  const p = (r) => Math.round(r.prob)
  const describe = (r) =>
    interval(r) +
    ' ' +
    (valid(r.prob) ? p(r) + '%' + (r.probCount < 3 ? '（' + r.probCount + '系列）' : '') : '未取得')
  const both = rows.map(describe).join('・')
  if (rows.some((r) => !valid(r.prob) || r.probCount !== 3)) return ['傘の判断は保留', both]
  const peak = p(a) >= p(b) ? a : b
  const note = interval(peak) + 'の降水確率 ' + p(peak) + '%'
  if (rows.some((r) => [56, 57, 66, 67, 71, 73, 75, 77, 85, 86].includes(r.code)))
    return ['雪や凍結性の降水の可能性', note]
  if (p(peak) < 30 && (observed || rows.some((r) => r.rain > 0.1 || r.code >= 51)))
    return [observed ? '観測と予報に差があります' : '降水の予報にばらつき', note]
  if (p(peak) >= 30)
    return [
      rows.some((r) => r.speed >= 10)
        ? '強風時はレインコートを'
        : p(peak) >= 50
          ? '傘を持って出よう'
          : '折りたたみ傘があると安心',
      note,
    ]
  if (a.temp >= 35) return ['厳しい暑さに備えて', '気温 ' + a.temp.toFixed(1) + '°C']
  if (a.uv >= 6) return ['日焼け対策を', '紫外線指数 ' + a.uv.toFixed(1)]
  return ['傘の出番は少なそう', both]
}
export function upcoming(rows, ms) {
  const r = rows[0]
  if (!valid(r?.level) || r.incomplete) return ['気圧の変化　判定保留', '一部欠測']
  if (r.level === 4) return ['現在　気圧 警戒', '']
  let gap = false
  for (const t of rows.slice(1, 25)) {
    if (!valid(t.level) || t.incomplete) {
      gap = true
      continue
    }
    if (t.level !== 4) continue
    const time =
      (r.time.slice(0, 10) === t.time.slice(0, 10) ? '' : '明日 ') + Number(t.time.slice(11, 13)) + '時'
    if (gap) return [time + 'に気圧 警戒', '開始不明']
    const mins = Math.ceil((moment(t.time) - ms) / 60000)
    return [
      time + 'から気圧 警戒',
      'あと' + (mins >= 60 ? Math.floor(mins / 60) + '時間' : '') + (mins % 60 ? (mins % 60) + '分' : ''),
    ]
  }
  return [gap || rows.length < 25 ? '気圧 警戒の開始は不明' : '24時間以内の気圧 警戒なし', '']
}
export function segments(rows) {
  const groups = []
  rows.forEach((r, i) => {
    const last = groups.at(-1)
    const level = statuses[r.level] ? r.level : null
    if (last && last.level === level) {
      last.end = i + 1
      last.partial ||= !!r.incomplete
    } else groups.push({ level, start: i, end: i + 1, partial: !!r.incomplete })
  })
  return groups
}
