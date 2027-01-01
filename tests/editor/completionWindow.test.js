import { describe, it } from 'node:test'
import assert from 'node:assert'
import { createCompletionWindow, resolveWindowPosition } from '../../packages/editor/js/completionWindow.js'

/** 画面なしのテストで使う、要素の最小限の代わり */
const createFakeElement = (tag) => {
  const el = new EventTarget()
  const classes = new Set()
  Object.assign(el, {
    tag, children: [], attributes: {}, style: {}, hidden: false, textContent: '', className: '',
    offsetWidth: 200, offsetHeight: 100, scrollIntoView() {},
    classList: { toggle: (name, on) => on ? classes.add(name) : classes.delete(name), contains: (name) => classes.has(name) },
    setAttribute(name, value) { el.attributes[name] = value },
    append(...nodes) { el.children.push(...nodes) },
    replaceChildren(...nodes) { el.children = nodes },
  })
  return el
}
const createFakeDoc = () => ({
  body: createFakeElement('body'),
  documentElement: { clientWidth: 1000, clientHeight: 800 },
  createElement: createFakeElement,
})

const candidates = [
  { label: 'クロード・モネ', detail: 'book/painting/claude-monet', value: '/book/painting/claude-monet' },
  { label: 'はじめに', detail: 'post/1', value: '/post/1' },
  { label: 'shiba-inu.jpeg', value: '/image/shiba-inu.jpeg' },
]

const setup = () => {
  const doc = createFakeDoc()
  const win = createCompletionWindow({ doc, textarea: {}, measure: () => ({ left: 120, top: 30, bottom: 48 }) })
  const el = doc.body.children[0]
  return { win, el }
}

describe('補完ウィンドウ は カーソルの位置に補完候補を並べ、ひとつ選ばせることができる', () => {
  it('はじめは出ておらず、候補を渡すとカーソルの位置に並べて出す', () => {
    const { win, el } = setup()
    assert.strictEqual(win.isOpen(), false)
    win.show(candidates)
    assert.strictEqual(win.isOpen(), true)
    assert.deepStrictEqual([el.style.left, el.style.top], ['120px', '48px'])
    assert.deepStrictEqual(el.children.map(item => item.children.map(part => part.textContent)), [
      ['クロード・モネ', 'book/painting/claude-monet'],
      ['はじめに', 'post/1'],
      ['shiba-inu.jpeg'],
    ])
  })
  it('先頭が選ばれた状態で出て、上下に動かすと選ばれている候補が変わる（端では反対側へ回る）', () => {
    const { win, el } = setup()
    win.show(candidates)
    assert.strictEqual(win.current(), candidates[0])
    win.move(1)
    assert.strictEqual(win.current(), candidates[1])
    assert.deepStrictEqual(el.children.map(item => item.classList.contains('selected')), [false, true, false])
    win.move(-2)
    assert.strictEqual(win.current(), candidates[2])
  })
  it('候補をクリックすると、その候補が選ばれたと知らせる', () => {
    const { win, el } = setup()
    const picked = []
    win.onPick(candidate => picked.push(candidate))
    win.show(candidates)
    el.children[1].dispatchEvent(new Event('click'))
    assert.deepStrictEqual(picked, [candidates[1]])
  })
  it('閉じると候補は無くなり、選ばれているものも無い', () => {
    const { win, el } = setup()
    win.show(candidates)
    win.hide()
    assert.strictEqual(win.isOpen(), false)
    assert.strictEqual(win.current(), null)
    assert.deepStrictEqual(el.children, [])
  })
  it('候補が多いときは、並べる数を抑える', () => {
    const { win, el } = setup()
    win.show(Array.from({ length: 200 }, (_, i) => ({ label: `image-${i}.png`, value: `/image/image-${i}.png` })))
    assert.strictEqual(el.children.length, 50)
  })
  it('ふつうはカーソルのある行のすぐ下に出す', () => {
    const position = resolveWindowPosition({ left: 120, top: 30, bottom: 48 }, { width: 200, height: 100 }, { width: 1000, height: 800 })
    assert.deepStrictEqual(position, { left: 120, top: 48 })
  })
  it('下に収まらないとき（画面の下のほうで書いているとき）は、行の上に出す', () => {
    const position = resolveWindowPosition({ left: 120, top: 740, bottom: 758 }, { width: 200, height: 100 }, { width: 1000, height: 800 })
    assert.deepStrictEqual(position, { left: 120, top: 640 })
  })
  it('右にはみ出すときは、収まるところまで左へ寄せる', () => {
    const position = resolveWindowPosition({ left: 900, top: 30, bottom: 48 }, { width: 200, height: 100 }, { width: 1000, height: 800 })
    assert.deepStrictEqual(position, { left: 800, top: 48 })
  })
  it('上にも下にも収まらないときは、広いほうに出す', () => {
    const position = resolveWindowPosition({ left: 0, top: 40, bottom: 58 }, { width: 200, height: 300 }, { width: 1000, height: 120 })
    assert.deepStrictEqual(position, { left: 0, top: 58 })
  })
})

describe('補完ウィンドウ は 選ばずに打ち続ける作成者の入力を妨げずにいられる', () => {
  it('ウィンドウを押しても、本文からフォーカスを奪わない', () => {
    const { win, el } = setup()
    win.show(candidates)
    const event = new Event('mousedown', { cancelable: true })
    el.dispatchEvent(event)
    assert.strictEqual(event.defaultPrevented, true)
  })
})
