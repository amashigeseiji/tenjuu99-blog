import { describe, it } from 'node:test'
import assert from 'node:assert'
import { createFullTextSynchronizer } from '../../packages/editor/js/fullTextSynchronizer.js'
import { splitFrontmatterFields, readValueList } from '../../packages/editor/js/frontmatterFieldSplitter.js'
import { createValueListEditor } from '../../packages/editor/js/valueListEditor.js'
import { createFakeTextarea } from './fixtures/fakeTextarea.js'

const article = '---\ntitle: 旅の記録\ncover: "/image/a.png"\n---\n本文'

const setup = () => {
  const fullTextarea = createFakeTextarea(article)
  const split = splitFrontmatterFields(article)
  const bodyTextarea = createFakeTextarea(split.body)
  let synced = 0
  const synchronizer = createFullTextSynchronizer({ fullTextarea, bodyTextarea, onSynced: () => synced++ })
  const inputs = split.segments
    .filter(segment => segment.kind === 'field')
    .map(field => {
      const input = createFakeTextarea(field.value)
      // 欄は、書き換わるたびに、ファイルに書く文字を知らせる
      return { index: field.index, name: field.name, input, onChange: (listener) => input.addEventListener('input', () => listener(input.value)) }
    })
  /** 欄（または本文）に打つ */
  const type = (el, value) => { el.value = value; el.dispatchEvent(new Event('input')) }
  return { fullTextarea, bodyTextarea, split, inputs, synchronizer, type, syncedCount: () => synced }
}

describe('全文同期器は、欄や本文への入力を記事の全文に反映し、保存とプレビュー更新の契機にすることができる', () => {
  it('欄に打つと、その項目の行だけが変わった全文になる', () => {
    const { fullTextarea, split, inputs, synchronizer, type } = setup()
    synchronizer.start(split, inputs)
    type(inputs[0].input, '旅の記録 2')
    assert.strictEqual(fullTextarea.value, '---\ntitle: 旅の記録 2\ncover: "/image/a.png"\n---\n本文')
  })
  it('本文に打つと、本文だけが変わった全文になる', () => {
    const { fullTextarea, bodyTextarea, split, inputs, synchronizer, type } = setup()
    synchronizer.start(split, inputs)
    type(inputs[0].input, 'x')
    type(bodyTextarea, '新しい本文')
    assert.strictEqual(fullTextarea.value, '---\ntitle: x\ncover: "/image/a.png"\n---\n新しい本文')
  })
  it('反映するたびに、保存とプレビュー更新の契機を知らせる', () => {
    const { bodyTextarea, split, inputs, synchronizer, type, syncedCount } = setup()
    synchronizer.start(split, inputs)
    type(inputs[1].input, '/image/b.png')
    type(bodyTextarea, '本文 2')
    assert.strictEqual(syncedCount(), 2)
  })
  it('打鍵を伴わない書き換え（画像のドロップなど）も、求められれば反映する', () => {
    const { fullTextarea, bodyTextarea, split, inputs, synchronizer, syncedCount } = setup()
    synchronizer.start(split, inputs)
    bodyTextarea.value = '本文 ![](/image/a.png)'
    synchronizer.sync()
    assert.strictEqual(fullTextarea.value, '---\ntitle: 旅の記録\ncover: "/image/a.png"\n---\n本文 ![](/image/a.png)')
    assert.strictEqual(syncedCount(), 1)
  })
  it('止めたあとは、本文への入力を全文に反映しない', () => {
    const { fullTextarea, bodyTextarea, split, inputs, synchronizer, type, syncedCount } = setup()
    synchronizer.start(split, inputs)
    synchronizer.stop()
    type(bodyTextarea, '反映されない')
    synchronizer.sync()
    assert.strictEqual(fullTextarea.value, article)
    assert.strictEqual(syncedCount(), 0)
  })
  it('始めなおすと、前の欄への入力は反映しない', () => {
    const { fullTextarea, split, inputs, synchronizer, type } = setup()
    synchronizer.start(split, inputs)
    synchronizer.start(split, [])
    type(inputs[0].input, '古い欄')
    assert.strictEqual(fullTextarea.value, article)
  })
})

describe('全文同期器は、欄の種別によらず、欄が知らせた文字を記事の全文に反映することができる', () => {
  it('チェックボックスなど、打鍵でない書き換えも、知らせた文字で項目の行を差し替える', () => {
    const text = '---\ntitle: 本\nstock: true\n---\n本文'
    const fullTextarea = createFakeTextarea(text)
    const split = splitFrontmatterFields(text)
    const synchronizer = createFullTextSynchronizer({ fullTextarea, bodyTextarea: createFakeTextarea(split.body) })
    const stock = split.segments.find(segment => segment.name === 'stock')
    let tell = () => {}
    synchronizer.start(split, [{ index: stock.index, name: 'stock', onChange: (listener) => { tell = listener } }])
    tell('false')
    assert.strictEqual(fullTextarea.value, '---\ntitle: 本\nstock: false\n---\n本文')
  })
})

describe('全文同期器は、値の並びの書き換えを記事の全文に反映することができる', () => {
  const listArticle = '---\ntitle: 本\nimages: ["/image/a.webp", "/image/b.webp"]\n---\n本文'
  const setupList = () => {
    const fullTextarea = createFakeTextarea(listArticle)
    const split = splitFrontmatterFields(listArticle)
    const bodyTextarea = createFakeTextarea(split.body)
    let synced = 0
    const synchronizer = createFullTextSynchronizer({ fullTextarea, bodyTextarea, onSynced: () => synced++ })
    const images = split.segments.find(segment => segment.name === 'images')
    const list = createValueListEditor({ values: readValueList(images).values, addInput: createFakeTextarea('') })
    const entries = [{ index: images.index, name: 'images', list, onChange: list.onChange }]
    return { fullTextarea, split, synchronizer, list, entries, syncedCount: () => synced }
  }

  it('値を足す・外す・入れ替えると、その項目だけが変わった全文になる', () => {
    const { fullTextarea, split, synchronizer, list, entries } = setupList()
    synchronizer.start(split, entries)
    list.add('/image/c.webp')
    assert.strictEqual(fullTextarea.value, listArticle.replace('"/image/b.webp"]', '"/image/b.webp", "/image/c.webp"]'))
    list.remove(0)
    list.move(1, -1)
    assert.strictEqual(fullTextarea.value, '---\ntitle: 本\nimages: ["/image/c.webp", "/image/b.webp"]\n---\n本文')
  })
  it('並びを書き換えるたびに、保存とプレビュー更新の契機を知らせる', () => {
    const { split, synchronizer, list, entries, syncedCount } = setupList()
    synchronizer.start(split, entries)
    list.add('/image/c.webp')
    list.remove(0)
    assert.strictEqual(syncedCount(), 2)
  })
  it('始めなおすと、前の並びの書き換えは反映しない', () => {
    const { fullTextarea, split, synchronizer, list, entries } = setupList()
    synchronizer.start(split, entries)
    synchronizer.start(split, [])
    list.add('/image/c.webp')
    assert.strictEqual(fullTextarea.value, listArticle)
  })
})
