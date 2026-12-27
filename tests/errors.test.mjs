import { test } from 'node:test'
import assert from 'node:assert/strict'
import { failureReason } from '../shared.js'

test('画面には失敗理由のみを表示し、URL、HTTP番号、APIの原文を出さない', () => {
  for (const [status, raw, expected] of [
    [429, 'Too many concurrent requests', '同時アクセスが集中しています'],
    [429, 'Daily limit reached', 'アクセス上限に達しました'],
    [403, 'Forbidden', 'アクセスが拒否されました'],
    [404, 'Not Found', '配信データがありません'],
    [503, 'Service Unavailable', '配信元でエラーが発生しました'],
    [504, 'Gateway Timeout', '通信タイムアウト'],
    [200, '<html>invalid data', 'データを読み取れませんでした'],
  ]) {
    assert.equal(failureReason(`https://example.org/weather ｜ HTTP ${status} ｜ ${raw}`), expected)
  }
  assert.equal(failureReason('https://example.org ｜ signal timed out'), '通信タイムアウト')
})
