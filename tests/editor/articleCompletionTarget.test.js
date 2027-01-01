import { describe, it } from 'node:test'
import assert from 'node:assert'
import { createArticleCompletionTarget } from '../../packages/editor/js/articleCompletionTarget.js'

const articles = [
  { title: 'クロード・モネ', path: 'book/painting/claude-monet', url: '/book/painting/claude-monet' },
  { title: 'はじめに', path: 'post/1', url: '/post/1' },
  { title: 'はじめに', path: 'book/intro', url: '/book/intro' },
]

describe('記事補完対象 は サイトにある記事を補完候補として挙げ、打った文字で絞り込むことができる', () => {
  it('記事を題名で挙げ、パスを添える', async () => {
    const target = createArticleCompletionTarget({ load: async () => articles })
    assert.deepStrictEqual((await target.candidates(''))[0], {
      label: 'クロード・モネ', detail: 'book/painting/claude-monet', value: '/book/painting/claude-monet',
    })
  })
  it('題名でもパスでも絞り込める', async () => {
    const target = createArticleCompletionTarget({ load: async () => articles })
    assert.deepStrictEqual((await target.candidates('モネ')).map(c => c.detail), ['book/painting/claude-monet'])
    assert.deepStrictEqual((await target.candidates('post')).map(c => c.detail), ['post/1'])
  })
  it('同じ題名の記事は、パスの文字を足して見分けられる', async () => {
    const target = createArticleCompletionTarget({ load: async () => articles })
    assert.strictEqual((await target.candidates('はじめに')).length, 2)
    assert.deepStrictEqual((await target.candidates('はじめに book')).map(c => c.detail), ['book/intro'])
  })
})

describe('記事補完対象 は 選ばれた補完候補から、本文に入れるリンクの記法を組み立てることができる', () => {
  it('題名を表示の文字に、記事を宛先にしたリンクの記法になる', async () => {
    const target = createArticleCompletionTarget({ load: async () => articles })
    const [candidate] = await target.candidates('モネ')
    assert.strictEqual(target.notation(candidate), '[クロード・モネ](/book/painting/claude-monet)')
  })
  it('題名に角括弧があっても、リンクの記法が壊れない', () => {
    const target = createArticleCompletionTarget({ load: async () => [] })
    assert.strictEqual(target.notation({ label: '[速報] お知らせ', value: '/news' }), '[\\[速報\\] お知らせ](/news)')
  })
  it('題名にバックスラッシュがあっても、リンクの記法が壊れない', () => {
    const target = createArticleCompletionTarget({ load: async () => [] })
    assert.strictEqual(target.notation({ label: '手順\\', value: '/howto' }), '[手順\\\\](/howto)')
  })
  it('空白や括弧を含むパスの記事でも、リンクの記法が壊れない', () => {
    const target = createArticleCompletionTarget({ load: async () => [] })
    assert.strictEqual(
      target.notation({ label: '旅の記録', value: '/travel/day 1 (kyoto)' }),
      '[旅の記録](/travel/day%201%20%28kyoto%29)'
    )
  })
})
