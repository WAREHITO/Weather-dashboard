import { glance, watchTrend, nextPressure } from './glance.js?v=5.0.1'
import { assessWarnings, showAlerts, announce, stamp } from './alerts.js?v=5.0.1'
import { decide, upcoming, interval } from './decision.js?v=5.0.1'
import { initPollen } from './pollen.js?v=5.0.1'
import { showRadar, stopRadar } from './radar-view.js?v=5.0.1'
import { meteo } from './meteo.js?v=5.0.1'
import { applyPressure, pressureSummary } from './pressure.js?v=5.0.1'
import {
  el,
  fmt,
  signed,
  tone,
  escapeText as esc,
  request,
  dateLabel,
  failureReason,
  logFailure,
} from './shared.js?v=5.0.1'
import {
  names,
  jst,
  hour,
  addHours,
  valid,
  forecastUrl,
  parseForecast,
  days,
  wind,
  nearest,
  observation,
  laundry,
  clothes,
  discomfort,
} from './weather.js?v=5.0.1'
import { nightAt, dayPressure } from './outlook.js?v=5.0.1'
import { chart, week, focusHour, resetSelection } from './chart.js?v=5.0.1'
import { icon, weather } from './icons.js?v=5.0.1'
import { showTrack, stopTrack } from './track.js?v=5.0.1'

const store = {
  get(k, def = null) {
    try {
      return JSON.parse(localStorage.getItem('sora:' + k)) ?? def
    } catch {
      return def
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('sora:' + k, JSON.stringify(v))
    } catch {
      message('端末の保存領域を利用できません。')
    }
  },
}
let bulletin,
  warningIssue = '確認中',
  alertTicket = 0,
  lastAlertCheck = 0,
  warningBusy = false,
  wetUntil = 0
let showPollen
let timer
function message(text) {
  el('message').textContent = text
  el('message').hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => (el('message').hidden = true), 6000)
}
const fresh = new Set(),
  forecasts = new Map(),
  jobs = new Map(),
  sources = new Map()
let cities,
  city,
  activeDay = 0,
  panel = 'pressure',
  token = 0
let favs = store.get('favorites', ['13201', '13104'])
const byId = (id) => cities.find((c) => c.id === id)
const matrix = (rows) =>
  '<dl>' + rows.map(([l, v]) => '<div><dt>' + l + '</dt><dd>' + v + '</dd></div>').join('') + '</dl>'
const head = (i, t) => '<h2>' + icon(i) + t + '</h2>'
const jma = 'https://www.jma.go.jp/bosai/'
const now = () => hour(Date.now())
const cache = (id) => {
  if (!forecasts.has(id)) {
    const cached = store.get('cache:' + id)
    if (cached?.hours) applyPressure(cached.hours)
    forecasts.set(id, cached)
  }
  return forecasts.get(id)
}
function save(id, data) {
  fresh.add(id)
  forecasts.set(id, data)
  const keep = [id, ...store.get('recent', []).filter((x) => x !== id)]
  for (const old of keep.splice(10)) {
    try {
      localStorage.removeItem('sora:cache:' + old)
    } catch {}
  }
  store.set('recent', keep)
  store.set('cache:' + id, data)
}
function status(id, key, state, error = '') {
  if (!sources.has(id)) sources.set(id, new Map())
  const previous = sources.get(id).get(key)
  if (previous?.state === state && previous.error === error) return
  sources.get(id).set(key, { state, error })
  if (error) logFailure(byId(id).name + ' ' + key, error)
  if (id === city.id || favs.includes(id)) {
    diagnostics()
    if ((previous?.error || '') !== error) watch()
  }
}
// Read-only snapshot for DevTools, including retries and partial model coverage.
window.soraStatus = () =>
  Array.from(sources, ([id, items]) =>
    Array.from(items, ([name, record]) => ({ city: byId(id).name, name, ...record })),
  ).flat()

