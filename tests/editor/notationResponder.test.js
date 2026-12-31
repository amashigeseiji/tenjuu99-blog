import { describe, it } from 'node:test'
import assert from 'node:assert'
import { initNotationResponder } from '../../packages/editor/js/notationResponder.js'
import { createFakeTextarea, keydown } from './fixtures/fakeTextarea.js'

/** 記法応答器を、実物のリスト継続判定器と、書き換えを記録するだけの適用役で組む */
const setup = (value) => {
  const textarea = createFakeTextarea(value)
  const applied = []
  initNotationResponder(textarea, { apply: (_textarea, rewrite) => applied.push(rewrite) })
  return { textarea, applied }
}

describe('記法応答器 は 改行の打鍵を受けて、続きの用意を本文に反映できる', () => {
  it('リストの行で改行すると、次の行の行頭記号を本文に書き足し、素の改行は止める', () => {
    const { textarea, applied } = setup('- りんご')
    const event = keydown('Enter')
    textarea.dispatchEvent(event)
    assert.deepStrictEqual(applied, [{ from: 5, to: 5, insert: '\n- ' }])
    assert.strictEqual(event.defaultPrevented, true)
  })
  it('行頭記号だけの行で改行すると、記号を消す', () => {
    const { textarea, applied } = setup('- りんご\n- ')
    textarea.dispatchEvent(keydown('Enter'))
    assert.deepStrictEqual(applied, [{ from: 6, to: 8, insert: '' }])
  })
  it('記法でない行での改行には手を出さない（改行は改行のまま）', () => {
    const { textarea, applied } = setup('普通の文')
    const event = keydown('Enter')
    textarea.dispatchEvent(event)
    assert.deepStrictEqual(applied, [])
    assert.strictEqual(event.defaultPrevented, false)
  })
  it('改行以外の打鍵、修飾キーつきの改行、範囲選択中の改行には応じない', () => {
    const { textarea, applied } = setup('- りんご')
    textarea.dispatchEvent(keydown('a'))
    textarea.dispatchEvent(keydown('Enter', { shiftKey: true }))
    textarea.selectionStart = 0
    textarea.dispatchEvent(keydown('Enter'))
    assert.deepStrictEqual(applied, [])
  })
  it('ほかの装置が既に引き受けた改行には応じない', () => {
    const { textarea, applied } = setup('- りんご')
    const event = keydown('Enter')
    event.preventDefault()
    textarea.dispatchEvent(event)
    assert.deepStrictEqual(applied, [])
  })
})

describe('記法応答器 は 日本語の変換を確定する改行には応じずにいられる', () => {
  it('変換中の改行では、何も書き足さず、打鍵も止めない', () => {
    const { textarea, applied } = setup('- りんご')
    const composing = keydown('Enter', { isComposing: true })
    const legacy = keydown('Enter', { keyCode: 229 })
    textarea.dispatchEvent(composing)
    textarea.dispatchEvent(legacy)
    assert.deepStrictEqual(applied, [])
    assert.strictEqual(composing.defaultPrevented, false)
    assert.strictEqual(legacy.defaultPrevented, false)
  })
})
