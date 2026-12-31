import { describe, it } from 'node:test'
import assert from 'node:assert'
import { createCachedLoader, fetchCandidateList, matchesAllTerms } from '../../packages/editor/js/completionCandidateSource.js'

// 画像補完対象・記事補完対象が共通に使う部品。ツリーのノードではなく、2つの補完対象の内側の共有。

describe('補完候補の一覧の取り寄せ', () => {
  const respond = (ok, body, status = ok ? 200 : 500) => async () => ({ ok, status, json: async () => body })

  it('応答のうち、指定のキーの一覧を返す', async () => {
    const list = await fetchCandidateList('/get_image_candidates', 'images', respond(true, { images: [{ path: 'a.png' }] }))
    assert.deepStrictEqual(list, [{ path: 'a.png' }])
  })
  it('応答が失敗のとき・一覧が入っていないときは、例外にする', async () => {
    await assert.rejects(fetchCandidateList('/x', 'images', respond(false, { success: false, error: '壊れた' })), /取り寄せられませんでした/)
    await assert.rejects(fetchCandidateList('/x', 'images', respond(true, { articles: [] })), /images がありません/)
  })
})

describe('補完候補の一覧を短いあいだ手元に置くこと', () => {
  it('期限のあいだは取り寄せなおさず、期限を過ぎたら取り寄せなおす', async () => {
    let loads = 0
    let time = 0
    const load = createCachedLoader(async () => ++loads, { ttl: 1000, now: () => time })
    assert.strictEqual(await load(), 1)
    time = 1000
    assert.strictEqual(await load(), 1)
    time = 1001
    assert.strictEqual(await load(), 2)
  })
  it('取り寄せに失敗したものは手元に置かず、次の機会に取り寄せなおす', async () => {
    let loads = 0
    const load = createCachedLoader(async () => {
      if (++loads === 1) throw new Error('届かない')
      return ['a.png']
    }, { ttl: 1000, now: () => 0 })
    await assert.rejects(load(), /届かない/)
    assert.deepStrictEqual(await load(), ['a.png'])
  })
})

describe('語による絞り込み', () => {
  it('空白で区切った語のすべてが、どれかの相手に含まれていれば合う（大文字小文字は区別しない）', () => {
    assert.strictEqual(matchesAllTerms('monet book', ['クロード・モネ', 'Book/painting/claude-MONET']), true)
    assert.strictEqual(matchesAllTerms('モネ book', ['クロード・モネ', 'book/painting/claude-monet']), true)
    assert.strictEqual(matchesAllTerms('monet 写真', ['クロード・モネ', 'book/painting/claude-monet']), false)
  })
  it('語が無ければ、すべてに合う', () => {
    assert.strictEqual(matchesAllTerms('', ['何でも']), true)
    assert.strictEqual(matchesAllTerms('   ', ['何でも']), true)
  })
})
