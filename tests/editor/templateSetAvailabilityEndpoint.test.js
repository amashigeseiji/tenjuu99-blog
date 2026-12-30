import { describe, it } from 'node:test'
import assert from 'node:assert'
import { answer, path } from '../../packages/editor/server/get_template_set_availability.js'

describe('テンプレート状態取得口は、いまの取り寄せ状態と届かない理由を答えられる', () => {
  it('取り寄せ状態と届かない理由を、そのまま答える', () => {
    assert.strictEqual(path, '/template-set-availability')
    assert.deepStrictEqual(
      answer({ state: 'previous', reason: 'offline', detail: 'GitHub に届きません: ENOTFOUND' }),
      { state: 'previous', reason: 'offline' },
    )
  })

  it('プログラムの誤りの文は答えに含めない', () => {
    assert.ok(!('detail' in answer({ state: 'none', reason: 'unauthorized', detail: 'Bad credentials' })))
  })

  it('テンプレートの指定が無いコンテンツルートでは、状態が無いと答える', () => {
    assert.deepStrictEqual(answer(null), { state: null, reason: null })
  })
})
