import { describe, it } from 'node:test'
import assert from 'node:assert'
import { resolveStartupMode } from '../../lib/github-link/startupModeResolver.js'

describe('起動モード判定器は、認証情報が理由で開けないとき、つなぐ画面だけを出すと決められる', () => {
  it('一式が無く、理由が「認証情報が無い」「認証情報が通らない」のときは、つなぐ画面だけを出す', () => {
    assert.strictEqual(resolveStartupMode({ state: 'none', reason: 'noCredential' }), 'linkOnly')
    assert.strictEqual(resolveStartupMode({ state: 'none', reason: 'unauthorized' }), 'linkOnly')
  })

  it('一式が無く、理由がそれ以外のときは、今までどおり止まる', () => {
    for (const reason of ['offline', 'notFound', 'other']) {
      assert.strictEqual(resolveStartupMode({ state: 'none', reason }), 'stop')
    }
  })

  it('前に取り寄せた一式があるときは、認証情報が理由でも編集画面を開く（知らせは編集画面に出る）', () => {
    assert.strictEqual(resolveStartupMode({ state: 'previous', reason: 'noCredential' }), 'editor')
    assert.strictEqual(resolveStartupMode({ state: 'previous', reason: 'unauthorized' }), 'editor')
    assert.strictEqual(resolveStartupMode({ state: 'previous', reason: 'offline' }), 'editor')
  })

  it('最新のとき・テンプレートの指定が無いコンテンツルートでは、編集画面を開く', () => {
    assert.strictEqual(resolveStartupMode({ state: 'latest', reason: null }), 'editor')
    assert.strictEqual(resolveStartupMode(null), 'editor')
  })
})
