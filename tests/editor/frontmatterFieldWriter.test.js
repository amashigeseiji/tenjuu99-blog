import { describe, it } from 'node:test'
import assert from 'node:assert'
import { splitFrontmatterFields } from '../../packages/editor/js/frontmatterFieldSplitter.js'
import { composeArticle } from '../../packages/editor/js/frontmatterFieldWriter.js'

/** 名前から、その項目の位置（書き換えの宛先）を引く */
const indexOf = (split, name) => split.segments.findIndex(segment => segment.kind === 'field' && segment.name === name)

describe('項目書き戻し器は、書き換えた項目の行だけを差し替えて、記事の全文を組み立てなおすことができる', () => {
  const article = [
    '---',
    'title:   旅の記録',
    '# メモの行',
    'cover: "/image/a.png"',
    'tags:',
    '  - a',
    '  - b',
    'list: [',
    '  "x"',
    ']',
    '',
    'price:0',
    '---',
    '本文',
    '',
  ].join('\n')

  it('何も書き換えなければ、もとの全文と1文字も変わらない', () => {
    const samples = [
      article,
      '# フロントマターなし\n本文',
      '\uFEFF\n---\ntitle: x\n---',
      '---\r\ntitle: x\r\ncover: y\r\n---\r\n本文\r\n',
      '<!--\ntitle: x\n-->\n本文',
      '---\n---\n',
      '',
    ]
    for (const sample of samples) {
      const split = splitFrontmatterFields(sample)
      assert.strictEqual(composeArticle(split, {}, split.body), sample)
    }
  })
  it('書き換えた項目の行だけが変わり、ほかの行は書いてあったとおりに残る', () => {
    const split = splitFrontmatterFields(article)
    const composed = composeArticle(split, { [indexOf(split, 'cover')]: '/image/b.png' }, split.body)
    assert.strictEqual(composed, article.replace('cover: "/image/a.png"', 'cover: /image/b.png'))
  })
  it('もとと同じ値を渡された項目は、触っていないものとして書き方を変えない', () => {
    const split = splitFrontmatterFields(article)
    const composed = composeArticle(split, { [indexOf(split, 'title')]: '旅の記録', [indexOf(split, 'price')]: '0' }, split.body)
    assert.strictEqual(composed, article)
  })
  it('本文の書き換えは本文だけに入る', () => {
    const split = splitFrontmatterFields(article)
    assert.strictEqual(composeArticle(split, {}, '新しい本文'), article.replace('本文\n', '新しい本文'))
  })
  it('フロントマターの閉じで終わっている記事に本文を書き足すと、改行をはさんで入る', () => {
    const split = splitFrontmatterFields('---\ntitle: x\n---')
    assert.strictEqual(composeArticle(split, {}, '本文'), '---\ntitle: x\n---\n本文')
  })
  it('CRLF で書かれた記事では、書き換えた行の改行も CRLF のままになる', () => {
    const split = splitFrontmatterFields('---\r\ntitle: x\r\n---\r\n本文')
    assert.strictEqual(composeArticle(split, { [indexOf(split, 'title')]: 'y' }, split.body), '---\r\ntitle: y\r\n---\r\n本文')
  })
  it('値を空にした項目は、名前だけの行になる', () => {
    const split = splitFrontmatterFields('---\ntitle: x\n---\n')
    assert.strictEqual(composeArticle(split, { [indexOf(split, 'title')]: '' }, split.body), '---\ntitle:\n---\n')
  })
})
