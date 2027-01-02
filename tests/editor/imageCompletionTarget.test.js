import { describe, it } from 'node:test'
import assert from 'node:assert'
import { createImageCompletionTarget } from '../../packages/editor/js/imageCompletionTarget.js'

const images = [
  { path: 'shiba-inu.jpeg', url: '/image/shiba-inu.jpeg' },
  { path: 'book/painting/Monet-01.webp', url: '/image/book/painting/Monet-01.webp' },
  { path: 'book/cover.png', url: '/image/book/cover.png' },
]

describe('画像補完対象 は サイトにある画像を補完候補として挙げ、打った文字で絞り込むことができる', () => {
  it('何も打っていなければ、サイトにある画像をすべて挙げる', async () => {
    const target = createImageCompletionTarget({ load: async () => images })
    assert.deepStrictEqual((await target.candidates('')).map(c => c.label), images.map(i => i.path))
  })
  it('打った文字をパスに含む画像だけに絞り込む（大文字小文字は区別しない）', async () => {
    const target = createImageCompletionTarget({ load: async () => images })
    assert.deepStrictEqual((await target.candidates('monet')).map(c => c.label), ['book/painting/Monet-01.webp'])
    assert.deepStrictEqual((await target.candidates('book png')).map(c => c.label), ['book/cover.png'])
    assert.deepStrictEqual(await target.candidates('無い名前'), [])
  })
  it('打鍵のたびに一覧を取り寄せなおさず、時間が経てば取り寄せなおす', async () => {
    let loads = 0
    let time = 0
    const target = createImageCompletionTarget({ load: async () => { loads++; return images }, ttl: 1000, now: () => time })
    await target.candidates('s')
    await target.candidates('sh')
    assert.strictEqual(loads, 1)
    time = 2000
    await target.candidates('shi')
    assert.strictEqual(loads, 2)
  })
})

describe('画像補完対象 は 選ばれた補完候補から、本文に入れる画像の記法を組み立てることができる', () => {
  it('選ばれた画像を指す画像の記法になる', async () => {
    const target = createImageCompletionTarget({ load: async () => images })
    const [candidate] = await target.candidates('shiba')
    assert.strictEqual(target.notation(candidate), '![](/image/shiba-inu.jpeg)')
  })
  it('空白や括弧を含む名前の画像でも、画像の記法が壊れない', () => {
    const target = createImageCompletionTarget({ load: async () => [] })
    assert.strictEqual(
      target.notation({ label: 'post/my photo (1).png', value: '/image/post/my photo (1).png' }),
      '![](/image/post/my%20photo%20%281%29.png)'
    )
  })
})

describe('画像補完対象は、選ばれた補完候補から、欄に入れる画像のパスを答えることができる', () => {
  it('選ばれた画像のパスを、記法にせずそのまま答える', async () => {
    const target = createImageCompletionTarget({ load: async () => images })
    const [candidate] = await target.candidates('shiba')
    assert.strictEqual(target.fieldValue(candidate), '/image/shiba-inu.jpeg')
  })
  it('空白や括弧を含む名前の画像でも、パスを直さずに答える', () => {
    const target = createImageCompletionTarget({ load: async () => [] })
    assert.strictEqual(
      target.fieldValue({ label: 'post/my photo (1).png', value: '/image/post/my photo (1).png' }),
      '/image/post/my photo (1).png'
    )
  })
})
