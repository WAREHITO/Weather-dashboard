import { initPollen } from './pollen.js?v=3.2.1'
import { showRadar, stopRadar } from './radar-view.js?v=3.2.1'
import { meteo } from './meteo.js?v=3.2.1'
import { applyPressure } from './pressure.js?v=3.2.1'
import { el, fmt, signed, tone, escapeText as esc, request, dateLabel } from './shared.js?v=3.2.1'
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
  warnings,
  laundry,
  clothes,
  discomfort,
} from './weather.js?v=3.2.1'
import { chart, week } from './chart.js?v=3.2.1'
import { icon, weather } from './icons.js?v=3.2.1'
import { showTrack, stopTrack } from './track.js?v=3.2.1'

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
  if (id === city.id || favs.includes(id)) {
    diagnostics()
    if (Boolean(previous?.error) !== Boolean(error)) watch()
  }
}
function diagnostics() {
  let html = '',
    n = 0,
    all = 0
  for (const id of new Set([city.id, ...favs])) {
    const items = sources.get(id)
    if (!items) continue
    html += '<h3>' + byId(id).name + '</h3>'
    for (const [name, { state, error }] of items) {
      if (error) {
        all++
        if (id === city.id) n++
      }
      html += `<div class="source"><span>${name}</span><span class="${error ? 'down' : state === '取得済み' ? 'up' : ''}">${esc(state)}</span>${error ? '<code>' + esc(error) + '</code>' : ''}</div>`
    }
  }
  el('notice').innerHTML = all
    ? `<a href="#sources">${icon('alert', 15)} ${n ? '選択地点で ' + n + ' 件の取得失敗' : 'お気に入り地点で取得失敗'}　詳細を見る ↓</a>`
    : ''
  el('sources').innerHTML =
    head('info', 'データ取得状況') +
    html +
    '<p>— は未取得または欠測。HTTP 番号がない場合はブラウザが応答を読み取れませんでした。</p>'
}
function watch() {
  const a = favs.map(byId).filter(Boolean)
  el('favorites').innerHTML =
    '<div class="watchrow caption"><span>地点</span><span>気温 °C</span><span>気圧 hPa</span><span>前時比</span></div>' +
    (a
      .map((c) => {
        const rows = cache(c.id)?.hours,
          t = now()
        const r = rows?.find((x) => x.time === t),
          p = rows?.find((x) => x.time === addHours(t, -1))?.pressure
        const diff = valid(p) && valid(r?.pressure) ? r.pressure - p : null
        const stale = cache(c.id) && (!fresh.has(c.id) || Date.now() - cache(c.id).at > 3600000)
        const failed = [...(sources.get(c.id)?.values() || [])].some((x) => x.error)
        return `<button class="watchrow ${city.id === c.id ? 'active' : ''}" data-city="${c.id}"><span>${failed ? '⚠ ' : ''}${c.name}${stale ? ' (保存)' : ''}</span><span>${fmt(r?.temp, 1)}</span><span>${fmt(r?.pressure, 1)}</span><span class="${tone(diff)}">${signed(diff)}</span></button>`
      })
      .join('') || '<p>地点名の星を押すと登録できます。</p>') +
    (a.length > 5 ? '<p>自動更新は先頭5地点と選択中の地点です。</p>' : '')
  el('star').innerHTML = icon('star', 20)
  el('star').setAttribute('aria-pressed', favs.includes(city.id))
}
function render() {
  const f = cache(city.id),
    t = now(),
    list = days(f, t.slice(0, 10)),
    d = list[activeDay]
  const r = list[0].rows[Number(t.slice(11, 13))]
  const wx = weather(r.code, t < list[0].rise || t >= list[0].set, 42)
  el('place').textContent = city.name
  el('region').textContent = city.pref
  el('date').textContent =
    panel === 'track' ? '雨量・降雪量' : panel === 'radar' ? '気象庁' : dateLabel(d.date)
  document.title = city.name + 'の天気 | そらチャート'
  const stale = f && (!fresh.has(city.id) || Date.now() - f.at > 3600000)
  const stamp = f ? jst(f.at).slice(5).replace('T', ' ') : ''
  const loading = jobs.has(city.id)
  el('timestamp').textContent =
    (f ? (stale || loading ? '保存 ' : '更新 ') + stamp : '') + (loading ? ' 取得中…' : '')
  el('refresh').disabled = loading
  const mini = weather(r.code, t < list[0].rise || t >= list[0].set, 25)
  el('mini').innerHTML =
    mini.pic +
    ' <b>' +
    fmt(r.temp, 1) +
    '°C</b> ' +
    mini.name +
    '　' +
    icon('drop', 15) +
    ' ' +
    fmt(r.prob) +
    '%　' +
    icon('wind', 16) +
    ' ' +
    fmt(r.speed, 1) +
    ' m/s <small>' +
    (stale ? '保存値 ' : '') +
    (f ? stamp : '') +
    '</small>'
  el('detail').innerHTML =
    head('sun', city.name + ' ・ 現在の予報') +
    `<div class="current">${wx.pic}<strong>${fmt(r.temp, 1)}°</strong><span>${wx.name}</span></div><p>${f ? stamp + ' 取得 ・ ' + f.models.length + '/5 モデル' + (stale ? '（保存値）' : '') : '予報なし'}</p>` +
    matrix([
      ['降水確率', fmt(r.prob) + ' %'],
      ['湿度', fmt(r.rh) + ' %'],
      ['風向風速', wind(r.direction) + ' ' + fmt(r.speed, 1) + ' m/s'],
      ['紫外線指数', fmt(r.uv, 1)],
      ['露点', fmt(r.dew, 1) + ' °C'],
      ['日の出 / 日の入り', (list[0].rise?.slice(11) || '—') + ' / ' + (list[0].set?.slice(11) || '—')],
    ])
  if (panel === 'pressure') chart(d, t)
  week(list)
  const l = laundry(list[0].rows),
    di = discomfort(r.temp, r.rh)
  el('life').innerHTML =
    head('sun', '生活指数') +
    `<div class="metrics"><div>今日の洗濯指数<b>${fmt(l)} <small>/ 100</small></b></div><div>不快指数<b>${fmt(di, 1)}</b></div><div>露点<b>${fmt(r.dew, 1)} <small>°C</small></b></div><div>紫外線指数<b>${fmt(r.uv, 1)}</b></div></div>` +
    head('shirt', 'おすすめコーデ ・ 現在') +
    matrix(clothes(r).map(([k, v]) => [k, v ?? '—']))
  watch()
  diagnostics()
}
function loadForecast(c, force = false) {
  const id = c.id
  if (jobs.has(id)) return jobs.get(id)
  const m = cache(id)
  if (!force && m && hour(m.at) === now() && Date.now() - m.at < 15 * 60000 && fresh.has(id)) return
  fresh.delete(id)
  for (const label of names) sources.get(id)?.delete(label)
  const group = 'Open-Meteo ・ 5モデル'
  status(id, group, '取得中')
  const job = meteo(
    forecastUrl(c),
    (data) => parseForecast(data, now()),
    (n, limit) => status(id, group, '取得中 ・ 再試行 ' + n + '/' + limit),
  )
    .then(({ forecast, states }) => {
      save(id, forecast)
      sources.get(id).delete(group)
      for (const [i, state] of states.entries()) sources.get(id).set(names[i], { state })
    })
    .catch((error) => status(id, group, '失敗', error.message))
    .finally(() => {
      jobs.delete(id)
      if (city.id === id) render()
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
  const heading = head('alert', '警報・注意報')
  const area = Object.values(c.areas).join('・')
  const link = `<p>${area} ／ <a href="${jma}warning/#area_type=offices&area_code=${c.office}&lang=ja" target="_blank" rel="noopener">気象庁で確認 ↗</a></p>`
  el('alerts').innerHTML = ''
  el('warning').innerHTML = heading + '<p>確認中…</p>' + link
  try {
    const a = await official(
      c,
      '気象庁 警報',
      jma + 'warning/data/r8/' + c.office + '.json',
      (d) => warnings(d, c.areas),
      v,
    )
    if (token !== v) return
    const text = esc(a.join(' ／ '))
    el('alerts').innerHTML = text ? `<a href="#warning">${icon('alert', 16)} ${text}</a>` : ''
    el('warning').innerHTML =
      heading + '<p>' + (text || '発表中の警報・注意報なし') + '<br>' + jst().slice(11) + ' 確認</p>' + link
  } catch {
    if (token === v) el('warning').innerHTML = heading + '<p>発表状況は取得できません</p>' + link
  }
}
async function stations(c, v) {
  const h = head('wind', 'アメダス実況')
  el('station').innerHTML = h + '<p>取得中…</p>'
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
    if (list.status === 'rejected' || time.status === 'rejected') throw Error()
    const stamp = time.value.replace(/[-:T]/g, '') + '00'
    const a = await official(
      c,
      '気象庁 観測値',
      jma + 'amedas/data/map/' + stamp + '.json',
      (d) => observation(c, list.value, d),
      v,
    )
    if (token !== v) return
    el('station').innerHTML =
      h +
      '<p>' +
      time.value.slice(5).replace('T', ' ') +
      ' 観測</p>' +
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
  } catch {
    if (token === v) el('station').innerHTML = h + '<p>実況を取得できません</p>'
  }
}
function select(c, force = false) {
  if (!c) return
  city = c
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
  if (panel === 'radar') showRadar(city, cities, (s, e) => status(id, '気象庁 雨雲レーダー', s, e))
}
function tab(next) {
  const previous = document.body.dataset.view
  document.body.dataset.view = next === 'track' ? 'radar' : next
  closeWatch()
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
  el('dock').onclick = (e) => {
    const view = e.target.closest('button')?.dataset.page
    if (!view) return
    el('results').hidden = true
    if (view === 'watch') {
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
    el('today').click()
  }
  const compact = matchMedia('(max-width: 950px)')
  compact.addEventListener('change', () => {
    closeWatch()
    document.body.classList.remove('wide')
    tab(panel)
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
    if (e.key === 'Escape') closeWatch()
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
    if (!e.target.closest('.search,#add')) el('results').hidden = true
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
    el('query').focus()
    search()
  }
  el('watchButton').onclick = () => {
    if (matchMedia('(max-width: 950px)').matches) el('watch').classList.toggle('open')
    else document.body.classList.toggle('hideWatch')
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
      (e) => message('現在地を取得できません ・ ' + e.message),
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
    el('notice').textContent = e.message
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
  function tick() {
    if (document.hidden) return
    if (Date.now() - last >= 15 * 60000) {
      last = Date.now()
      select(city, false)
      refreshList()
    } else if (now() !== hour(last)) {
      last = Date.now()
      select(city, false)
      refreshList()
    }
  }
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
        registration.update().catch(() => message('アプリの更新確認に失敗しました。自動で再確認します。'))
    }
    setInterval(check, 5 * 60000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    window.addEventListener('pageshow', (e) => {
      if (e.persisted) check()
    })
  } catch (e) {
    message('オフライン保存失敗 ・ ' + e.message)
  }
}
el('version').textContent = 'v' + new URL(import.meta.url).searchParams.get('v')
registerUpdates()
init()
