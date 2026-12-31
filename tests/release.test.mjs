import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'

const root = new URL('../', import.meta.url)
test('配布版とHTML・ESモジュール・サービスワーカーの静的アセット版が一致する', () => {
  const sw = readFileSync(new URL('sw.js', root), 'utf8')
  const release = sw.match(/const release = '([^']+)'/)[1]
  const html = readFileSync(new URL('index.html', root), 'utf8')
  assert.ok(html.includes(`>v${release}</button>`))
  for (const name of ['index.html', ...readdirSync(root).filter((name) => name.endsWith('.js'))]) {
    const source = readFileSync(new URL(name, root), 'utf8')
    for (const [, version] of source.matchAll(/\?v=([^'"\s]+)/g)) {
      assert.equal(version, release, name)
    }
  }
  const assets = []
  for (const list of ['staticFiles', 'code']) {
    const block = sw.match(new RegExp(`const ${list} = \\[([\\s\\S]*?)\\]`))[1]
    assets.push(...[...block.matchAll(/'([^']+)'/g)].map((m) => m[1]))
  }
  for (const name of assets) assert.ok(existsSync(new URL(name, root)), name)
  for (const [, name] of html.matchAll(/(?:src|href)="\.\/([^"?]+)\?v=/g)) {
    assert.ok(assets.includes(name), `HTML asset absent from service worker: ${name}`)
  }
})