const forecastGroup = 'Open-Meteo ・ 5モデル'
// Map errors are shown on the affected layer only.
const weatherLabels = new Map([
  [forecastGroup, '予報'],

  ['気象庁 観測所', 'アメダス'],
  ['気象庁 観測値', 'アメダス'],
  ['気象庁 最新時刻', 'アメダス'],
])
function diagnostics() {
  const failures = new Map()
  for (const [key, { error }] of sources.get(city.id) || []) {
    if (!error) continue
    const label = weatherLabels.get(key)
    if (!label) continue
    const reason = failureReason(error)
    if (!failures.has(reason)) failures.set(reason, new Set())
    failures.get(reason).add(label)
  }
  el('notice').textContent = Array.from(
    failures,
    ([reason, labels]) => [...labels].join('・') + '　' + reason,
  ).join('\n')
}
let chosenTime
function watch() {
  const a = favs.map(byId).filter(Boolean)
  const quick = el('quickCities')
  const key = a.map((c) => c.id).join(',') + ':' + city.id
  if (quick.dataset.key !== key) {
    quick.dataset.key = key
    quick.innerHTML = a
      .map((c) => `<button data-city="${c.id}" aria-pressed="${city.id === c.id}">${esc(c.name)}</button>`)
      .join('')
  }
  el('favorites').innerHTML =
    `<div class="watchTime">${(chosenTime || now()).slice(5).replace('T', ' ')} JST <small>→ 12時間後</small></div><div class="watchrow caption"><span>地点</span><span>気温 °C</span><span>気圧 hPa</span><span>前時比</span></div>` +
    (a
      .map((c) => {
        const rows = cache(c.id)?.hours,
          t = chosenTime || now()
        const r = rows?.find((x) => x.time === t),
          p = rows?.find((x) => x.time === addHours(t, -1))?.pressure
        const diff = valid(p) && valid(r?.pressure) ? r.pressure - p : null
        const stale =
          cache(c.id) &&
          (!fresh.has(c.id) || Date.now() - cache(c.id).at > 3600000 || cache(c.id).at > Date.now())
        const error = sources.get(c.id)?.get(forecastGroup)?.error
        const reason = error ? `<small class="watchError">${failureReason(error)}</small>` : ''
        return `<button class="watchrow ${city.id === c.id ? 'active' : ''}" data-city="${c.id}"><span>${c.name}${stale ? ' (保存)' : ''}${cache(c.id) ? '<small class="received">' + stamp(cache(c.id).at).slice(stale ? 0 : 6) + ' 取得</small>' : ''}</span><span>${fmt(r?.temp, 1)}</span><span>${fmt(r?.pressure, 1)}</span><span class="${tone(diff)}">${signed(diff)}</span>${watchTrend(rows, t)}${reason}</button>`
      })
      .join('') || '<p>地点名の星を押すと登録できます。</p>') +
    (a.length > 5 ? '<p>自動更新は先頭5地点と選択中の地点です。</p>' : '')
  el('star').innerHTML = icon('star', 20)
  el('star').setAttribute('aria-pressed', favs.includes(city.id))
}
function selection(r) {
  chosenTime = r.time
  el('quote').textContent =
    (r.time === now() ? '現在　' : dateLabel(r.time.slice(0, 10)) + ' ') +
    r.time.slice(11) +
    '　' +
    fmt(r.pressure, 1) +
    ' hPa'
  const modelOpen = el('compare').querySelector('details')?.open
  el('compare').innerHTML =
    head('clock', '選択 ' + r.time.slice(5).replace('T', ' ')) +
    matrix([
      ['気温', fmt(r.temp, 1) + ' °C'],
      ['気圧', fmt(r.pressure, 1) + ' hPa'],
      ['降水 ' + interval(r), fmt(r.prob) + '%'],
    ]) +
    '<details ' +
    (modelOpen ? 'open' : '') +
    '><summary>予報モデルの内訳</summary>' +
    matrix([
      ['確率の有効系列', r.probCount + ' / 3'],
      ...(r.rainSources ? [['0.1 mm超の降水', r.rainVotes + ' / ' + r.rainSources + ' モデル']] : []),
    ]) +
    '</details>'
  watch()
}
function forecastStale(f) {
  return !f || !fresh.has(city.id) || Date.now() - f.at > 3600000 || f.at > Date.now()
}
function overview(list = days(cache(city.id), now().slice(0, 10))) {
  const f = cache(city.id),
    stale = forecastStale(f)
  const index = panel === 'pressure' && document.body.dataset.view === 'pressure' ? activeDay : 0
  const d = list[index],
    h = focusHour(d, now())
  const rows = list
      .slice(index)
      .flatMap((day) => day.rows)
      .slice(h),
    r = rows[0]
  const current = r.time === now()
  const past = r.time < now()
  const label = current ? '現在' : (index ? '明日 ' : '今日 ') + h + '時'
  const wx = weather(r.code, nightAt(d, r), 46)
  el('pickHour').value = String(h)
  const q = current ? upcoming(rows, Date.now()) : dayPressure(d)
  for (const [i, id] of ['today', 'tomorrow'].entries())
    el(id).setAttribute('aria-pressed', String(i === activeDay))
  const blocked = document.body.classList.contains('blocked')
  const action =
    blocked || past
      ? null
      : stale
        ? [f ? '保存値のため判断保留' : '予報を確認できません', '']
        : decide(rows.slice(0, 2), current && Date.now() < wetUntil)
  const isChart = panel === 'pressure' && document.body.dataset.view === 'pressure'
  el('glance').hidden = !isChart || stale || past
  el('glance').innerHTML = el('glance').hidden ? '' : glance(rows, list[0].date, blocked)
  const change =
    current && !stale && rows.slice(0, 25).every((r) => valid(r.level) && !r.incomplete && r.level !== 4)
      ? nextPressure(rows, list[0].date)
      : ''
  if (change) q[1] = change
  el('pressureNow').classList.toggle(
    'strongChange',
    !blocked && !stale && rows.slice(0, 7).some((r) => r.level === 4 && !r.incomplete),
  )
  const alertGraphic = action?.[0]?.includes('傘') ? 'drop' : 'cloud'
  el('overview').innerHTML =
    `<div class="conditions"><div class="when">${label}の予報</div>${wx.pic}<strong>${fmt(r.temp, 1)}°</strong><div>${wx.name}<small><b class="hot">↑ ${fmt(d.high)}°</b>　<b class="cold">↓ ${fmt(d.low)}°</b></small></div><div class="humidity">湿度 ${fmt(r.rh)}%<small>風 ${fmt(r.speed, 1)} m/s</small></div></div>` +
    (action
      ? `<div class="action">${icon(alertGraphic, 25)}<div><b>${action[0]}</b><small>${action[1]}</small></div></div>`
      : '')
  el('pressureNow').innerHTML =
    `<div><strong>気圧 ${fmt(r.pressure, 1)}</strong> hPa</div><div>${label} ${pressureSummary(r.level, r.incomplete)}</div>` +
    (current && r.level === 4 && !r.incomplete
      ? ''
      : `<div class="nextEvent"><b>${q[0]}</b><small>${q[1]}</small></div>`)
  el('date').innerHTML =
    (panel === 'pressure'
      ? '<span>' + dateLabel(d.date) + ' ' + (current ? jst().slice(11) : r.time.slice(11)) + '</span> '
      : '') +
    (panel !== 'pressure'
      ? ''
      : f
        ? (stale ? '保存 ' : '予報 ') +
          (jst(f.at).slice(0, 10) === list[0].date
            ? (index ? '今日 ' : '') + jst(f.at).slice(11)
            : stamp(f.at)) +
          ' 取得'
        : '予報未取得')
  el('detail').innerHTML =
    head('sun', city.name + ' ・ ' + label + 'の予報') +
    `<div class="current">${wx.pic}<strong>${fmt(r.temp, 1)}°</strong><span>${wx.name}</span></div><p>${f ? stamp(f.at) + ' 取得' + (stale ? '（保存値）' : '') : '予報なし'}</p>` +
    matrix([
      ['降水 ' + interval(r), fmt(r.prob) + ' %'],
      ['湿度', fmt(r.rh) + ' %'],
      ['風向風速', wind(r.direction) + ' ' + fmt(r.speed, 1) + ' m/s'],
      ['紫外線指数', fmt(r.uv, 1)],
      ['露点', fmt(r.dew, 1) + ' °C'],
      ['日の出 / 日の入り', (d.rise?.slice(11) || '—') + ' / ' + (d.set?.slice(11) || '—')],
    ])
  const l = laundry(d.rows),
    di = discomfort(r.temp, r.rh)
  el('indicators').innerHTML =
    head('sun', '生活指数') +
    `<div class="metrics"><div>${index ? '明日' : '今日'}の洗濯指数<b>${fmt(l)} <small>/ 100</small></b></div><div>不快指数<b>${fmt(di, 1)}</b></div><div>露点<b>${fmt(r.dew, 1)} <small>°C</small></b></div><div>紫外線指数<b>${fmt(r.uv, 1)}</b></div></div>` +
    head('shirt', 'おすすめコーデ ・ ' + label) +
    matrix(
      clothes(r)
        .filter(([k]) => k !== '傘')
        .concat([['傘', action?.[0] ?? '—']])
        .map(([k, v]) => [k, v ?? '—']),
    )
  el('indicators').hidden = blocked || stale || past
  el('life').hidden = blocked || stale || past
  if (blocked || stale || past) el('life').open = false
  document.querySelector('#rail a[href="#life"]').hidden = blocked || stale || past
}
function refreshSafety() {
  showAlerts(city, bulletin, warningIssue)
  document.dispatchEvent(new Event('sora-safety'))
  if (document.body.classList.contains('hasWarnings')) document.dispatchEvent(new Event('sora-pause'))
  overview()
}
function render() {
  const f = cache(city.id),
    t = now(),
    list = days(f, t.slice(0, 10)),
    d = list[activeDay]
  el('place').textContent = city.name
  el('region').textContent = city.pref
  document.title = city.name + 'の天気 | そらチャート'
  const stale = forecastStale(f)
  const stamp = f ? jst(f.at).slice(5).replace('T', ' ') : ''
  const loading = jobs.has(city.id)
  el('timestamp').textContent =
    (f ? (stale || loading ? '保存 ' : '更新 ') + stamp : '') + (loading ? ' 取得中…' : '')
  el('refresh').disabled = loading
  overview(list)
  if (panel === 'pressure') {
    const values =
      innerWidth >= 960 && !document.body.classList.contains('compact')
        ? [...new Set([city.id, ...favs])].flatMap(
            (id) =>
              cache(id)
                ?.hours.filter((x) => x.time.startsWith(d.date))
                .map((x) => x.pressure)
                .filter(valid) || [],
          )
        : []
    chart(d, t, selection, values, () => overview(list))
  } else {
    chosenTime = null
    el('compare').innerHTML = ''
  }
  week(list)
  watch()
  diagnostics()
}
function loadForecast(c, force = false) {
  const id = c.id
  if (jobs.has(id)) return jobs.get(id)
  const m = cache(id)
  if (
    !force &&
    m &&
    m.at <= Date.now() &&
    hour(m.at) === now() &&
    Date.now() - m.at < 15 * 60000 &&
    fresh.has(id)
  )
    return
  fresh.delete(id)
  for (const label of names) sources.get(id)?.delete(label)
  const group = forecastGroup
  status(id, group, '取得中')
  const job = meteo(
    forecastUrl(c),
    (data) => parseForecast(data, now()),
    (n, limit) => status(id, group, '取得中 ・ 再試行 ' + n + '/' + limit),
  )
    .then(({ forecast, states }) => {
      save(id, forecast)
      sources.get(id).delete(group)
      for (const [i, state] of states.entries()) {
        sources.get(id).set(names[i], { state })
        if (state.startsWith('欠測')) console.info('[そらチャート]', c.name, names[i], state, forecastUrl(c))
      }
    })
    .catch((error) => status(id, group, '失敗', error.message))
    .finally(() => {
      jobs.delete(id)
      if (city.id === id) render()
      else if (innerWidth >= 960 && panel === 'pressure') render()
      else {
        watch()
        diagnostics()
      }
    })
  jobs.set(id, job)
  return job
}
async function official(c, key, url, parse, version, plain = false) {
  status(c.id, key, '取得中')
  try {
    const data = await request(url, parse, plain)
    if (version === token) status(c.id, key, '取得済み')
    return data
  } catch (e) {
    if (version === token) status(c.id, key, '失敗', e.message)
    throw e
  }
}
async function alerts(c, v) {
  const ticket = ++alertTicket
  lastAlertCheck = Date.now()
  warningBusy = true
  try {
    const record = await official(
      c,
      '気象庁 警報',
      jma + 'warning/data/r8/' + c.office + '.json',
      (d) => assessWarnings(d, c, bulletin),
      v,
    )
    if (v !== token || ticket !== alertTicket) return
    announce(record, bulletin)
    bulletin = record
    warningIssue = ''
    store.set('alerts:' + c.id, record)
    if (record.missing.length) status(c.id, '気象庁 警報', '一部未確認')
    if (record.missing.length) console.warn('[そらチャート] 警報の未確認範囲', record.missing)
  } catch (e) {
    if (v !== token || ticket !== alertTicket) return
    warningIssue = '最新状況は未確認　' + failureReason(e.message)
  } finally {
    if (v === token && ticket === alertTicket) {
      warningBusy = false
      refreshSafety()
    }
  }
}
async function stations(c, v) {
  sources.get(c.id)?.delete('気象庁 観測値')
  el('station').innerHTML = '<p>取得中…</p>'
  try {
    const [list, time] = await Promise.allSettled([
      official(
        c,
        '気象庁 観測所',
        jma + 'amedas/const/amedastable.json',
        (d) => {
          if (!Object.keys(d).length) throw Error('地点なし')
          return d
        },
        v,
      ),
      official(
        c,
        '気象庁 最新時刻',
        jma + 'amedas/data/latest_time.txt',
        (s) => {
          const t = Date.parse(s.trim())
          if (!valid(t)) throw Error('日時を読めません')
          return jst(t)
        },
        v,
        true,
      ),
    ])
    if (token !== v) return
    if (list.status === 'rejected') throw list.reason
    if (time.status === 'rejected') throw time.reason
    const fileTime = time.value.replace(/[-:T]/g, '') + '00'
    const a = await official(
      c,
      '気象庁 観測値',
      jma + 'amedas/data/map/' + fileTime + '.json',
      (d) => observation(c, list.value, d),
      v,
    )
    if (token !== v) return
    const obs = Date.parse(time.value + ':00+09:00')
    wetUntil = a[0]?.rain > 0 && obs <= Date.now() ? obs + 3600000 : 0
    render()
    el('station').innerHTML =
      '<p>' +
      time.value.slice(5).replace('T', ' ') +
      ' 観測・' +
      stamp(Date.now()) +
      ' 取得</p>' +
      a
        .map(
          (r, i) =>
            `<h3>${i ? '気温観測点' : '最寄り'} ・ ${esc(r.name)}　${fmt(r.km, 1)} km</h3>` +
            matrix([
              ['気温', fmt(r.temp, 1) + ' °C'],
              ['降水量 (1h)', fmt(r.rain, 1) + ' mm'],
              [
                '風向風速',
                (r.dir === 0 ? '静穏' : valid(r.dir) ? wind(r.dir * 22.5) : '—') +
                  ' ' +
                  fmt(r.speed, 1) +
                  ' m/s',
              ],
              ['日照 (1h)', fmt(r.sun, 1) + ' h'],
              ['湿度', fmt(r.rh) + ' %'],
            ]),
        )
        .join('')
  } catch (e) {
    if (token === v) el('station').innerHTML = '<p>' + failureReason(e.message) + '</p>'
  }
}
function select(c, force = false) {
  if (!c) return
  if (city?.id !== c.id) {
    bulletin = store.get('alerts:' + c.id)
    warningIssue = '確認中'
    wetUntil = 0
    el('reports').hidden = true
    el('bulletin').setAttribute('aria-expanded', 'false')
    resetSelection()
    activeDay = 0
    el('today').classList.add('on')
    el('tomorrow').classList.remove('on')
  }
  city = c
  refreshSafety()
  store.set('selected', city.id)
  token++
  closeWatch()
  showPollen?.(c, force)
  el('scroll').dataset.date = ''
  render()
  loadForecast(c, force)
  alerts(c, token)
  stations(c, token)
  render()
  showLayer(force)
}
function showLayer(force = false) {
  const id = city.id
  if (panel === 'track') showTrack(city, cities, (s, e) => status(id, '雨雪経路・5モデル', s, e), force)
  if (panel === 'radar')
    showRadar(
      city,
      cities,
      (s, e) => status(id, '気象庁 雨雲レーダー', s, e),
      (s, e) => status(id, '気象庁 地点降水域', s, e),
    )
}
function tab(next) {
  const previous = document.body.dataset.view
  document.body.dataset.view = next === 'track' ? 'radar' : next
  closeWatch()
  document.dispatchEvent(new Event('sora-pause'))
  if (['weekly', 'pollen'].includes(next)) next = 'pressure'
  if (next === panel) {
    if (previous !== document.body.dataset.view) {
      el('scroll').dataset.date = ''
      render()
    }
    return
  }
  stopTrack()
  stopRadar()
  panel = next
  for (const id of ['dateTabs', 'forecast']) el(id).hidden = panel !== 'pressure'
  for (const id of ['track', 'radar']) el(id).hidden = panel !== id
  for (const id of ['pressure', 'track', 'radar']) {
    const active = id === panel
    el(id + 'Tab').classList.toggle('on', active)
    el(id + 'Tab').setAttribute('aria-pressed', active)
    const anchor = id === 'pressure' ? 'main' : id
    document.querySelector('#rail a[href="#' + anchor + '"]').classList.toggle('on', active)
  }
  render()
  showLayer()
}
const fold = (s) =>
  s
    .normalize('NFKC')
    .replace(/\s/g, '')
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
function search() {
  const q = fold(el('query').value)
  const found = q
    ? cities
        .filter((c) => fold(c.pref + c.name).includes(q) || fold(c.kana).includes(q))
        .sort((a, b) => Number(b.name === q) - Number(a.name === q))
    : favs.map(byId).filter(Boolean)
  el('results').innerHTML =
    found
      .slice(0, 80)
      .map((c) => `<button data-city="${c.id}">${c.name} <small>${c.pref} ・ ${c.kana}</small></button>`)
      .join('') || '<p>市区町村名を入力してください</p>'
  el('results').hidden = false
}
function choose(id) {
  el('query').value = ''
  el('results').hidden = true
  el('query').blur()
  document.body.classList.remove('searching')
  select(byId(id))
  window.scrollTo(0, 0)
}
function updateDock() {
  const view = el('watch').classList.contains('open') ? 'watch' : document.body.dataset.view
  for (const item of el('dock').children) {
    if (item.dataset.page === view) item.setAttribute('aria-current', 'page')
    else item.removeAttribute('aria-current')
  }
}
function closeWatch() {
  el('watch').classList.remove('open')
  updateDock()
}
function setup() {
  el('pickHour').innerHTML = Array.from(
    { length: 24 },
    (_, h) => `<option value="${h}">${h}時</option>`,
  ).join('')
  const layers = [...el('layers').querySelectorAll('button')]
  const saved = store.get('layers', [])
  function applyLayers(hidden) {
    for (const b of layers) {
      const k = b.dataset.layer
      document.body.classList.toggle('without-' + k, hidden.includes(k))
      b.setAttribute('aria-pressed', String(!hidden.includes(k)))
      b.disabled = hidden.length === layers.length - 1 && !hidden.includes(k)
    }
  }
  const hidden = layers.map((b) => b.dataset.layer).filter((k) => Array.isArray(saved) && saved.includes(k))
  applyLayers(hidden.length === layers.length ? [] : hidden)
  el('layers').onclick = (e) => {
    const target = e.target.closest('button')
    if (!target || target.disabled) return
    const hidden = layers
      .filter((b) => b.getAttribute('aria-pressed') === 'false')
      .map((b) => b.dataset.layer)
    const key = target.dataset.layer
    const keys = hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key]
    applyLayers(keys)
    store.set('layers', keys)
  }

  document.querySelector('.brand').onclick = el('prefs').onclick = () => el('credits').showModal()
  const reveal = (visible) => {
    el('reports').hidden = !visible
    el('bulletin').setAttribute('aria-expanded', String(visible))
    if (visible) {
      closeWatch()
      el('results').hidden = true
      el('reports').scrollTop = 0
    }
  }
  el('backOfficial').onclick = () => {
    closeWatch()
    window.scrollTo(0, 0)
    el('bulletin').focus()
    reveal(true)
  }
  el('bulletin').onclick = () => reveal(el('reports').hidden)
  el('dismissReports').onclick = () => {
    reveal(false)
    el('bulletin').focus()
  }
  el('retryAlerts').onclick = () => {
    if (!warningBusy) alerts(city, token)
  }
  document.querySelector('.officialCopy').onclick = () => {
    el('credits').close()
    reveal(true)
    el('bulletin').focus()
  }
  new ResizeObserver(() => {
    const h = el('official').offsetHeight
    document.documentElement.style.setProperty('--alerts', h + 'px')
    document.body.classList.toggle('longWarning', h > innerHeight / 3)
  }).observe(el('official'))
  el('place').onclick = () => {
    document.body.classList.add('searching')
    el('query').focus()
    search()
  }
  el('moreRows').onclick = () => {
    const on = document.body.classList.toggle('showAll')
    el('moreRows').setAttribute('aria-expanded', String(on))
    el('moreRows').textContent = on ? '− 詳細を閉じる' : '＋ 雨量・気圧値・湿度・風を開く'
  }
  el('spanMode').onclick = () => {
    const half = document.body.classList.toggle('half')
    el('spanMode').textContent = half ? '24時間幅' : '12時間幅'
    el('scroll').dataset.date = ''
    render()
  }
  el('weekly').onclick = (e) => {
    const jump = e.target.closest('[data-week]')
    if (jump) {
      const item = el('weekly').querySelectorAll('.weekList details')[+jump.dataset.week]
      item.open = true
      item.querySelector('summary').focus({ preventScroll: true })
      item.scrollIntoView({ block: 'start' })
      return
    }
    const day = e.target.closest('[data-day]')?.dataset.day
    if (day === undefined) return
    tab('pressure')
    el(+day ? 'tomorrow' : 'today').click()
    window.scrollTo(0, 0)
  }
  const light = matchMedia('(prefers-color-scheme: light)')
  const theme = () =>
    document.documentElement.classList.toggle(
      'light',
      el('scheme').value === 'light' || (el('scheme').value === 'system' && light.matches),
    )
  el('scheme').value = store.get('scheme', 'dark')
  el('scheme').onchange = () => {
    store.set('scheme', el('scheme').value)
    theme()
  }
  light.addEventListener('change', theme)
  theme()
  el('density').value = store.get('density', 'auto')
  const layout = () => {
    const mode = el('density').value
    document.body.classList.toggle('compact', mode === 'compact' || (mode === 'auto' && innerWidth < 960))
    document.body.classList.toggle('full', mode === 'full')
    el('scroll').dataset.date = ''
  }
  layout()
  el('density').onchange = () => {
    store.set('density', el('density').value)
    layout()
    tab('pressure')
    render()
  }
  el('dock').onclick = (e) => {
    const view = e.target.closest('button')?.dataset.page
    if (!view) return
    el('results').hidden = true
    if (view === 'watch') {
      document.dispatchEvent(new Event('sora-pause'))
      el('watch').classList.toggle('open')
      el('watch').scrollTop = 0
      updateDock()
      return
    }
    tab(view)
    window.scrollTo(0, 0)
  }
  el('nowButton').onclick = () => {
    el('scroll').dataset.date = ''
    resetSelection()
    el('today').click()
  }
  const compact = matchMedia('(max-width: 959px)')
  compact.addEventListener('change', () => {
    layout()
    closeWatch()
    document.body.classList.remove('wide')
    if (!compact.matches || !['weekly', 'pollen'].includes(document.body.dataset.view)) tab(panel)
    render()
  })
  let lastWidth = window.innerWidth
  window.addEventListener('resize', () => {
    if (lastWidth === window.innerWidth) return
    lastWidth = window.innerWidth
    if (panel === 'pressure' && document.body.dataset.view === 'pressure' && el('grid').clientWidth) {
      el('scroll').dataset.date = ''
      render()
    }
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeWatch()
      reveal(false)
      document.body.classList.remove('searching')
    }
  })

  document.querySelectorAll('[data-icon]').forEach((n) => (n.innerHTML = icon(n.dataset.icon)))
  el('query').oninput = el('query').onfocus = search
  el('query').onkeydown = (e) => {
    if (e.isComposing) return
    if (e.key === 'Escape') el('results').hidden = true
    const b = el('results').querySelector('button')
    if (e.key === 'Enter' && b && !el('results').hidden) choose(b.dataset.city)
    if (e.key === 'ArrowDown') b?.focus()
  }
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search,#add,#place')) {
      el('results').hidden = true
      document.body.classList.remove('searching')
    }
    const b = e.target.closest('[data-city]')
    if (b) choose(b.dataset.city)
  })
  el('star').onclick = () => {
    favs = favs.includes(city.id) ? favs.filter((x) => x !== city.id) : [city.id, ...favs]
    store.set('favorites', favs)
    watch()
    diagnostics()
    message(favs.includes(city.id) ? 'ウォッチリストに追加しました' : 'ウォッチリストから外しました')
  }
  el('add').onclick = () => {
    closeWatch()
    document.body.classList.add('searching')
    el('query').focus()
    search()
  }
  el('watchButton').onclick = () => {
    if (innerWidth < 1280 || document.body.classList.contains('compact')) el('watch').classList.toggle('open')
    else document.body.classList.toggle('hideWatch')
  }
  el('watchSwitch').onclick = (e) => {
    const target = e.target.closest('[data-watch]')?.dataset.watch
    if (target) {
      el('watch').dataset.section = target
      for (const b of el('watchSwitch').children)
        b.setAttribute('aria-pressed', String(b.dataset.watch === target))
    }
  }
  el('close').onclick = closeWatch
  el('refresh').onclick = () => select(city, true)
  el('geo').onclick = () => {
    if (!navigator.geolocation) return message('このブラウザでは現在地を利用できません')
    message('現在地を確認中…')
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const c = nearest({ lat: coords.latitude, lon: coords.longitude }, cities)
        choose(c.id)
        message('最寄りの代表点 ・ ' + c.pref + c.name)
      },
      (e) => {
        logFailure('現在地', e.message)
        message(
          [
            '現在地を取得できません',
            '位置情報の利用が許可されていません',
            '現在地を特定できません',
            '位置情報の取得がタイムアウトしました',
          ][e.code] || '現在地を取得できません',
        )
      },
      { timeout: 12000, maximumAge: 60000 },
    )
  }
  for (const id of ['pressure', 'track', 'radar']) {
    const b = el(id + 'Tab')
    b.onclick = () => tab(id)
    b.setAttribute('aria-pressed', id === panel)
  }
  el('rail').onclick = (e) => {
    const hash = e.target.closest('a')?.hash
    if (hash === '#main' || hash === '#hourly') tab('pressure')
    else if (hash === '#life') el('life').open = true
    else if (hash === '#track' || hash === '#radar') {
      e.preventDefault()
      tab(hash.slice(1))
      window.scrollTo(0, 0)
    }
  }
  el('expand').onclick = () => {
    document.body.classList.toggle('wide')
    el('scroll').dataset.date = ''
    render()
  }
  for (const [i, k] of ['today', 'tomorrow'].entries())
    el(k).onclick = () => {
      resetSelection()
      el('scroll').dataset.date = ''
      activeDay = i
      el('today').classList.toggle('on', i === 0)
      el('tomorrow').classList.toggle('on', i === 1)
      render()
    }
}
async function refreshList() {
  for (const id of favs.slice(0, 5)) {
    if (city.id !== id && byId(id)) await loadForecast(byId(id))
  }
}
async function init() {
  try {
    cities = await request(new URL('./cities.json', location.href).href, (x) => x)
  } catch (e) {
    el('place').textContent = '地点一覧を取得できません'
    logFailure('地点一覧', e.message)
    el('notice').textContent = failureReason(e.message)
    el('refresh').onclick = () => location.reload()
    return
  }
  setup()
  initPollen(cities).then((show) => {
    showPollen = show
    showPollen?.(city)
  })
  select(byId(store.get('selected')) || byId('13201'))
  refreshList()
  let last = Date.now()
  function tick(event) {
    if (document.hidden) return
    if (event && !warningBusy) warningIssue = '再確認中'
    refreshSafety()
    const live = el('liveLine')
    if (live) live.style.left = ((+jst().slice(11, 13) + Number(jst().slice(14)) / 60) * 100) / 24 + '%'
    if (Date.now() - last >= 15 * 60000) {
      last = Date.now()
      select(city, false)
      refreshList()
    } else if (now() !== hour(last)) {
      last = Date.now()
      select(city, false)
      refreshList()
    } else if (
      !warningBusy &&
      (event || Date.now() - lastAlertCheck >= 300000 || Date.now() < lastAlertCheck)
    )
      alerts(city, token)
  }
  window.addEventListener('online', tick)
  setInterval(tick, 60000)
  document.addEventListener('visibilitychange', tick)
}
async function registerUpdates() {
  if (!('serviceWorker' in navigator)) return
  try {
    const registration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
    const notify = () => {
      if (registration.active) message('新版を確認しました。準備ができ次第、自動で切り替えます。')
    }
    registration.addEventListener('updatefound', notify)
    if (registration.installing) notify()
    // Existing tabs must discover deployments even if the user never navigates.
    const check = () => {
      if (!document.hidden && navigator.onLine && !registration.installing)
        registration.update().catch((e) => logFailure('更新確認', e.message))
    }
    setInterval(check, 5 * 60000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    window.addEventListener('pageshow', (e) => {
      if (e.persisted) check()
    })
  } catch (e) {
    logFailure('オフライン保存', e.message)
  }
}
el('prefs').textContent = el('version').textContent = 'v' + new URL(import.meta.url).searchParams.get('v')
registerUpdates()
init()
