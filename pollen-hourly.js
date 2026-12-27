import { el, request } from './shared.js?v=3.2.1'

const source = 'https://wxtech.weathernews.com/opendata/v1/pollen'
const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)

export function parseHourly(csv, id, day) {
  const [header, ...rows] = csv.trim().split(/\r?\n/)
  if (header !== 'citycode,date,pollen') throw Error('花粉CSVの形式が異なります')
  const hours = Array(24).fill(null)
  const seen = new Set()
  for (const row of rows) {
    const [city, date, value, extra] = row.split(',')
    const hour = date?.match(/^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):00:00\+09:00$/)
    if (!hour || hour[1] !== day || city.padStart(5, '0') !== id || seen.has(hour[2]) || extra !== undefined)
      throw Error('地点・観測時刻または列数が不正です')
    seen.add(hour[2])
    if (value === '-9999' || value === '') continue
    if (!/^\d+(\.\d+)?$/.test(value) || !Number.isFinite(+value)) throw Error('花粉飛散数が不正です')
    hours[+hour[2]] = +value
  }
  return hours
}

function drawHours(hours, day) {
  const last = hours.findLastIndex((v) => v !== null)
  const count = hours.filter((v) => v !== null).length
  const max = Math.max(1, ...hours)
  const plot = el('wxPlot')
  el('wxResult').innerHTML = '<span></span><b></b>'
  plot.innerHTML = hours
    .map((v, i) => {
      const label = i + '時　' + (v === null ? '記録なし' : v + ' 個/cm²')
      return `<button type="button" aria-label="${label}" title="${label}"><i class="${v === null ? 'gap' : ''}" style="height:${v === null ? 100 : Math.max(2, (100 * v) / max)}%"></i></button>`
    })
    .join('')
  const show = (i) => {
    el('wxResult').firstChild.textContent =
      (day === today() ? '今日' : '過去') + '　' + i + '時' + (i === last ? ' ・ 最終記録' : '')
    el('wxResult').lastChild.textContent = hours[i] === null ? '記録なし' : hours[i] + ' 個/cm²'
    Array.from(plot.children).forEach((bar, j) => bar.setAttribute('aria-pressed', i === j))
  }
  Array.from(plot.children).forEach((bar, i) => (bar.onclick = () => show(i)))
  plot.onpointerdown = (event) => plot.setPointerCapture(event.pointerId)
  plot.onpointermove = plot.onpointerup = (event) => {
    if (!plot.hasPointerCapture(event.pointerId)) return
    const box = plot.getBoundingClientRect()
    show(Math.min(23, Math.max(0, Math.floor((24 * (event.clientX - box.left)) / box.width))))
  }
  show(last)
  el('wxCount').textContent =
    count + '時間分の記録　' + (count === 24 ? 'グラフをなぞって確認' : '斜線は記録なし')
  el('wxGraph').hidden = false
}

export function hourlyPanel() {
  const panel = el('wxPanel')
  panel.innerHTML = `<div class="pollenHeading"><strong id="wxPlace"></strong><span>時間別 ・ 日本時間</span></div>
    <div class="wxControls"><input type="date" id="wxDay" aria-label="時間別の観測日" min="2022-02-03"/>
    <button id="wxToday">今日</button><button id="wxSpring">2026/3/1</button></div>
    <div id="wxResult" aria-live="polite"></div>
    <div id="wxGraph" hidden><div id="wxPlot"></div>
    <div class="pollenMonths"><span>0時</span><span>6時</span><span>12時</span><span>18時</span></div>
    <small id="wxCount"></small></div>
    <details hidden id="wxError"><summary>取得の詳細</summary><div></div></details>
    <p><a href="https://wxtech.weathernews.com/products/data/services/opendata-pollen/" target="_blank" rel="noreferrer">ウェザーニュースのポールンロボで観測 ↗</a><br>季節限定の配信です。樹種別の内訳はなく、学会の5段階判定には使いません。</p>`
  const picker = el('wxDay')
  picker.value = picker.max = today()
  let selected,
    visible = false,
    follow = true,
    sequence = 0,
    active = '',
    timer
  const cache = new Map()
  function update(force = false) {
    if (!selected) return
    picker.max = today()
    if (follow) picker.value = picker.max
    const day = picker.value,
      id = selected.id,
      key = id + '/' + day
    el('wxPlace').textContent = selected.name + 'の花粉'
    if (!force && active === key) return
    const turn = ++sequence
    clearTimeout(timer)
    active = ''
    el('wxGraph').hidden = el('wxError').hidden = true
    if (!day || !picker.validity.valid) {
      el('wxResult').textContent = '2022年2月3日から今日までの日付を選んでください'
      return
    }
    el('wxResult').textContent = '観測記録を確認中…'
    if (!visible) return
    active = key
    const date = day.replaceAll('-', '')
    const url = source + '?' + new URLSearchParams({ citycode: id, start: date, end: date })
    timer = setTimeout(async () => {
      let data = cache.get(key)
      if (force || !data || Date.now() - data.time >= 15 * 60000) {
        try {
          const hours = await request(url, (csv) => parseHourly(csv, id, day), true)
          data = { hours, time: Date.now() }
        } catch (error) {
          data = { error, time: Date.now() }
        }
        if (turn !== sequence) return
        if (cache.size >= 48) cache.delete(cache.keys().next().value)
        cache.set(key, data)
      }
      if (turn !== sequence) return
      const { error, hours } = data
      if (error) {
        el('wxResult').textContent =
          error.status === 404 && error.message.includes('data does not exist')
            ? 'この日の配信データはありません'
            : '取得不可'
        el('wxError').lastChild.textContent = error.message
        el('wxError').hidden = false
      } else if (!hours.some((v) => v !== null)) {
        el('wxResult').textContent = 'この日の観測値はすべて欠測です'
      } else drawHours(hours, day)
    }, 250)
  }
  picker.onchange = () => {
    follow = picker.value === today()
    update()
  }
  el('wxToday').onclick = () => {
    follow = true
    update()
  }
  el('wxSpring').onclick = () => {
    follow = false
    picker.value = '2026-03-01'
    update()
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    if (visible) {
      if (!cache.has(active) || Date.now() - cache.get(active).time >= 15 * 60000) active = ''
      update()
    }
  }).observe(panel)
  return (city, force) => {
    selected = city
    if (follow && cache.has(active) && Date.now() - cache.get(active).time >= 15 * 60000) active = ''
    update(force)
  }
}
