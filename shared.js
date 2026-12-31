import { valid } from './weather.js?v=5.0.1'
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
export async function request(url, parse, isText = false, timeoutMs = 18000) {
  let response
  try {
    response = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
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
    const message = [
      url,
      status && 'HTTP ' + status,
      e.name === 'TimeoutError' ? '通信タイムアウト' : e.message || String(e),
    ]
      .filter(Boolean)
      .join(' ｜ ')
    throw Object.assign(Error(message), { status, retryAfter: response?.headers.get('retry-after') })
  }
}

// Only return fixed phrases here. Request URLs and upstream text belong in DevTools.
export function failureReason(detail) {
  const text = String(detail)
  const status = Number(text.match(/ ｜ HTTP (\d{3})\b/)?.[1])
  if (/timeout|timed out|タイムアウト/i.test(text) || [408, 504].includes(status)) return '通信タイムアウト'
  if (status === 429)
    return /concurrent/i.test(text) ? '同時アクセスが集中しています' : 'アクセス上限に達しました'
  if ([401, 403].includes(status)) return 'アクセスが拒否されました'
  if (status === 404 || /data does not exist|欠測|予報なし|観測値なし|データなし/i.test(text))
    return '配信データがありません'
  if (status >= 500) return '配信元でエラーが発生しました'
  if (status >= 400) return '配信元がリクエストを受け付けませんでした'
  if (/対象区域/.test(text)) return '対象地域の発表状況が不明です'
  if (status >= 200) return 'データを読み取れませんでした'
  if (globalThis.navigator?.onLine === false) return 'オフラインです'
  return '配信元から応答を取得できませんでした'
}

export function logFailure(label, detail) {
  console.warn(`[そらチャート] ${label} ｜ ${detail}`)
}
