import { describe, it } from 'node:test'
import assert from 'node:assert'
import { clampPaneSize, createPaneSizeMemory, initPaneResizers } from '../../packages/editor/js/paneResizer.js'

/** 覚えたものを手元に持つだけの、保存先の代わり */
const createFakeStorage = () => {
  const items = new Map()
  return { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, String(value)) }
}

describe('領域の大きさは、決まった範囲に収められる', () => {
  it('サイドバーの幅は、下限と上限のあいだに収まる', () => {
    assert.strictEqual(clampPaneSize('sidebar', 10), 160)
    assert.strictEqual(clampPaneSize('sidebar', 320), 320)
    assert.strictEqual(clampPaneSize('sidebar', 5000), 800)
  })
  it('サイドバーの幅は、画面の幅の7割を超えない', () => {
    assert.strictEqual(clampPaneSize('sidebar', 700, { viewportWidth: 500 }), 350)
  })
  it('画面がごく狭くても、サイドバーの幅は下限を下回らない', () => {
    assert.strictEqual(clampPaneSize('sidebar', 100, { viewportWidth: 100 }), 160)
  })
  it('プレビューの幅は、入力の欄もプレビューも潰れない割合に収まる', () => {
    assert.strictEqual(clampPaneSize('preview', 0), 15)
    assert.strictEqual(clampPaneSize('preview', 100), 85)
  })
  it('フォーム領域の高さは 0（閉じた状態）にでき、本文の欄を残す高さまでにとどまる', () => {
    assert.strictEqual(clampPaneSize('form', -5), 0)
    assert.strictEqual(clampPaneSize('form', 95), 70)
  })
})

describe('領域の大きさの記憶は、変えた大きさを覚えておき、次に開くときに答えることができる', () => {
  it('まだ何も覚えていなければ、何も答えない', () => {
    assert.deepStrictEqual(createPaneSizeMemory(createFakeStorage()).recall(), {})
  })
  it('覚えた大きさを、開きなおしたあとでも領域ごとに答える', () => {
    const storage = createFakeStorage()
    const memory = createPaneSizeMemory(storage)
    memory.remember('sidebar', 240)
    memory.remember('form', 0)
    assert.deepStrictEqual(createPaneSizeMemory(storage).recall(), { sidebar: 240, form: 0 })
  })
  it('忘れた領域は答えず、ほかの領域は覚えたままにする', () => {
    const storage = createFakeStorage()
    const memory = createPaneSizeMemory(storage)
    memory.remember('sidebar', 240)
    memory.remember('preview', 30)
    memory.forget('sidebar')
    assert.deepStrictEqual(memory.recall(), { preview: 30 })
  })
  it('知らない領域や数字でない値が残っていたら、その分は答えない', () => {
    const storage = createFakeStorage()
    storage.setItem('editor-pane-sizes', JSON.stringify({ sidebar: 'wide', other: 10, preview: 40 }))
    assert.deepStrictEqual(createPaneSizeMemory(storage).recall(), { preview: 40 })
  })
  it('壊れた値が残っていても、保存先が使えなくても、書く邪魔をしない', () => {
    const storage = createFakeStorage()
    storage.setItem('editor-pane-sizes', '{broken')
    assert.deepStrictEqual(createPaneSizeMemory(storage).recall(), {})
    const broken = { getItem() { throw new Error('使えない') }, setItem() { throw new Error('使えない') } }
    const memory = createPaneSizeMemory(broken)
    memory.remember('sidebar', 240)
    memory.forget('sidebar')
    assert.deepStrictEqual(memory.recall(), {})
  })
})

