import { describe, it } from 'node:test'
import assert from 'node:assert'
import { readFieldDefinition, toFieldDefinition } from '../../packages/editor/js/fieldDefinitionReader.js'

const templates = [
  {
    path_prefix: 'book/',
    fields: {
      title: '',
      price: '0',
      cover: { type: 'image' },
      images: { type: 'image', multiple: true, default: '' },
      tags: { multiple: true },
      language: { default: 'ja' },
    },
  },
  { path_prefix: 'book/art/', fields: { thumbnail: { type: 'image' } } },
  { path_prefix: 'post/', fields: { title: '' } },
]

describe('項目定義読み取り器は、記事のパスと項目名から、その項目の定義を答えることができる', () => {
  it('記事のパスに合う設定に書かれた、型・値が複数あるか・既定値を答える', () => {
    assert.deepStrictEqual(readFieldDefinition('book/monet.md', 'images', templates), { type: 'image', multiple: true, default: '' })
    assert.deepStrictEqual(readFieldDefinition('book/monet.md', 'cover', templates), { type: 'image', multiple: false, default: '' })
  })
  it('型を書かなければ文字列、multiple を書かなければ値は1つ、既定値を書かなければ空になる', () => {
    assert.deepStrictEqual(readFieldDefinition('book/monet.md', 'tags', templates), { type: 'string', multiple: true, default: '' })
    assert.deepStrictEqual(readFieldDefinition('book/monet.md', 'language', templates), { type: 'string', multiple: false, default: 'ja' })
  })
  it('合う設定が複数あれば、新規作成と同じく、いちばん深いディレクトリの設定を当てる', () => {
    assert.strictEqual(readFieldDefinition('book/art/monet.md', 'thumbnail', templates).type, 'image')
    assert.strictEqual(readFieldDefinition('book/art/monet.md', 'cover', templates).type, 'string')
  })
  it('設定に無い項目、合う設定の無い記事には「型の指定なし・値は1つ」と答える', () => {
    const plain = { type: 'string', multiple: false, default: '' }
    assert.deepStrictEqual(readFieldDefinition('book/monet.md', 'book_cover', templates), plain)
    assert.deepStrictEqual(readFieldDefinition('other/1.md', 'cover', templates), plain)
    assert.deepStrictEqual(readFieldDefinition('book/monet.md', 'cover', []), plain)
  })
  it('知らない型が書かれていたら、型の指定なしとして答える', () => {
    assert.strictEqual(toFieldDefinition({ type: 'date', default: '2027-01-01' }).type, 'string')
    assert.strictEqual(toFieldDefinition({ type: 'date', default: '2027-01-01' }).default, '2027-01-01')
  })
})

describe('項目定義読み取り器は、設定の読めない書き方を、書いた人に知らせることができる', () => {
  const warningsOf = (fields, name) => {
    const warnings = []
    const definition = readFieldDefinition('book/a.md', name, [{ path_prefix: 'book/', fields }], (message) => warnings.push(message))
    return { warnings, definition }
  }
  it('知らない型（大文字小文字の違いを含む）は、どの設定のどの項目かを添えて知らせ、文字列として扱う', () => {
    const { warnings, definition } = warningsOf({ cover: { type: 'Image' } }, 'cover')
    assert.strictEqual(warnings.length, 1)
    assert.match(warnings[0], /book\/ の cover/)
    assert.match(warnings[0], /"Image"/)
    assert.strictEqual(definition.type, 'string')
  })
  it('true / false でない multiple は知らせ、値は1つとして扱う', () => {
    const { warnings, definition } = warningsOf({ images: { type: 'image', multiple: 'true' } }, 'images')
    assert.strictEqual(warnings.length, 1)
    assert.match(warnings[0], /multiple/)
    assert.strictEqual(definition.multiple, false)
  })
  it('読める書き方、今までの書き方、設定に無い項目では、何も知らせない', () => {
    const fields = { title: '', cover: { type: 'image' }, images: { type: 'image', multiple: true }, tags: { multiple: false } }
    for (const name of ['title', 'cover', 'images', 'tags', 'book_cover']) {
      assert.deepStrictEqual(warningsOf(fields, name).warnings, [], name)
    }
  })
})

describe('項目定義読み取り器は、既定値だけを書いた今までの設定を、型の指定が無い定義として読むことができる', () => {
  it('「項目名: 既定値」の書き方は、その既定値をもつ、型の指定が無い定義になる', () => {
    assert.deepStrictEqual(readFieldDefinition('book/monet.md', 'price', templates), { type: 'string', multiple: false, default: '0' })
    assert.deepStrictEqual(readFieldDefinition('post/1.md', 'title', templates), { type: 'string', multiple: false, default: '' })
  })
  it('既定値に配列やリストの書式が文字のまま入っていても、そのままの文字を既定値とする', () => {
    assert.strictEqual(toFieldDefinition('[""]').default, '[""]')
    assert.strictEqual(toFieldDefinition('\n  - ').default, '\n  - ')
    assert.strictEqual(toFieldDefinition('[""]').multiple, false)
  })
})
