import { describe, it } from 'node:test'
import assert from 'node:assert'
import { splitFrontmatterFields } from '../../packages/editor/js/frontmatterFieldSplitter.js'
import { parseFrontmatter } from '../../lib/pageData.js'

/** 分けた結果から、項目だけを「名前・値・複数行か」で取り出す */
const fieldsOf = (split) => split.segments
  .filter(segment => segment.kind === 'field')
  .map(({ name, value, multiline }) => ({ name, value, multiline }))

describe('項目分解器は、記事の全文をフロントマターの項目の並びと本文に分けることができる', () => {
  it('項目ごとに、名前と、書いてあるとおりの値を取り出す', () => {
    const split = splitFrontmatterFields('---\ntitle: 旅の記録\ncover: "/image/a.png"\nprice:  0\n---\n本文の1行目\n2行目')
    assert.strictEqual(split.splittable, true)
    assert.deepStrictEqual(fieldsOf(split), [
      { name: 'title', value: '旅の記録', multiline: false },
      { name: 'cover', value: '"/image/a.png"', multiline: false },
      { name: 'price', value: '0', multiline: false },
    ])
    assert.strictEqual(split.body, '本文の1行目\n2行目')
  })
  it('1行に書かれた配列やオブジェクトは、書いてあるとおりの1行の値になる', () => {
    const split = splitFrontmatterFields('---\ncategory: ["Book", "Art"]\nmeta: {"a": 1}\n---\n')
    assert.deepStrictEqual(fieldsOf(split), [
      { name: 'category', value: '["Book", "Art"]', multiline: false },
      { name: 'meta', value: '{"a": 1}', multiline: false },
    ])
  })
  it('行頭記号で並べたリストは、ひとまとまりの複数行の項目になる', () => {
    const split = splitFrontmatterFields('---\ntags:\n  - a\n\n  - b\ntitle: x\n---\n')
    assert.deepStrictEqual(fieldsOf(split), [
      { name: 'tags', value: '\n  - a\n\n  - b', multiline: true },
      { name: 'title', value: 'x', multiline: false },
    ])
  })
  it('複数行にわたる文字列と、複数行にわたる配列・オブジェクトも、ひとまとまりの項目になる', () => {
    const split = splitFrontmatterFields('---\ndescription: "1行目\n2行目"\nlist: [\n  "a",\n  "b"\n]\ntitle: x\n---\n')
    assert.deepStrictEqual(fieldsOf(split), [
      { name: 'description', value: '"1行目\n2行目"', multiline: true },
      { name: 'list', value: '[\n  "a",\n  "b"\n]', multiline: true },
      { name: 'title', value: 'x', multiline: false },
    ])
  })
  it('`<!--` で囲んだフロントマターも項目に分ける', () => {
    const split = splitFrontmatterFields('<!--\ntitle: x\n-->\n本文')
    assert.deepStrictEqual(fieldsOf(split), [{ name: 'title', value: 'x', multiline: false }])
    assert.strictEqual(split.body, '本文')
  })
  it('フロントマターの無い記事は、項目が無く、全文が本文になる', () => {
    const split = splitFrontmatterFields('# 見出し\n本文')
    assert.strictEqual(split.splittable, true)
    assert.deepStrictEqual(fieldsOf(split), [])
    assert.strictEqual(split.body, '# 見出し\n本文')
  })
})

describe('項目分解器は、項目に分けられないフロントマターを見分けることができる', () => {
  it('`---` を閉じ忘れた記事は「分けられない」と答える', () => {
    assert.deepStrictEqual(splitFrontmatterFields('---\ntitle: x\n本文'), { splittable: false })
  })
  it('`<!--` を閉じ忘れた記事も「分けられない」と答える', () => {
    assert.deepStrictEqual(splitFrontmatterFields('<!--\ntitle: x\n本文'), { splittable: false })
  })
  it('1行で閉じているコメントは、フロントマターの始まりとみなさない', () => {
    const split = splitFrontmatterFields('<!-- メモ -->\n本文')
    assert.strictEqual(split.splittable, true)
    assert.strictEqual(split.body, '<!-- メモ -->\n本文')
  })
})

describe('項目分解器は、サイトを作る側と同じ読み方で項目を分けることができる', () => {
  // 項目分解器は lib/pageData.js と同じ規則をもう一度書いている。食い違いをここで見張る
  const samples = [
    '---\ntitle: 旅の記録\ncover: "/image/a.png"\nprice: 0\n---\n本文',
    '---\ntags:\n  - a\n\n  - b\ntitle: x\n---\n',
    '---\ntags:\n- a\n- "b"\n\nnote: メモ\n---\n',
    '---\ndescription: "1行目\n2行目"\ntitle: x\n---\n',
    '---\nlist: [\n  "a",\n  "b"\n]\nmeta: {\n  "k": 1\n}\ntitle: x\n---\n',
    '---\nbroken: [\ntitle: x\n---\n',
    '---\nopen: "閉じない\ntitle: x\n---\n',
    '---\nemoji: "🎉🎉🎉"x\ntitle: x\nlast: y\n---\n',
    '---\nescaped: "a\\"b\ntitle: x"\nlast: y\n---\n',
    '---\nempty:\ntitle: x\n# コメントの行\n  indented: no\nlast: y\n---\n',
    '<!--\ntitle: x\nurl: /a\n-->\n本文',
    '\uFEFF\n---\ntitle: x\n---\n',
  ]
  it('取り出した項目の名前が、サイトを作る側が読み取る項目の名前と一致する', () => {
    for (const sample of samples) {
      const names = splitFrontmatterFields(sample).segments.filter(s => s.kind === 'field').map(s => s.name)
      // 同じ名前が2度書かれていれば、サイトを作る側では後のものが残る
      assert.deepStrictEqual([...new Set(names)], Object.keys(parseFrontmatter(sample)), sample)
    }
  })
  it('引用符のあとに文字が続く値を、絵文字を含んでいても、1行の値として読む', () => {
    assert.deepStrictEqual(fieldsOf(splitFrontmatterFields('---\nemoji: "🎉🎉🎉"x\ntitle: x\n---\n')), [
      { name: 'emoji', value: '"🎉🎉🎉"x', multiline: false },
      { name: 'title', value: 'x', multiline: false },
    ])
  })
})