describe('作成者は、境目をドラッグして領域の大きさを変えられる', () => {
  const makeClassList = () => {
    const set = new Set()
    return { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c) }
  }
  const makeHandle = () => ({
    listeners: {},
    captured: null,
    addEventListener(ev, fn) { this.listeners[ev] = fn },
    setPointerCapture(id) { this.captured = id },
  })
  const makeRect = (rect) => ({ getBoundingClientRect: () => rect })
  /** 幅1000・高さ600の画面。サイドバーは左の300、その右に編集領域（幅700）が並ぶ */
  const makeDoc = () => {
    const properties = new Map()
    const handles = { '#sidebarResizer': makeHandle(), '#previewResizer': makeHandle(), '#formResizer': makeHandle() }
    const form = { inert: false, ...makeRect({ left: 300, right: 650, top: 30, width: 350, height: 200 }) }
    const elements = {
      ...handles,
      'main': { classList: makeClassList() },
      '.sidebar': makeRect({ left: 0, right: 300, top: 0, width: 300, height: 600 }),
      '.textareaAndPreview': makeRect({ left: 300, right: 1000, top: 30, width: 700, height: 500 }),
      '.preview': makeRect({ left: 650, right: 1000, top: 30, width: 350, height: 500 }),
      '#formMode': makeRect({ left: 300, right: 650, top: 30, width: 350, height: 500 }),
      '#frontmatterForm': form,
    }
    return {
      properties, handles, form, main: elements.main,
      documentElement: {
        style: {
          setProperty: (name, value) => properties.set(name, value),
          removeProperty: (name) => properties.delete(name),
        },
      },
      querySelector: (sel) => elements[sel] ?? null,
    }
  }
  const win = { innerWidth: 1000 }
  const pointer = (over) => ({ pointerId: 1, preventDefault() {}, ...over })

  it('覚えている大きさがあれば、開いたときにその大きさで出す', () => {
    const doc = makeDoc()
    const storage = createFakeStorage()
    createPaneSizeMemory(storage).remember('sidebar', 240)
    initPaneResizers({ doc, win, memory: createPaneSizeMemory(storage) })
    assert.strictEqual(doc.properties.get('--sidebar-width'), '240px')
    assert.strictEqual(doc.properties.has('--preview-width'), false)
  })

  it('サイドバーの境目を動かすと、ポインタの位置までがサイドバーの幅になり、離したときに覚える', () => {
    const doc = makeDoc()
    const memory = createPaneSizeMemory(createFakeStorage())
    initPaneResizers({ doc, win, memory })
    const handle = doc.handles['#sidebarResizer']
    handle.listeners.pointerdown(pointer({ clientX: 300 }))
    assert.strictEqual(handle.captured, 1)
    assert.strictEqual(doc.main.classList.contains('pane-resizing'), true)
    handle.listeners.pointermove(pointer({ clientX: 420 }))
    assert.strictEqual(doc.properties.get('--sidebar-width'), '420px')
    assert.deepStrictEqual(memory.recall(), {})
    handle.listeners.pointerup(pointer({ clientX: 420 }))
    assert.strictEqual(doc.main.classList.contains('pane-resizing'), false)
    assert.deepStrictEqual(memory.recall(), { sidebar: 420 })
  })

  it('プレビューの境目を動かすと、ポインタより右がプレビューの幅（編集領域に対する割合）になる', () => {
    const doc = makeDoc()
    const memory = createPaneSizeMemory(createFakeStorage())
    initPaneResizers({ doc, win, memory })
    const handle = doc.handles['#previewResizer']
    handle.listeners.pointerdown(pointer({ clientX: 650 }))
    handle.listeners.pointermove(pointer({ clientX: 790 }))
    handle.listeners.pointerup(pointer({ clientX: 790 }))
    assert.strictEqual(doc.properties.get('--preview-width'), '30%')
    assert.deepStrictEqual(memory.recall(), { preview: 30 })
  })

  it('フォーム領域の境目をいちばん上まで動かすと、フォーム領域が閉じる', () => {
    const doc = makeDoc()
    const memory = createPaneSizeMemory(createFakeStorage())
    initPaneResizers({ doc, win, memory })
    const handle = doc.handles['#formResizer']
    handle.listeners.pointerdown(pointer({ clientY: 230 }))
    handle.listeners.pointermove(pointer({ clientY: 130 }))
    assert.strictEqual(doc.properties.get('--frontmatter-form-height'), '20%')
    assert.strictEqual(doc.form.inert, false)
    handle.listeners.pointermove(pointer({ clientY: 10 }))
    handle.listeners.pointerup(pointer({ clientY: 10 }))
    assert.strictEqual(doc.properties.get('--frontmatter-form-height'), '0%')
    assert.deepStrictEqual(memory.recall(), { form: 0 })
  })

  it('フォーム領域を閉じているあいだは、中の欄をフォーカスの対象から外し、開くと戻す', () => {
    const doc = makeDoc()
    const memory = createPaneSizeMemory(createFakeStorage())
    memory.remember('form', 0)
    initPaneResizers({ doc, win, memory })
    assert.strictEqual(doc.form.inert, true)
    const handle = doc.handles['#formResizer']
    handle.listeners.pointerdown(pointer({ clientY: 30 }))
    handle.listeners.pointermove(pointer({ clientY: 130 }))
    handle.listeners.pointerup(pointer({ clientY: 130 }))
    assert.strictEqual(doc.form.inert, false)
    handle.listeners.keydown({ key: 'ArrowUp', preventDefault() {} })
    assert.strictEqual(doc.form.inert, false)
  })

  it('ウィンドウを狭めると、サイドバーの幅を画面の幅に収めて出しなおし、広げると決めた幅に戻す（覚えた幅は書き換えない）', () => {
    const doc = makeDoc()
    const memory = createPaneSizeMemory(createFakeStorage())
    memory.remember('sidebar', 800)
    const listeners = {}
    const resizable = { innerWidth: 2000, addEventListener: (ev, fn) => { listeners[ev] = fn } }
    initPaneResizers({ doc, win: resizable, memory })
    assert.strictEqual(doc.properties.get('--sidebar-width'), '800px')
    resizable.innerWidth = 700
    listeners.resize()
    assert.strictEqual(doc.properties.get('--sidebar-width'), '490px')
    assert.deepStrictEqual(memory.recall(), { sidebar: 800 })
    resizable.innerWidth = 2000
    listeners.resize()
    assert.strictEqual(doc.properties.get('--sidebar-width'), '800px')
  })

  it('サイドバーの幅を決めていなければ、ウィンドウの大きさが変わっても幅を当てない', () => {
    const doc = makeDoc()
    const listeners = {}
    const resizable = { innerWidth: 2000, addEventListener: (ev, fn) => { listeners[ev] = fn } }
    initPaneResizers({ doc, win: resizable, memory: createPaneSizeMemory(createFakeStorage()) })
    resizable.innerWidth = 700
    listeners.resize()
    assert.strictEqual(doc.properties.has('--sidebar-width'), false)
  })

  it('押していないあいだのポインタの動きでは、大きさを変えない', () => {
    const doc = makeDoc()
    initPaneResizers({ doc, win, memory: createPaneSizeMemory(createFakeStorage()) })
    doc.handles['#sidebarResizer'].listeners.pointermove(pointer({ clientX: 500 }))
    assert.strictEqual(doc.properties.has('--sidebar-width'), false)
  })

  it('動かさずに離しただけでは、大きさを覚えない', () => {
    const doc = makeDoc()
    const memory = createPaneSizeMemory(createFakeStorage())
    initPaneResizers({ doc, win, memory })
    const handle = doc.handles['#sidebarResizer']
    handle.listeners.pointerdown(pointer({ clientX: 300 }))
    handle.listeners.pointerup(pointer({ clientX: 300 }))
    assert.deepStrictEqual(memory.recall(), {})
  })

  it('境目をダブルクリックすると、もとの大きさに戻り、覚えた大きさを忘れる', () => {
    const doc = makeDoc()
    const memory = createPaneSizeMemory(createFakeStorage())
    memory.remember('form', 0)
    initPaneResizers({ doc, win, memory })
    assert.strictEqual(doc.properties.get('--frontmatter-form-height'), '0%')
    assert.strictEqual(doc.form.inert, true)
    doc.handles['#formResizer'].listeners.dblclick(pointer())
    assert.strictEqual(doc.form.inert, false)
    assert.strictEqual(doc.properties.has('--frontmatter-form-height'), false)
    assert.deepStrictEqual(memory.recall(), {})
  })

  it('境目にフォーカスして矢印キーを押すと、いまの大きさから一段ずつ変わり、覚える', () => {
    const doc = makeDoc()
    const memory = createPaneSizeMemory(createFakeStorage())
    initPaneResizers({ doc, win, memory })
    doc.handles['#sidebarResizer'].listeners.keydown({ key: 'ArrowRight', preventDefault() {} })
    assert.strictEqual(doc.properties.get('--sidebar-width'), '316px')
    doc.handles['#previewResizer'].listeners.keydown({ key: 'ArrowLeft', preventDefault() {} })
    assert.strictEqual(doc.properties.get('--preview-width'), '52%')
    doc.handles['#formResizer'].listeners.keydown({ key: 'ArrowUp', preventDefault() {} })
    assert.strictEqual(doc.properties.get('--frontmatter-form-height'), '38%')
    assert.deepStrictEqual(memory.recall(), { sidebar: 316, preview: 52, form: 38 })
  })

  it('境目が画面に無くても、ほかの領域の配線は済ませる', () => {
    const doc = makeDoc()
    const querySelector = doc.querySelector
    doc.querySelector = (sel) => sel === '#formResizer' ? null : querySelector(sel)
    initPaneResizers({ doc, win, memory: createPaneSizeMemory(createFakeStorage()) })
    assert.ok(doc.handles['#sidebarResizer'].listeners.pointerdown)
    assert.strictEqual(doc.handles['#formResizer'].listeners.pointerdown, undefined)
  })
})
