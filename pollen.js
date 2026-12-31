import { cat, lockedCat } from './kittens.js?v=5.0.1'
import { hourlyPanel } from './pollen-hourly.js?v=5.0.1'
import { nearest, valid } from './weather.js?v=5.0.1'
import { el, request, logFailure, failureReason } from './shared.js?v=5.0.1'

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

export function kitten(level) {
  return cat(level, ranks[level][3])
}

const dateText = (i) => {
  const d = new Date(Date.UTC(2026, 0, 1 + i))
  return d.getUTCMonth() + 1 + '月' + d.getUTCDate() + '日'
}
export async function initPollen(cities) {
  const root = el('pollen')
  root.innerHTML = `<h2>${cat()}花粉飛散情報</h2>
  <div id="wxGate" role="status">${lockedCat()}<strong id="gateLabel">配信を確認中…</strong><div id="unlockDate"></div></div>
  <div id="wxLive" hidden>
  <div id="wxPanel"></div>
  <details id="pollenArchive"><summary>過去の記録　2026年1〜5月</summary>
  <div id="pastPollen">過去の観測記録を読み込み中…</div></details>
  <details id="pollenCalc"><summary>別の観測値でランクを調べる</summary>
  <p>スギ・ヒノキの1日あたりの観測値（個/cm²）</p>
  <label>観測値 <input type="number" min="0" step="any" inputmode="decimal" id="pollenCount" placeholder="個/cm²"/></label>
  <output for="pollenCount" id="personalRank"></output></details>
  <div id="pollenGuide" hidden>
  <h3>飛散量の5段階 <small>1日あたりの個数 / cm²</small></h3>
  <div class="pollenRanks">${ranks.map(([, name, range, color], i) => `<div style="color:${color}">${kitten(i)}<b>${name}</b><small>${range}</small></div>`).join('')}</div>
</div></div>`
  const showHourly = hourlyPanel()
  el('pollenCount').oninput = (e) => {
    const level = pollenRank(e.target.valueAsNumber)
    el('personalRank').innerHTML =
      level === null
        ? e.target.validity.valid
          ? ''
          : '0以上の数値を入力してください'
        : kitten(level) + '<b style="color:' + ranks[level][3] + '">' + ranks[level][1] + '</b>'
  }
  // A slow or unavailable archive must not delay the current status.
  let selected, selectArchive
  initArchive(cities)
    .then((show) => {
      selectArchive = show
      if (selected) selectArchive?.(selected)
    })
    .catch((e) => {
      logFailure('花粉の日別記録', e.message)
      el('pastPollen').textContent = '花粉の日別記録を読み取れません'
    })
  return (city, force) => {
    selected = city
    showHourly(city, force)
    selectArchive?.(city)
  }
}

async function initArchive(cities) {
  const root = el('pollen')
  let reports
  try {
    reports = await request(new URL('./pollen-2026.json', location.href).href, (data) =>
      data.map((r) => ({ ...cities.find((c) => c.id === r.id), ...r })),
    )
  } catch (e) {
    logFailure('花粉の日別記録', e.message)
    el('pastPollen').textContent = '花粉の日別記録　' + failureReason(e.message)
    return
  }
  el('pastPollen').innerHTML =
    `<select aria-label="花粉の観測地点" id="pollenPlace">${reports.map((r, i) => `<option value="${i}">${r.pref}　${r.name}</option>`).join('')}</select>
  <div class="species"><button id="cedar">スギ</button><button id="cypress">ヒノキ</button></div>
  <div id="pollenValue" aria-live="polite"></div>
  <div id="pollenPlot"></div>
  <div class="pollenMonths">${[1, 2, 3, 4, 5].map((n) => '<span>' + n + '月</span>').join('')}</div>
  <div class="pollenStepper"><button aria-label="前の観測日" id="prevPollen">‹</button><input aria-label="過去の観測日" type="range" min="0" max="150" id="pollenDay"/><button aria-label="次の観測日" id="nextPollen">›</button><button id="peakPollen">最多日</button></div>
  <p>斜線は記録なし</p>`
  el('pollenValue').after(el('pollenGuide'))
  el('pollenGuide').hidden = false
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
      const date = '過去　2026年' + dateText(i) + (i === peak ? ' ・ 最多日' : '')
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
  return (city) => {
    if (city.id === cityId) return
    cityId = city.id
    const local = reports.filter((r) => r.pref === city.pref)
    place.value = reports.indexOf(nearest(city, local.length ? local : reports))
    draw()
  }
}
