import { describe, it } from 'node:test'
import assert from 'node:assert'
import { splitFrontmatterFields, readValueList } from '../../packages/editor/js/frontmatterFieldSplitter.js'
import { composeArticle } from '../../packages/editor/js/frontmatterFieldWriter.js'
import { parseFrontmatter } from '../../lib/pageData.js'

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

describe('項目書き戻し器は、書き換えた値の並びを、もとの書き方のまま書き戻すことができる', () => {
  const article = [
    '---',
    'title: 本',
    'images: ["/image/a.webp", "/image/b.webp"]',
    'photos:',
    '  - /image/a.webp',
    '',
    '  - "/image/b c.webp"',
    'tags:',
    'price: 0',
    '---',
    '本文',
  ].join('\n')
  /** 名前で指した項目の値の並びを書き換えた全文 */
  const rewrite = (source, name, values) => {
    const split = splitFrontmatterFields(source)
    return composeArticle(split, { [indexOf(split, name)]: values }, split.body)
  }

  it('1行の配列で書かれた項目は、1行の配列のまま書き戻す', () => {
    assert.strictEqual(
      rewrite(article, 'images', ['/image/b.webp', '/image/c "d".webp']),
      article.replace('images: ["/image/a.webp", "/image/b.webp"]', 'images: ["/image/b.webp", "/image/c \\"d\\".webp"]'),
    )
  })
  it('リストで書かれた項目は、字下げをそろえたリストのまま書き戻す', () => {
    assert.strictEqual(
      rewrite(article, 'photos', ['/image/b c.webp', '/image/a.webp', '/image/c.webp']),
      article.replace('  - /image/a.webp\n\n  - "/image/b c.webp"', '  - /image/b c.webp\n  - /image/a.webp\n  - /image/c.webp'),
    )
  })
  it('リストの値のうち、そのまま書くと違う値に読まれるものは、引用符でくるんで書く', () => {
    const composed = rewrite(article, 'photos', ['123', ' 前後に空白 ', '"引用符"'])
    const split = splitFrontmatterFields(composed)
    assert.deepStrictEqual(readValueList(split.segments[indexOf(split, 'photos')]).values, ['123', ' 前後に空白 ', '"引用符"'])
  })
  it('リストに書き戻したどんな値も、サイトを作る側が同じ値として読む', () => {
    const values = [
      '/image/a.webp', '123', 'true', 'null', ' 前後に空白 ', '"引用符"', "'片方の引用符'", "it's", 'a: b', '- x',
      '[かっこ', '{"a": 1}', '日本語 の 値', '#コメントに見える値', 'バックスラッシュ\\つき',
    ]
    const composed = rewrite(article, 'photos', values)
    assert.deepStrictEqual(parseFrontmatter(composed).photos, values)
  })
  it('そのまま書いても同じ値に読まれる値は、引用符でくるまない', () => {
    const composed = rewrite(article, 'photos', ['/image/b c.webp', '日本語 の 値', "it's"])
    assert.ok(composed.includes("photos:\n  - /image/b c.webp\n  - 日本語 の 値\n  - it's\n"))
  })
  it('値の無い項目に値を足すと、リストで書き戻す', () => {
    assert.strictEqual(rewrite(article, 'tags', ['絵画']), article.replace('tags:', 'tags:\n  - 絵画'))
  })
  it('値をすべて外すと、配列は空の配列に、リストは名前だけの行になる', () => {
    assert.strictEqual(rewrite(article, 'images', []), article.replace('images: ["/image/a.webp", "/image/b.webp"]', 'images: []'))
    assert.strictEqual(rewrite(article, 'photos', []), article.replace('photos:\n  - /image/a.webp\n\n  - "/image/b c.webp"', 'photos:'))
  })
  it('もとと同じ並びを渡された項目は、触っていないものとして書き方を変えない', () => {
    const split = splitFrontmatterFields(article)
    const edits = { [indexOf(split, 'images')]: ['/image/a.webp', '/image/b.webp'], [indexOf(split, 'photos')]: ['/image/a.webp', '/image/b c.webp'] }
    assert.strictEqual(composeArticle(split, edits, split.body), article)
  })
  it('複数行にわたる配列は、書き換えたら1行の配列になる', () => {
    const source = '---\nimages: [\n  "/image/a.webp"\n]\n---\n'
    assert.strictEqual(rewrite(source, 'images', ['/image/a.webp', '/image/b.webp']), '---\nimages: ["/image/a.webp", "/image/b.webp"]\n---\n')
  })
  it('CRLF で書かれた記事では、書き戻したリストの改行も CRLF のままになる', () => {
    const source = '---\r\nimages:\r\n  - a\r\n---\r\n本文'
    assert.strictEqual(rewrite(source, 'images', ['a', 'b']), '---\r\nimages:\r\n  - a\r\n  - b\r\n---\r\n本文')
  })
  it('並びとして読めない項目に並びを渡されても、書いてあったとおりに残す', () => {
    const source = '---\nimages: /image/a.webp\n---\n'
    assert.strictEqual(rewrite(source, 'images', ['x']), source)
  })
})

describe('項目書き戻し器は、数字の値を、数字のまま書き戻すことができる', () => {
  /** 最初の項目の値の並びを書き換えた全文 */
  const rewrite = (source, values) => {
    const split = splitFrontmatterFields(source)
    const field = split.segments.find(segment => segment.kind === 'field')
    return composeArticle(split, { [field.index]: values }, split.body)
  }
  it('1行の配列に足した数字は、引用符なしで書く', () => {
    assert.strictEqual(rewrite('---\nyears: [2020]\n---\n本文', [2020, 2021]), '---\nyears: [2020, 2021]\n---\n本文')
  })
  it('リストに足した数字は、引用符なしで書く', () => {
    assert.strictEqual(rewrite('---\nyears:\n  - 2020\n---\n本文', [2020, 1.5]), '---\nyears:\n  - 2020\n  - 1.5\n---\n本文')
  })
  it('数字だけの文字は、数字に化けないよう、今までどおり引用符でくるむ', () => {
    assert.strictEqual(rewrite('---\ntags:\n  - a\n---\n本文', ['a', '2020']), '---\ntags:\n  - a\n  - "2020"\n---\n本文')
  })
  it('並びが変わっていなければ、書いてあったとおりに残す', () => {
    const source = '---\nyears: [ 2020,2021 ]\n---\n本文'
    assert.strictEqual(rewrite(source, [2020, 2021]), source)
  })
})
