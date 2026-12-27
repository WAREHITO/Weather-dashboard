const cream = '#ffebc8',
  seal = '#533b3d',
  blue = '#98e3ff',
  ink = '#151925'
const path = (d, fill) => `<path d="${d}" fill="${fill}"/>`
const line = (d, stroke, width = 4) =>
  `<path d="${d}" stroke="${stroke}" stroke-width="${width}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
function eyes(level, color) {
  if (level === 0)
    return [26, 54]
      .map(
        (x) =>
          `<ellipse cx="${x}" cy="41" rx="5.6" ry="7" fill="${color}"/><ellipse cx="${x}" cy="42" rx="2.3" ry="4" fill="${ink}"/>`,
      )
      .join('')
  return line(
    [
      '',
      'M21 40l10 2m18 0 10-2',
      'M21 42h10m18 0h10',
      'M21 36l10 6-10 4m38-10-10 6 10 4',
      'M21 36l10 10m0-10L21 46m28-10 10 10m0-10L49 46',
    ][level],
    color,
    4.4,
  )
}
function face(level) {
  return (
    path('M6 36L5 11Q5 3 13 7L30 18Q40 16 50 18L67 7Q75 3 75 11L74 36C86 63 62 73 40 73S-6 63 6 36', cream) +
    path('M10 30 9 10 26 20Q16 23 10 30M70 30 71 10 54 20Q64 23 70 30', seal) +
    path('M40 31C18 16 5 42 16 53Q19 57 27 58Q40 73 53 58Q61 57 64 53C75 42 62 16 40 31', seal) +
    eyes(level, blue) +
    path('M35 49Q40 47 45 49Q40 58 35 49', '#ffadb0') +
    [
      line('M34 55q3 4 6 0 3 4 6 0', cream, 2.5),
      '',
      path('M40 53q-9 11 0 11t0-11', blue),
      path('M17 49q-13 16-2 16 9 0 2-16', blue),
      path('M17 49q-13 16-2 16 9 0 2-16M63 49q13 16 2 16-9 0-2-16', blue),
    ][level]
  )
}
function badge(level, color) {
  // Outlined numerals keep the badge legible without a font dependency.
  const digits = [
    'M57 56l6-5v19',
    'M55 55c1-7 17-6 11 4l-11 11h13',
    'M55 51h12l-8 8c12-2 11 15-4 10',
    'M64 70V51L53 64h15',
    'M67 51H56l-1 9c16-8 16 15 0 9',
  ]
  return (
    `<g transform="translate(-1 -1) scale(.89)">${face(level)}</g>
    <circle cx="61" cy="60.5" r="18" stroke="${ink}" stroke-width="3" fill="${color}"/>` +
    line(digits[level], ink, 4.3)
  )
}
export function cat(level, color) {
  // The heading has no measurement, so it should never show a rank.
  const drawing = level === undefined ? face(0) : badge(level, color)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" class="kitten" aria-hidden="true">${drawing}</svg>`
}

// The padlock replaces the rank badge while today's observations are unavailable.
export function lockedCat() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 88 84" class="lockedCat" aria-hidden="true">
    <g transform="translate(0 1) scale(.96)">${face(0)}</g>
    <g stroke="#10141e" stroke-linejoin="round">
      <path d="M55 56v-7a12 12 0 0 1 24 0v7" fill="none" stroke-width="10"/>
      <path d="M55 56v-7a12 12 0 0 1 24 0v7" stroke="#dae6ff" fill="none" stroke-width="5"/>
      <rect x="48" y="52" width="38" height="29" rx="7" fill="#ffce6c" stroke-width="3"/>
    </g>
    <circle cx="67" cy="64" r="4.3" fill="#2c2330"/>
    ${line('M67 65v7', '#2c2330', 4)}
  </svg>`
}
