import { describe, it } from 'node:test'
import assert from 'node:assert'
import { createFullTextSynchronizer } from '../../packages/editor/js/fullTextSynchronizer.js'
import { splitFrontmatterFields } from '../../packages/editor/js/frontmatterFieldSplitter.js'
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
    .map(field => ({ index: field.index, name: field.name, kind: null, input: createFakeTextarea(field.value) }))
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
