import { describe, it } from 'node:test'
import assert from 'node:assert'
import { resolveFieldKind } from '../../packages/editor/js/fieldKindResolver.js'

const templates = [
  { path_prefix: 'book/', fields: { title: '' }, kinds: { cover: 'image', category: 'category' } },
  { path_prefix: 'book/art/', fields: { title: '' }, kinds: { thumbnail: 'image' } },
  { path_prefix: 'post/', fields: { title: '' } },
]

describe('項目の種類判定器は、記事のパスと項目名から、項目の種類を答えることができる', () => {
  it('記事のパスに合う設定に書かれた種類を答える', () => {
    assert.strictEqual(resolveFieldKind('book/monet.md', 'cover', templates), 'image')
    assert.strictEqual(resolveFieldKind('book/monet.md', 'category', templates), 'category')
  })
  it('合う設定が複数あれば、いちばん深いディレクトリの設定を当てる', () => {
    assert.strictEqual(resolveFieldKind('book/art/monet.md', 'thumbnail', templates), 'image')
    assert.strictEqual(resolveFieldKind('book/art/monet.md', 'cover', templates), null)
  })
  it('種類が決められていない項目には「無し」と答える', () => {
    assert.strictEqual(resolveFieldKind('book/monet.md', 'title', templates), null)
    assert.strictEqual(resolveFieldKind('post/1.md', 'cover', templates), null)
    assert.strictEqual(resolveFieldKind('other/1.md', 'cover', templates), null)
    assert.strictEqual(resolveFieldKind('book/monet.md', 'cover', []), null)
  })
  it('知らない種類が書かれていたら「無し」と答える', () => {
    assert.strictEqual(resolveFieldKind('a.md', 'x', [{ path_prefix: '', fields: {}, kinds: { x: 'date' } }]), null)
  })
})
