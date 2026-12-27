export const statuses = [
  { name: '通常', advice: 'いつもどおりのペースで過ごそう', threshold: '変化が2 hPa未満' },
  { name: '上昇注意', advice: '気圧が上がるときは、こまめに休憩を', threshold: '2 hPa以上の上昇' },
  { name: 'やや注意', advice: '疲れる前にひと息つこう', threshold: '2 hPa以上、4 hPa未満の低下' },
  { name: '注意', advice: '頭が重くなったら、予定にゆとりを', threshold: '4 hPa以上、6 hPa未満の低下' },
  { name: '警戒', advice: '頭痛やめまいを感じたら、無理せず休もう', threshold: '6 hPa以上の低下' },
]

// Sign is chronological even for comparison points preceding the selected hour.
function levelFor(delta) {
  if (delta === null) return null
  if (Math.abs(delta) < 2) return 0
  if (delta > 0) return 1
  if (delta > -4) return 2
  if (delta > -6) return 3
  return 4
}

export function applyPressure(hours) {
  hours.forEach((r, i) => {
    let delta = null
    let samples = 0
    if (Number.isFinite(r.pressure)) {
      for (let j = Math.max(0, i - 6); j <= Math.min(i + 6, hours.length - 1); j++) {
        const p = hours[j].pressure
        if (j === i || !Number.isFinite(p)) continue
        samples++
        const diff = j < i ? r.pressure - p : p - r.pressure
        const next = Math.round(diff * 1000) / 1000
        // On a tie, keep the fall, which carries the stronger status.
        if (delta === null || Math.abs(next) > Math.abs(delta) || next === -Math.abs(delta)) delta = next
      }
    }
    r.change = delta === null ? null : Math.abs(delta)
    r.level = levelFor(delta)
    r.incomplete = samples !== 12
  })
  return hours
}

// Small original cloth charms. Extra marks and expressions keep each state distinguishable in greyscale.
const faces = [
  '<path d="M14 22q3-6 6 0m12 0q3-6 6 0M21 29q5 6 10 0"/>',
  '<path d="M13 16l6-2m14 0 6 2"/><path d="M17 20v3m18-3v3" stroke-width="4"/><ellipse cx="26" cy="30" rx="2.8" ry="3.4"/>',
  '<path d="M13 17l6-3m14 0 6 3M22 31q4-4 8 0"/><path d="M17 22v2m18-2v2" stroke-width="4"/>',
  '<path d="M13 19l7 3-7 3m26-6-7 3 7 3M21 31q5-6 10 0"/>',
  '<path d="M13 18l7 7m0-7-7 7m19-7 7 7m0-7-7 7M20 32l3-3 3 3 3-3 3 3"/>',
]
const marks = [
  '<path d="M46 3l1.7 4.7L52 10l-4.3 1.8L46 17l-2-5.2-4.2-1.8L44 7.7Z"/>',
  '<path d="M46 3l-8 10h5v9h6v-9h5Z"/>',
  '<path fill="#5fc4ff" d="M42 9q-10 12 0 13 10-1 0-13Z"/>',
  '<path d="M47 3l-8 11 6 1-4 11 12-14-7-1 6-8Z"/>',
  '<path d="M47 2l-7 10 6 1-5 11 13-14-7-1 5-7ZM4 5l10 6-5 4 4 8L1 14l6-3Z"/>',
]
export function charm(level) {
  if (!statuses[level]) return ''
  return `<svg class="charm" viewBox="0 0 54 60" aria-hidden="true" fill="currentColor">
    <path d="M26 10V0" stroke="currentColor" stroke-width="2"/>
    <path fill="#eff5ff" d="M21 35h10q2 10 12 18c-10 10-13 0-17 4s-8 1-17-4q10-8 12-18"/>
    <path opacity=".75" d="M22 39l-4 18-9-4q9-7 13-14m8 0 4 19 9-5q-9-7-13-14"/>
    <circle cx="26" cy="22" r="19.5"/>
    <circle cx="25" cy="21" r="17.5" fill="#fff" opacity=".7"/>
    <ellipse cx="14" cy="28" rx="4" ry="2.2" fill="#f69189"/>
    <ellipse cx="38" cy="28" rx="4" ry="2.2" fill="#f69189"/>
    <g fill="none" stroke="#192333" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.8">${faces[level]}</g>
    <path d="M26 40Q9 31 16 47l10-4 10 4q7-16-10-7" stroke="#192333" stroke-width="1.2"/>
    <circle cx="26" cy="41" r="2.7" fill="#293b54"/>
    <g stroke="var(--panel)" stroke-width="1.2" stroke-linejoin="round">${marks[level]}</g>
  </svg>`
}

export function pressureSummary(level, partial = false) {
  const status = statuses[level]
  if (!status) return '<span class="pressureSummary missing">気圧の変化を判定できません</span>'
  return `<span class="pressureSummary pressure-${level}">${charm(level)}
    <b>${status.name}${partial ? '*' : ''}</b><span>${status.advice}</span></span>`
}
