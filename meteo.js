import { request } from './shared.js?v=3.2.1'

const retryMs = [2000, 5000, 10000]

// Retry-After may contain seconds or an absolute HTTP date. It is not always
// exposed to cross-origin clients, so fall back to increasing delays.
export function retryDelay(header, attempt, now = Date.now(), random = Math.random) {
  const value = header?.trim()
  const requested = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now
  const base = retryMs[attempt]
  return Math.max(base, Number.isFinite(requested) ? requested : 0) + Math.floor(random() * 500)
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Hold the slot during backoff as well as while reading the response body.
// Selected cities, watchlist updates and the 24h map share this queue.
export function createMeteoQueue(send = request, sleep = wait) {
  let tail = Promise.resolve()
  const pending = new Map()
  async function run(url, onRetry) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await send(url, (data) => data)
      } catch (error) {
        if (error.status !== 429 || attempt >= retryMs.length) throw error
        onRetry?.(attempt + 1, retryMs.length)
        await sleep(retryDelay(error.retryAfter, attempt))
      }
    }
  }
  return async function meteo(url, parse, onRetry) {
    if (!pending.has(url)) {
      // When supported, serialize other tabs of the same PWA as well.
      const job = tail
        .then(() => {
          const locks = globalThis.navigator?.locks
          return locks ? locks.request('sora:open-meteo', () => run(url, onRetry)) : run(url, onRetry)
        })
        .finally(() => pending.delete(url))
      pending.set(url, job)
      tail = job.catch(() => {})
    }
    const raw = await pending.get(url)
    try {
      return parse(raw)
    } catch (e) {
      throw Error([url, 'HTTP 200', e.message].join(' ｜ '))
    }
  }
}

export const meteo = createMeteoQueue()
