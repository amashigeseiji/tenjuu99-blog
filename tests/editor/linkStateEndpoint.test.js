import { describe, it } from 'node:test'
import assert from 'node:assert'
import { answer, path } from '../../packages/editor/server/get_github_link_state.js'

describe('つながり状態エンドポイントは、GitHub とのつながりの状態を編集画面に答えられる', () => {
  it('つながりの状態を、そのまま答える', () => {
    assert.strictEqual(path, '/github-link-state')
    for (const state of ['notLinked', 'linked', 'broken']) {
      assert.deepStrictEqual(answer(state), { state })
    }
  })

  it('GitHub を使わないコンテンツルート・確かめられなかったときは、状態が無いと答える', () => {
    assert.deepStrictEqual(answer(null), { state: null })
    assert.deepStrictEqual(answer(undefined), { state: null })
  })
})
