import { el, fmt, signed, tone, pill, escapeText as esc, request, dateLabel } from './shared.js'
import {
  models,
  names,
  levels,
  jst,
  hour,
  addHours,
  valid,
  forecastUrl,
  normalize,
  combine,
  days,
  wind,
  nearest,
  observation,
  warnings,
  laundry,
  clothes,
  discomfort,
} from './weather.js'
import { chart, week } from './chart.js'
import { icon, weather } from './icons.js'
import { showTrack, stopTrack } from './track.js'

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
  tracking = false,
  token = 0
let favs = store.get('favorites', ['13201', '13104'])
const byId = (id) => cities.find((c) => c.id === id)
const matrix = (rows) =>
  '<dl>' + rows.map(([l, v]) => '<div><dt>' + l + '</dt><dd>' + v + '</dd></div>').join('') + '</dl>'
const head = (i, t) => '<h2>' + icon(i) + t + '</h2>'
const jma = 'https://www.jma.go.jp/bosai/'
const now = () => hour(Date.now())
const cache = (id) => {
  if (!forecasts.has(id)) forecasts.set(id, store.get('cache:' + id))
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
  sources.get(id).set(key, { state, error })
  if (id === city.id || favs.includes(id)) diagnostics()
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
      html += `<div class="source"><span>${name}</span><span class="${error ? 'down' : state === '取得済み' ? 'up' : ''}">${state}</span>${error ? '<code>' + esc(error) + '</code>' : ''}</div>`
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
  el('date').textContent = tracking ? '24時間先まで' : dateLabel(d.date)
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
  if (!tracking) chart(d, t)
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
async function loadForecast(c, force = false) {
  const id = c.id
  if (jobs.has(id)) return jobs.get(id)
  const m = cache(id)
  sources.get(id)?.delete('合成')
  if (
    !force &&
    m &&
    hour(m.at) === now() &&
    Date.now() - m.at < 15 * 60000 &&
    fresh.has(id) &&
    sources.get(id)?.has('MSM')
  )
    return
  fresh.delete(id)
  const payload = {}
  let partialTimer
  function publishPartial() {
    if (m || !jobs.has(id)) return
    try {
      forecasts.set(id, combine(payload, now().slice(0, 10)))
      fresh.add(id)
      if (city.id === id) render()
      else watch()
    } catch (e) {
      status(id, '合成', '失敗', e.message)
    }
  }
  const job = Promise.all(
    models.map(async (model, i) => {
      const label = names[i],
        url = forecastUrl(c, model)
      status(id, label, '取得中')
      try {
        payload[model] = await request(url, (data) => {
          const n = normalize(data, model)
          if (
            !Object.keys(n.hours).some(
              (t) => t.startsWith(now().slice(0, 10)) && Object.keys(n.hours[t]).length,
            )
          )
            throw Error('本日の予報なし')
          return n
        })
        if (!m) {
          clearTimeout(partialTimer)
          partialTimer = setTimeout(publishPartial, 250)
        }
        const r = payload[model].hours[now()] || {}
        const missing = Object.entries({
          temp: '気温',
          pressure: '気圧',
          rh: '湿度',
          rain: '降水',
          speed: '風',
          uv: 'UV',
          dew: '露点',
          sun: '日照',
          ...(i >= 2 ? { prob: '確率' } : {}),
        })
          .filter(([k]) => !valid(r[k]))
          .map(([, v]) => v)
        status(id, label, missing.length ? '欠測 ' + missing.join('・') : '取得済み')
      } catch (e) {
        status(id, label, '失敗', e.message)
      }
    }),
  )
    .then(() => {
      clearTimeout(partialTimer)
      sources.get(id)?.delete('合成')
      if (Object.keys(payload).length) {
        try {
          save(id, combine(payload, now().slice(0, 10)))
        } catch (e) {
          status(id, '合成', '失敗', e.message)
        }
      }
    })
    .finally(() => {
      jobs.delete(id)
      if (city.id === id) render()
      else watch()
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
  el('watch').classList.remove('open')
  el('scroll').dataset.date = ''
  render()
  loadForecast(c, force)
  alerts(c, token)
  stations(c, token)
  render()
  if (tracking) runTrack(force)
}
function runTrack(force) {
  const id = city.id
  showTrack(city, cities, (s, e) => status(id, '雨雪経路・MSM', s, e), force)
}
function tab(on) {
  tracking = on
  for (const id of ['dateTabs', 'forecast']) el(id).hidden = on
  el('track').hidden = !on
  el('pressureTab').classList.toggle('on', !on)
  el('trackTab').classList.toggle('on', on)
  render()
  if (on) runTrack(false)
  else stopTrack()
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
function setup() {
  document.querySelectorAll('[data-icon]').forEach((n) => (n.innerHTML = icon(n.dataset.icon)))
  el('key').innerHTML = levels.map((_, i) => pill(i)).join('') + '<small>海面更正気圧 ・ 1時間足</small>'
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
    el('watch').classList.remove('open')
    el('query').focus()
    search()
  }
  el('watchButton').onclick = () => {
    if (matchMedia('(max-width: 950px)').matches) el('watch').classList.toggle('open')
    else document.body.classList.toggle('hideWatch')
  }
  el('close').onclick = () => el('watch').classList.remove('open')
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
  el('pressureTab').onclick = () => tab(false)
  el('trackTab').onclick = () => tab(true)
  el('rail').onclick = (e) => {
    const a = e.target.closest('a')
    if (a?.hash === '#track' || a?.hash === '#main' || a?.hash === '#hourly') {
      tab(a.hash === '#track')
      if (a.hash === '#track') {
        e.preventDefault()
        window.scrollTo(0, 0)
      }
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
init()
if ('serviceWorker' in navigator)
  navigator.serviceWorker.register('./sw.js').catch((e) => message('オフライン保存失敗 ・ ' + e.message))
