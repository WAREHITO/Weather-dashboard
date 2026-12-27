import { valid, levels } from './weather.js'
export const el = (id) => document.getElementById(id)
export const fmt = (x, n = 0) => (valid(x) ? x.toFixed(n) : '—')
export const signed = (x) => (valid(x) ? (x > 0 ? '+' : '') + fmt(x, 1) : '—')
export const tone = (x) => (x > 0 ? 'up' : x < 0 ? 'down' : '')
export const escapeText = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
export const pill = (n, partial = false) =>
  valid(n)
    ? `<span class="pill l${n}">${['✓', '!', '!!', '⚠'][n]} ${levels[n]}${partial ? '*' : ''}</span>`
    : '—'
export function dateLabel(d) {
  const t = new Date(d + 'T00:00Z')
  return t.getUTCMonth() + 1 + '/' + t.getUTCDate() + ' (' + '日月火水木金土'[t.getUTCDay()] + ')'
}
export async function request(url, parse, isText = false) {
  let status = ''
  try {
    const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(18000), credentials: 'omit' })
    status = 'HTTP ' + r.status
    if (!r.ok) throw Error((await r.json().catch(() => null))?.reason || r.statusText || '取得失敗')
    return parse(isText ? await r.text() : await r.json())
  } catch (e) {
    throw Error([url, status, e.message || String(e)].filter(Boolean).join(' ｜ '))
  }
}
