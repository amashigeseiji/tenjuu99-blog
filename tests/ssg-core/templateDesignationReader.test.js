import { describe, it } from 'node:test'
import assert from 'node:assert'
import { read } from '../../lib/templateDesignationReader.js'

describe('テンプレート指定読み取り器は、サイト固有の設定からテンプレートの指定を読み取れる', () => {
  it('指定が無い設定では、指定なしを返す', () => {
    assert.strictEqual(read({ site_name: 'x' }), null)
    assert.strictEqual(read({ template: 'article.html' }), null, 'ページの既定のテンプレート名は指定ではない')
    assert.strictEqual(read({}), null)
  })

  it('GitHub の置き場の指定を読み取る', () => {
    const designation = read({ template_source: { github: { owner: 'maker', repo: 'look', branch: 'release' } } })
    assert.deepStrictEqual(designation, { means: 'github', github: { owner: 'maker', repo: 'look', branch: 'release' } })
  })

  it('手元のファイルシステム上の置き場の指定を読み取る', () => {
    assert.deepStrictEqual(read({ template_source: { path: '../look' } }), { means: 'local', path: '../look' })
  })

  it('指定はあるが置き場を特定できないときは、指定なしにせず誤りにする', () => {
    assert.throws(() => read({ template_source: {} }), /置き場を特定できません/)
    assert.throws(() => read({ template_source: { github: { owner: 'maker' } } }), /owner と repo/)
    assert.throws(() => read({ template_source: { github: { owner: 'a', repo: 'b' }, path: '/x' } }), /二つ/)
  })
})
