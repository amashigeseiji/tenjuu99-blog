import { describe, it } from 'node:test'
import assert from 'node:assert'
import { applyBodyRewrite } from '../../packages/editor/js/bodyTextRewriter.js'
import { createFakeTextarea } from './fixtures/fakeTextarea.js'

/** 作成者の入力と同じ経路（取り消しの履歴に残る経路）を受け付ける文書の代わり */
const createFakeDoc = (textarea, { supported = true } = {}) => {
  const doc = {
    commands: [],
    execCommand(command, _ui, value) {
      doc.commands.push({ command, value, range: [textarea.selectionStart, textarea.selectionEnd] })
      if (!supported) return false
      textarea.setRangeText(command === 'delete' ? '' : value, textarea.selectionStart, textarea.selectionEnd)
      return true
    },
  }
  return doc
}

describe('本文書き換え器 は 本文への書き換えを、取り消しの操作で戻せる形で適用できる', () => {
  it('指定された範囲を、作成者の入力と同じ経路で置き換える', () => {
    const textarea = createFakeTextarea('本文 ![shi')
    const doc = createFakeDoc(textarea)
    applyBodyRewrite(textarea, { from: 3, to: 8, insert: '![](/image/shiba.jpeg)' }, doc)
    assert.strictEqual(textarea.value, '本文 ![](/image/shiba.jpeg)')
    assert.deepStrictEqual(doc.commands, [{ command: 'insertText', value: '![](/image/shiba.jpeg)', range: [3, 8] }])
    assert.strictEqual(textarea.focused, true)
  })
  it('消すだけの書き換えも、同じ経路で行う', () => {
    const textarea = createFakeTextarea('- りんご\n- ')
    const doc = createFakeDoc(textarea)
    applyBodyRewrite(textarea, { from: 6, to: 8, insert: '' }, doc)
    assert.strictEqual(textarea.value, '- りんご\n')
    assert.strictEqual(doc.commands[0].command, 'delete')
  })
  it('その経路が使えない環境でも本文は書き換わり、保存とプレビューの契機が出る', () => {
    const textarea = createFakeTextarea('- りんご')
    let inputs = 0
    textarea.addEventListener('input', () => inputs++)
    applyBodyRewrite(textarea, { from: 5, to: 5, insert: '\n- ' }, createFakeDoc(textarea, { supported: false }))
    assert.strictEqual(textarea.value, '- りんご\n- ')
    assert.strictEqual(inputs, 1)
  })
  it('何も変えない書き換えでは、本文に触らない', () => {
    const textarea = createFakeTextarea('本文')
    const doc = createFakeDoc(textarea)
    applyBodyRewrite(textarea, { from: 1, to: 1, insert: '' }, doc)
    assert.deepStrictEqual(doc.commands, [])
  })
})
