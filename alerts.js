import { warningNames, jst } from './weather.js?v=5.0.1'
import { excluded } from './coverage.js?v=5.0.1'
import { escapeText as esc, el } from './shared.js?v=5.0.1'

const types = ['大雨', '土砂災害', '高潮', '暴風・風雪', '波浪', '大雪', 'その他']
const codes = [
  ['03', '10', '33', '43'],
  ['09', '29', '39', '49'],
  ['08', '19', '38', '48'],
  ['02', '05', '13', '15', '32', '35'],
  ['07', '16', '37'],
  ['06', '12', '36'],
  ['14', '17', '20', '21', '22', '23', '24', '25', '26', '27'],
]
const rank = (label) =>
  label.endsWith('特別警報') ? 4 : label.endsWith('危険警報') ? 3 : label.endsWith('警報') ? 2 : 1
const compare = (a, b) =>
  a.issue - b.issue || a.control - b.control || Number(a.corrected) - Number(b.corrected)
const order = (a, b) => b.rank - a.rank || a.area.localeCompare(b.area) || a.code.localeCompare(b.code)
const signature = (a) => [a.office, a.area, a.type, a.code, a.status, a.issue, a.control].join('/')
export const stamp = (ms) =>
  Number.isFinite(ms) ? jst(ms).slice(5).replace('-', '/').replace('T', ' ') : '不明'
export function assessWarnings(input, city, previous = {}, at = Date.now()) {
  previous ??= {}
  const reports = {},
    missing = new Set(),
    history = [...(previous.history || [])]
  const last = previous.reports || {}
  const latest = {}
  for (const r of [input].flat()) {
    const type = Number(r?.dataTypeCode?.match?.(/^VPWW(5[5-9]|6[01])$/)?.[1])
    const issue = Date.parse(r?.reportDatetime),
      control = Date.parse(r?.controlDatetime || r?.reportDatetime)
    if (
      !type ||
      !Number.isFinite(issue) ||
      !Number.isFinite(control) ||
      !Array.isArray(r?.warning?.class20Items) ||
      (r.infoType && !['発表', '訂正'].includes(r.infoType)) ||
      Math.max(issue, control) > at + 60000
    ) {
      missing.add('電文の形式・時刻')
      continue
    }
    const meta = {
      type,
      issue,
      control,
      office: r.publishingOffice || '気象庁',
      headline: r.headlineText || '',
      corrected: r.infoType === '訂正',
    }
    if (!latest[type] || compare(meta, latest[type].meta) >= 0)
      latest[type] = { meta, items: r.warning.class20Items }
  }
  for (const [area, region] of Object.entries(city.areas)) {
    for (let type = 55; type <= 61; type++) {
      const key = area + '/' + type,
        old = last[key],
        entry = latest[type],
        name = region + '・' + types[type - 55]
      const matches = entry?.items.filter((x) => x?.areaCode === area) || []
      if (!matches.length && excluded[area]?.includes(type) && !old?.active?.length) continue
      const kinds = matches[0]?.kinds
      if (
        matches.length !== 1 ||
        !Array.isArray(kinds) ||
        !kinds.length ||
        (old && compare(entry.meta, old) < 0)
      ) {
        missing.add(name)
        if (old) reports[key] = { ...old, saved: true }
        continue
      }
      const meta = { ...entry.meta, area, region }
      const active = [],
        cleared = []
      let bad = false
      for (const k of kinds) {
        if (k?.status === '発表警報・注意報はなし' && !k.code && kinds.length === 1) continue
        const label = warningNames[k?.code]
        if (!label || !codes[type - 55].includes(k.code) || !k.status) {
          bad = true
          continue
        }
        const row = { ...meta, label, rank: rank(label), code: k.code, status: k.status }
        if (k.status === '解除') cleared.push(row)
        else {
          if (!/^(発表|継続|(?:特別警報|危険警報|警報)から(?:危険警報|警報|注意報))$/.test(k.status))
            bad = true
          active.push(row)
        }
      }
      if (bad) {
        missing.add(name + '（不明な種別・状態）')
        for (const a of old?.active || [])
          if (!active.some((x) => x.code === a.code)) active.push({ ...a, saved: true })
      }
      for (const item of cleared)
        if (!history.some((x) => signature(x) === signature(item))) history.push(item)
      reports[key] = { ...meta, active, cleared }
    }
  }
  const active = Object.values(reports)
    .flatMap((r) => r.active.map((a) => ({ ...a, saved: r.saved || a.saved })))
    .sort(order)
  return {
    reports,
    active,
    at,
    missing: [...missing],
    history: history.sort((a, b) => compare(b, a)).slice(0, 12),
  }
}

