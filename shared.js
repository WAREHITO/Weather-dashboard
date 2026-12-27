import { valid } from './weather.js?v=3.2.1'
export const el = (id) => document.getElementById(id)
export const fmt = (x, n = 0) => (valid(x) ? x.toFixed(n) : '—')
export const signed = (x) => (valid(x) ? (x > 0 ? '+' : '') + fmt(x, 1) : '—')
export const tone = (x) => (x > 0 ? 'up' : x < 0 ? 'down' : '')
export const escapeText = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
export function dateLabel(d) {
  const t = new Date(d + 'T00:00Z')
  return t.getUTCMonth() + 1 + '/' + t.getUTCDate() + ' (' + '日月火水木金土'[t.getUTCDay()] + ')'
}
export async function request(url, parse, isText = false) {
  let response
  try {
    response = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(18000),
      credentials: 'omit',
    })
    if (!response.ok) {
      const body = await response.text()
      let reason
      try {
        const detail = JSON.parse(body)
        reason = detail?.reason || detail?.errors?.[0]?.message
      } catch {
        if (response.headers.get('content-type')?.includes('text/plain')) reason = body.trim().slice(0, 240)
      }
      throw Error(reason || response.statusText || '取得失敗')
    }
    return parse(isText ? await response.text() : await response.json())
  } catch (e) {
    const status = response?.status
    const message = [url, status && 'HTTP ' + status, e.message || String(e)].filter(Boolean).join(' ｜ ')
    throw Object.assign(Error(message), { status, retryAfter: response?.headers.get('retry-after') })
  }
}
