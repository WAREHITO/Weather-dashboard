import { cat, designs } from './kittens.js?v=3.2'
import { hourlyPanel } from './pollen-hourly.js?v=3.2'
import { nearest, valid } from './weather.js?v=3.2'
import { el, request } from './shared.js?v=3.2'

export const ranks = [
  [0, '少ない', '10未満', '#50d8b5'],
  [10, 'やや多い', '10〜30未満', '#71baff'],
  [30, '多い', '30〜50未満', '#ffd265'],
  [50, '非常に多い', '50〜100未満', '#ffa76a'],
  [100, '極めて多い', '100以上', '#ff7992'],
]
export function pollenRank(value) {
  if (!valid(value) || value < 0) return null
  return ranks.reduce((level, [min], i) => (value >= min ? i : level), 0)
}
export function peakDay(values) {
  let index = -1
  values.forEach((v, i) => {
    if (pollenRank(v) !== null && (index < 0 || v > values[index])) index = i
  })
  return index
}

let design = 1
export function kitten(level) {
  return cat(level, design, ranks[level][3])
}

const link = 'https://www.env.go.jp/chemi/anzen/kafun/'
const forecastBase = 'https://weathernews.jp/pollen/'

function localForecast(directory, city) {
  const region = Object.keys(directory).find((key) => directory[key].includes(city.id))
  const a = el('localPollen')
  a.href = region ? forecastBase + region + '/' + city.id + '/' : forecastBase
  a.textContent = (region ? city.name + 'の' : '全国の') + '花粉予報 ↗'
}
const dateText = (i) => {
  const d = new Date(Date.UTC(2026, 0, 1 + i))
  return d.getUTCMonth() + 1 + '月' + d.getUTCDate() + '日'
}
export async function initPollen(cities, store) {
  const saved = store.get('cat', 1)
  if (Number.isInteger(saved) && designs[saved]) design = saved
  const root = el('pollen')
  root.innerHTML = `<h2>${cat(0, 0, ranks[0][3])}花粉飛散情報</h2>
  <div id="wxPanel"></div>
  <div class="pollenOut"><a id="localPollen" href="${forecastBase}" target="_blank" rel="noreferrer">全国の花粉予報 ↗</a><small>ウェザーニュース</small></div>
  <div id="pastPollen">過去の観測記録を読み込み中…</div>
  <details id="pollenCalc"><summary>別の観測値でランクを調べる</summary>
  <p>スギまたはヒノキの1日あたりの観測値（個/cm²）を入力してください。空気中の濃度（個/m³）は使えません。</p>
  <label>観測値 <input type="number" min="0" step="any" inputmode="decimal" id="pollenCount" placeholder="個/cm²"/></label>
  <output for="pollenCount" id="personalRank"></output></details>
  <div id="pollenGuide">
  <div id="catOptions" role="group" aria-label="シャム猫のデザイン">${designs.map((name, i) => `<button aria-pressed="${design === i}">${'ABCD'[i]} ${name}</button>`).join('')}</div>
  <h3>飛散量の5段階 <small>1日あたりの個数 / cm²</small></h3>
  <div class="pollenRanks">${ranks.map(([, name, range, color], i) => `<div style="color:${color}">${kitten(i)}<b>${name}</b><small>${range}</small></div>`).join('')}</div>
  <p>日本花粉学会「花粉情報等標準化委員会」2023年12月1日発表の基準。症状の強さには個人差があります。</p></div>`
  const showHourly = hourlyPanel()
  const options = el('catOptions')
  Array.from(options.children).forEach((button, i) => {
    button.onclick = () => {
      design = i
      store.set('cat', i)
      for (const choice of options.children) choice.setAttribute('aria-pressed', choice === button)
      for (const icon of root.querySelectorAll(':is(#pollenGuide,#personalRank,#pollenValue) .kitten'))
        icon.outerHTML = kitten(+icon.dataset.level)
    }
  })
  el('pollenCount').oninput = (e) => {
    const level = pollenRank(e.target.valueAsNumber)
    el('personalRank').innerHTML =
      level === null
        ? e.target.validity.valid
          ? ''
          : '0以上の数値を入力してください'
        : kitten(level) + '<b style="color:' + ranks[level][3] + '">' + ranks[level][1] + '</b>'
  }
  const directory = await request(new URL('./pollen-links.json', location.href).href, (x) => x).catch((e) => {
    el('localPollen').after(document.createTextNode('地点別リンク取得失敗 ' + e.message))
    return {}
  })
  let reports
  try {
    reports = await request(new URL('./pollen-2026.json', location.href).href, (data) =>
      data.map((r) => ({ ...cities.find((c) => c.id === r.id), ...r })),
    )
  } catch (e) {
    el('pastPollen').textContent = '過去の観測記録を取得できません。' + e.message
    return (city, force) => {
      showHourly(city, force)
      localForecast(directory, city)
    }
  }
  el('pastPollen').innerHTML =
    `<div class="pollenHeading"><strong>スギ・ヒノキの日別記録</strong><span>2026年 1〜5月</span></div>
  <select aria-label="花粉の観測地点" id="pollenPlace">${reports.map((r, i) => `<option value="${i}">${r.pref}　${r.name}</option>`).join('')}</select>
  <div class="species"><button id="cedar">スギ</button><button id="cypress">ヒノキ</button></div>
  <div id="pollenValue" aria-live="polite"></div>
  <div id="pollenPlot"></div>
  <div class="pollenMonths">${[1, 2, 3, 4, 5].map((n) => '<span>' + n + '月</span>').join('')}</div>
  <div class="pollenStepper"><button aria-label="前の観測日" id="prevPollen">‹</button><input aria-label="過去の観測日" type="range" min="0" max="150" id="pollenDay"/><button aria-label="次の観測日" id="nextPollen">›</button><button id="peakPollen">最多日</button></div>
  <p>出典　<a href="${link}" target="_blank" rel="noreferrer">環境省 花粉飛散量調査 ↗</a>（ダーラム法）<br>斜線は欠測・記録なし。グラフは選んだ観測地点の日別値です。</p>`
  el('pollenValue').after(el('pollenGuide'))
  let species = 'cedar',
    cityId
  const range = el('pollenDay'),
    place = el('pollenPlace')
  function draw() {
    const values = reports[+place.value][species],
      peak = peakDay(values)
    const max = Math.max(1, values[peak] || 0)
    for (const key of ['cedar', 'cypress']) el(key).setAttribute('aria-pressed', key === species)
    el('pollenPlot').innerHTML =
      values
        .map((v) => {
          const level = pollenRank(v)
          return level === null
            ? '<i class="gap"></i>'
            : `<i style="height:${Math.max(1, (100 * v) / max)}%;background:${ranks[level][3]}"></i>`
        })
        .join('') + '<span id="pollenCursor"></span>'
    function show(i) {
      const v = values[i],
        level = pollenRank(v)
      ;[...root.querySelectorAll('.pollenRanks > div')].forEach((item, index) =>
        item.classList.toggle('rankActive', index === level),
      )
      range.value = i
      range.setAttribute('aria-valuetext', dateText(i))
      el('prevPollen').disabled = i === 0
      el('nextPollen').disabled = i === values.length - 1
      el('pollenCursor').style.left = (100 * (i + 0.5)) / values.length + '%'
      const date = '2026年' + dateText(i) + (i === peak ? ' ・ 最多日' : '')
      el('pollenValue').innerHTML =
        level === null
          ? `<div><small>${date}</small><b>記録なし</b></div>`
          : `${kitten(level)}<div><small>${date}</small><b style="color:${ranks[level][3]}">${ranks[level][1]}</b></div><strong>${v.toFixed(1)}<small>個/cm²</small></strong>`
    }
    range.oninput = () => show(+range.value)
    el('prevPollen').onclick = () => show(+range.value - 1)
    el('nextPollen').onclick = () => show(+range.value + 1)
    el('peakPollen').disabled = peak < 0
    el('peakPollen').onclick = () => show(peak)
    el('pollenPlot').onclick = (e) => {
      const box = e.currentTarget.getBoundingClientRect()
      show(
        Math.max(
          0,
          Math.min(values.length - 1, Math.floor(((e.clientX - box.left) * values.length) / box.width)),
        ),
      )
    }
    show(Math.max(0, peak))
  }
  place.onchange = draw
  for (const key of ['cedar', 'cypress'])
    el(key).onclick = () => {
      species = key
      draw()
    }
  return (city, force) => {
    showHourly(city, force)
    if (city.id === cityId) return
    cityId = city.id
    localForecast(directory, city)
    const local = reports.filter((r) => r.pref === city.pref)
    place.value = reports.indexOf(nearest(city, local.length ? local : reports))
    draw()
  }
}
