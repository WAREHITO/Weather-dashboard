const paths = {
  pollen: 'M8 7 4 3l-1 9a9 8 0 0 0 18 0l-1-9-4 4Q12 5 8 7M8 12h.5m7 0h.5M11 15l1 1 1-1M1 15h5m12 0h5',
  market: 'M5 3v3m0 10v5M3 6h4v10H3zM12 3v7m0 8v3m-2-11h4v8h-4zM19 2v3m0 8v6m-2-14h4v8h-4z',
  search: 'M16 16l5 5 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0',
  aim: 'M12 1v5m0 12v5M1 12h5m12 0h5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  refresh: 'M20 9a8.5 8.5 0 1 0-.7 8M20 3v6h-6',
  list: 'M8 5h13M8 12h13M8 19h13M3 5h.4M3 12h.4M3 19h.4',
  chart: 'M3 4v16h18M6 15l4-5 4 3 7-9',
  cloud: 'M7 16a4.6 4.6 0 0 1-.7-9.1 6 6 0 0 1 11.5 1 4.1 4.1 0 1 1 .2 8M10 15l-2 5m7-5-2 5',
  clock: 'M12 7v5l4 2M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0',
  calendar: 'M3 5h18v16H3zM7 3v5m10-5v5M3 10h18M7 14h2m4 0h2M7 17h2',
  sun: 'M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2M17.5 12a5.5 5.5 0 1 1-11 0 5.5 5.5 0 1 1 11 0',
  info: 'M12 11v6m0-10v.4M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0',
  expand: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  plus: 'M12 4v16M4 12h16',
  close: 'M5 5l14 14M5 19 19 5',
  star: 'M12 2l3.2 6.4 7.1 1-5.2 5 1.2 7-6.3-3.3-6.3 3.3 1.2-7-5.2-5 7.1-1z',
  alert: 'M12 3 1 21h22ZM12 9v5m0 3v.2',
  wind: 'M3 8h9a3 3 0 1 0-3-3M3 12h16a3 3 0 1 0-3-3M3 16h10a3 3 0 1 1-3 3',
  drop: 'M12 2C10 6 5 11 5 15a7 7 0 0 0 14 0c0-4-5-9-7-13Z',
  shirt: 'M8 3c0 5 8 5 8 0l6 3-2 5-3-1v11H7V10l-3 1-2-5z',
}
export const icon = (key, size = 19) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.75" aria-hidden="true"><path d="${paths[key]}"/></svg>`
export function weather(c, night = false, size = 24) {
  if (!Number.isFinite(c)) return { name: '—', pic: '—' }
  const snow = (c >= 71 && c <= 77) || c === 85 || c === 86
  const name =
    c < 2
      ? '晴れ'
      : c === 2
        ? '晴れ時々曇り'
        : c === 3
          ? '曇り'
          : c < 50
            ? '霧'
            : c < 60
              ? '霧雨'
              : snow
                ? '雪'
                : c >= 95
                  ? '雷雨'
                  : c === 65 || c === 82
                    ? '強い雨'
                    : '雨'
  let body = ''
  if (c <= 2)
    body = night
      ? '<path fill="#c5d0ff" d="M16 2A10 10 0 1 0 29 15 11 11 0 0 1 16 2"/>'
      : '<circle cx="16" cy="16" r="8" fill="#ffc443"/><path stroke="#ffc443" stroke-width="2.4" d="M16 2v3m0 22v3M2 16h3m22 0h3M6 6l2 2m16 16 2 2M6 26l2-2M24 8l2-2"/>'
  if (c === 2) body = '<g transform="scale(.73)">' + body + '</g>'
  if (c >= 2) body += '<path fill="#b4c6df" d="M8 23a6 6 0 0 1 0-12 8 8 0 0 1 15.5 1 5.6 5.6 0 1 1 .5 11Z"/>'
  if (c >= 95) body += '<path fill="#ffbe43" d="M15 16h7l-5 6h4L10 32l4-8h-4z"/>'
  else if (snow)
    body +=
      '<g fill="#ecf6ff"><circle cx="10" cy="27" r="2"/><circle cx="17" cy="30" r="2"/><circle cx="24" cy="27" r="2"/></g>'
  else if (c >= 50) body += '<path stroke="#449aff" stroke-width="2.6" d="M11 24l-2 5m9-5-2 5m9-5-2 5"/>'
  else if (c >= 45) body += '<path stroke="#92a4c4" stroke-width="2" d="M4 26h21M9 30h20"/>'
  return {
    name,
    pic: `<svg role="img" aria-label="${name}" width="${size}" height="${size}" viewBox="0 0 32 32" stroke-linecap="round">${body}</svg>`,
  }
}
