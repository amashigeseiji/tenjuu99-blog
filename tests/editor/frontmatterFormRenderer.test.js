import { describe, it } from 'node:test'
import assert from 'node:assert'
import { createFrontmatterFormRenderer } from '../../packages/editor/js/frontmatterFormRenderer.js'
import { createFakeElement, createFakeDoc } from './fixtures/fakeElement.js'
import { keydown } from './fixtures/fakeTextarea.js'

const fields = [
  { kind: 'field', index: 1, name: 'title', value: '旅の記録', multiline: false, lines: ['title: 旅の記録'] },
  { kind: 'field', index: 2, name: 'cover', value: '/image/a.png', multiline: false, lines: ['cover: /image/a.png'] },
  { kind: 'field', index: 3, name: 'tags', value: '\n  - a\n  - b', multiline: true, lines: ['tags:', '  - a', '  - b'] },
]

const setup = () => {
  const container = createFakeElement()
  const render = createFrontmatterFormRenderer({ container, doc: createFakeDoc() })
  return { container, render }
}
/** 欄の行から、名前の表示と値の欄を取り出す */
const partsOf = (row) => ({ name: row.children[0], value: row.children[1], note: row.children[2] })

describe('フォーム描画器は、項目をひとつずつ欄として並べることができる', () => {
  it('項目ごとに、名前と、値の入った欄を並べる', () => {
    const { container, render } = setup()
    render(fields, () => null)
    assert.deepStrictEqual(container.children.map(row => partsOf(row).name.textContent), ['title', 'cover', 'tags'])
    assert.strictEqual(partsOf(container.children[0]).value.value, '旅の記録')
  })
  it('書き換えられる欄を、項目の位置と種類つきで返す', () => {
    const { render } = setup()
    const inputs = render(fields, (name) => name === 'cover' ? 'image' : null)
    assert.deepStrictEqual(inputs.map(({ index, name, kind }) => ({ index, name, kind })), [
      { index: 1, name: 'title', kind: null },
      { index: 2, name: 'cover', kind: 'image' },
    ])
    assert.strictEqual(inputs[1].input.value, '/image/a.png')
  })
  it('並べなおすと、前の欄は残らない', () => {
    const { container, render } = setup()
    render(fields, () => null)
    render(fields.slice(0, 1), () => null)
    assert.strictEqual(container.children.length, 1)
  })
  it('欄での改行の打鍵は、画面の送信（公開）を起こさない', () => {
    const { container, render } = setup()
    const [{ input }] = render(fields, () => null)
    // 欄で起きた打鍵が、欄を並べた入れ物まで伝わってきた、という形で渡す
    const event = keydown('Enter')
    Object.defineProperty(event, 'target', { value: input })
    container.dispatchEvent(event)
    assert.strictEqual(event.defaultPrevented, true)
  })
  it('書き換えられない欄での改行の打鍵には触らない', () => {
    const { container, render } = setup()
    render(fields, () => null)
    const event = keydown('Enter')
    Object.defineProperty(event, 'target', { value: container.children[2].children[1] })
    container.dispatchEvent(event)
    assert.strictEqual(event.defaultPrevented, false)
  })
})

describe('フォーム描画器は、複数行にわたる値を、書き換えられない形で見せることができる', () => {
  it('複数行の値は、書いてあるとおりに見え、書き換えられない', () => {
    const { container, render } = setup()
    render(fields, () => null)
    const { value, note } = partsOf(container.children[2])
    assert.strictEqual(value.value, '  - a\n  - b')
    assert.strictEqual(value.readOnly, true)
    assert.match(note.textContent, /テキストエリアモード/)
  })
  it('複数行の値の欄は、書き換えられる欄としては返さない', () => {
    const { render } = setup()
    assert.ok(!render(fields, () => null).some(({ name }) => name === 'tags'))
  })
})