export function presentation(record, reason, now = Date.now()) {
  const expired = !record || !Number.isFinite(record.at) || now - record.at > 600000 || now < record.at
  const stale = Boolean(reason) || expired
  const partial = !!record?.missing?.length
  const active = record?.active || []
  return {
    active,
    stale,
    partial,
    blocked: stale || partial || active.length > 0,
    issue: reason || (expired ? '最新状況は未確認' : partial ? '一部の発表を確認できません' : ''),
  }
}
export function showAlerts(city, record, reason) {
  const { active, issue, stale, blocked } = presentation(record, reason)
  const top = active[0],
    level = top?.rank || 0
  const stampAt = record ? stamp(record.at) : ''
  const at = stampAt.startsWith(jst().slice(5, 10).replace('-', '/')) ? stampAt.slice(6) : stampAt
  const was = (a) => (stale || a.saved ? '前回の発表　' : '')
  const label = (a) => was(a) + a.region + '　' + a.label + '　' + a.status
  const same = active.filter((x) => x.rank === level).length - 1
  const remain =
    active.length > 1 ? 'ほか' + (active.length - 1) + '件' + (same ? '（同格' + same + '件）' : '') : ''
  const area = city.name
  const receipt = record ? (stale ? '前回 ' : '') + at + ' 取得' : ''
  const summary = top
    ? '<strong>△ 気象庁　' +
      esc(was(top) + top.region) +
      '　<span>' +
      esc(top.label) +
      '</span>　<span>' +
      esc(top.status) +
      '</span>' +
      '</strong><span>' +
      esc(remain) +
      ' ' +
      stamp(top.issue) +
      ' 発表</span>'
    : '<b>気象庁　' + esc(area) + 'の気象警報・注意報' + (!blocked ? ' なし' : '') + '</b>'
  const extra = issue ? '<b class="checkIssue">' + esc(issue) + '</b>' : ''
  const recent = Object.values(record?.reports || {})
    .flatMap((r) => (r.saved ? [] : r.cleared || []))
    .sort((a, b) => compare(b, a))[0]
  const release =
    recent && !blocked && record.at - recent.issue <= 3600000
      ? '<span>' + esc(recent.label) + 'の解除を確認</span>'
      : ''
  const html = summary + extra + release + '<small>' + receipt + ' 〉</small>'
  const root = el('official')
  root.dataset.rank = level
  if (el('bulletin').innerHTML !== html) el('bulletin').innerHTML = html
  const info = active
    .map(
      (a) =>
        '<div class="report" data-rank="' +
        a.rank +
        '"><b>' +
        esc(label(a)) +
        '</b><p>' +
        esc(a.office) +
        '　' +
        stamp(a.issue) +
        ' 発表' +
        (a.corrected ? '（訂正）' : '') +
        '</p></div>',
    )
    .join('')
  const meta = Object.values(record?.reports || {})
  const lines = [
    ...new Set(
      meta.map(
        (r) =>
          types[r.type - 55] +
          '　' +
          stamp(r.issue) +
          ' 発表' +
          (r.saved ? '（前回）' : '') +
          '　' +
          r.office,
      ),
    ),
  ]
  const details =
    '<h2>気象庁　' +
    esc(area) +
    '　' +
    (issue ? '確認分 ' : '全') +
    active.length +
    '件</h2>' +
    extra +
    info +
    (record?.missing.length ? '<p>未確認　' + esc(record.missing.join('、')) + '</p>' : '') +
    '<p>対象　' +
    esc(Object.values(city.areas).join('・')) +
    '（河川別情報・自治体の避難情報は対象外）</p>' +
    (record ? '<p>' + stampAt + ' 取得</p>' : '') +
    (record?.history.length
      ? '<details><summary>直近の解除</summary>' +
        record.history
          .map((a) => '<p>' + esc(a.region + '　' + a.label) + '　' + stamp(a.issue) + ' 解除</p>')
          .join('') +
        '</details>'
      : '') +
    '<details><summary>種別ごとの発表時刻・府県全体の見出し</summary><p>' +
    lines.map(esc).join('<br>') +
    '</p>' +
    [...new Set(meta.map((r) => r.headline).filter(Boolean))].map((t) => '<p>' + esc(t) + '</p>').join('') +
    '</details>'
  const panel = el('warning')
  if (panel.innerHTML !== details) {
    const opened = [...panel.querySelectorAll('details[open] summary')].map((n) => n.textContent)
    panel.innerHTML = details
    for (const n of panel.querySelectorAll('details summary'))
      if (opened.includes(n.textContent)) n.parentElement.open = true
  }
  for (const n of document.querySelectorAll('.officialCopy')) {
    n.dataset.rank = level
    n.innerHTML = html
  }
  document.body.classList.toggle('blocked', blocked)
  document.body.classList.toggle('hasWarnings', !!level)
  return blocked
}
export function announce(record, old) {
  const changes = record.active.filter(
    (a) => !a.saved && !old?.active?.some((x) => signature(x) === signature(a)),
  )
  const cleared = record.history.filter(
    (a) =>
      old?.active?.some((x) => x.area === a.area && x.code === a.code) &&
      !old.history.some((x) => signature(x) === signature(a)),
  )
  if (!changes.length && !cleared.length && !old?.active?.length) return
  const urgent = changes.some(
    (a) =>
      a.rank >= 2 && !old?.active?.some((x) => x.area === a.area && x.type === a.type && x.rank >= a.rank),
  )
  const message =
    [...changes, ...cleared].map((a) => a.region + ' ' + a.label + ' ' + a.status).join('、') ||
    (!record.active.length && !record.missing.length ? '確認した気象警報・注意報はありません' : '')
  if (message) el(urgent ? 'urgent' : 'routine').textContent = '気象庁　' + message
}
