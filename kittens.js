// Four alternatives for the same five levels. All artwork uses a square 80-unit grid.
export const designs = ['表情', '数字', 'カラー', 'マスク']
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
function face(level, mono) {
  const fur = mono || cream,
    points = mono ? ink : seal
  return (
    path('M6 36L5 11Q5 3 13 7L30 18Q40 16 50 18L67 7Q75 3 75 11L74 36C86 63 62 73 40 73S-6 63 6 36', fur) +
    path('M10 30 9 10 26 20Q16 23 10 30M70 30 71 10 54 20Q64 23 70 30', points) +
    path('M40 31C18 16 5 42 16 53Q19 57 27 58Q40 73 53 58Q61 57 64 53C75 42 62 16 40 31', points) +
    eyes(level, mono || blue) +
    path('M35 49Q40 47 45 49Q40 58 35 49', mono || '#ffadb0') +
    [
      line('M34 55q3 4 6 0 3 4 6 0', fur, 2.5),
      '',
      path('M40 53q-9 11 0 11t0-11', mono || blue),
      path('M17 49q-13 16-2 16 9 0 2-16', mono ? ink : blue),
      path('M17 49q-13 16-2 16 9 0 2-16M63 49q13 16 2 16-9 0-2-16', mono ? ink : blue),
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
function mask(level, color) {
  const meter = Array.from(
    { length: 5 },
    (_, i) =>
      `<rect x="${4 + i * 15}" y="70" width="12" height="7" rx="2" fill="${i <= level ? color : '#526179'}"/>`,
  ).join('')
  return (
    `<g transform="translate(5 -1) scale(.875)">${face(level)}
    ${path('M16 49Q40 40 64 49L61 65Q40 80 19 65Z', '#f7fcff')}
    ${line('M28 54h24M31 61h18', '#82add0', 3)}</g>` + meter
  )
}
export function cat(level, style, color) {
  let drawing
  switch (style) {
    case 1:
      drawing = badge(level, color)
      break
    case 2:
      drawing = face(level, color)
      break
    case 3:
      drawing = mask(level, color)
      break
    default:
      drawing = face(level)
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" class="kitten" aria-hidden="true" data-level="${level}">${drawing}</svg>`
}
