import { describe, it } from 'node:test'
import assert from 'node:assert'
import { createInputModeSwitcher } from '../../packages/editor/js/inputModeSwitcher.js'
import { createFakeElement } from './fixtures/fakeElement.js'
import { createFakeTextarea } from './fixtures/fakeTextarea.js'

const article = '---\ntitle: 旅の記録\n---\n本文'
const unclosed = '---\ntitle: 旅の記録\n本文'

const setup = ({ content = article, remembered = 'textarea' } = {}) => {
  const fullTextarea = Object.assign(createFakeTextarea(content), { hidden: false })
  const bodyTextarea = createFakeTextarea('')
  const formEl = Object.assign(createFakeElement(), { hidden: true })
  const buttons = { textarea: createFakeElement('button'), form: createFakeElement('button') }
  const state = { remembered, notices: [], rendered: null, started: null, stopped: 0 }
  const switcher = createInputModeSwitcher({
    fullTextarea, bodyTextarea, formEl, buttons,
    render: (fields) => { state.rendered = fields.map(field => field.name); return fields.map(field => ({ index: field.index })) },
    synchronizer: {
      start: (split, inputs) => { state.started = { split, inputs } },
      stop: () => { state.stopped++ },
    },
    memory: { recall: () => state.remembered, remember: (mode) => { state.remembered = mode } },
    notify: (message) => state.notices.push(message),
  })
  const click = (button) => button.dispatchEvent(new Event('click'))
  return { fullTextarea, bodyTextarea, formEl, buttons, state, switcher, click }
}

describe('入力モード切り替え器は、書きかけの内容を保ったまま入力モードを切り替えることができる', () => {
  it('フォームモードにすると、全文の項目が欄に、本文が本文の欄に移る', () => {
    const { fullTextarea, bodyTextarea, formEl, buttons, state, switcher, click } = setup()
    click(buttons.form)
    assert.strictEqual(switcher.mode(), 'form')
    assert.deepStrictEqual(state.rendered, ['title'])
    assert.strictEqual(bodyTextarea.value, '本文')
    assert.strictEqual(formEl.hidden, false)
    assert.strictEqual(fullTextarea.hidden, true)
  })
  it('フォームモードのあいだは、欄と本文への入力を全文に反映させる', () => {
    const { buttons, state, click } = setup()
    click(buttons.form)
    assert.strictEqual(state.started.split.body, '本文')
    assert.deepStrictEqual(state.started.inputs, [{ index: 1 }])
  })
  it('テキストエリアで書きかけた内容は、フォームモードにしたときの欄に入っている', () => {
    const { fullTextarea, bodyTextarea, buttons, state, click } = setup()
    fullTextarea.value = '---\ntitle: 旅の記録\ncover: /image/a.png\n---\n書きかけの本文'
    click(buttons.form)
    assert.deepStrictEqual(state.rendered, ['title', 'cover'])
    assert.strictEqual(bodyTextarea.value, '書きかけの本文')
  })
  it('テキストエリアモードに戻すと、全文のテキストエリアが出て、全文への反映を止める', () => {
    const { fullTextarea, formEl, buttons, state, switcher, click } = setup()
    click(buttons.form)
    click(buttons.textarea)
    assert.strictEqual(switcher.mode(), 'textarea')
    assert.strictEqual(formEl.hidden, true)
    assert.strictEqual(fullTextarea.hidden, false)
    assert.ok(state.stopped > 0)
  })
  it('テキストエリアモードに戻すと、項目の欄を片づける（隠れた欄の打ちかけが、公開の送信を止めないように）', () => {
    const { buttons, state, click } = setup()
    click(buttons.form)
    click(buttons.textarea)
    assert.deepStrictEqual(state.rendered, [])
  })
  it('切り替えた入力モードを覚えさせ、いまのモードを切り替えのボタンに示す', () => {
    const { buttons, state, click } = setup()
    click(buttons.form)
    assert.strictEqual(state.remembered, 'form')
    assert.strictEqual(buttons.form.attributes['aria-pressed'], 'true')
    assert.strictEqual(buttons.textarea.attributes['aria-pressed'], 'false')
    click(buttons.textarea)
    assert.strictEqual(state.remembered, 'textarea')
    assert.strictEqual(buttons.textarea.attributes['aria-pressed'], 'true')
  })
  it('記事を開いたときは、覚えている入力モードで出しなおす', () => {
    const { fullTextarea, bodyTextarea, state, switcher } = setup({ remembered: 'form' })
    switcher.refresh()
    assert.strictEqual(switcher.mode(), 'form')
    fullTextarea.value = '---\ntitle: 別の記事\n---\n別の本文'
    switcher.refresh()
    assert.strictEqual(bodyTextarea.value, '別の本文')
    assert.strictEqual(state.remembered, 'form')
  })
})

describe('入力モード切り替え器は、項目に分けられない記事ではテキストエリアモードにとどまることができる', () => {
  it('フォームモードにしようとしても、テキストエリアモードのままで、内容は変わらない', () => {
    const { fullTextarea, formEl, buttons, state, switcher, click } = setup({ content: unclosed })
    click(buttons.form)
    assert.strictEqual(switcher.mode(), 'textarea')
    assert.strictEqual(fullTextarea.value, unclosed)
    assert.strictEqual(fullTextarea.hidden, false)
    assert.strictEqual(formEl.hidden, true)
    assert.strictEqual(state.started, null)
  })
  it('とどまったときは、覚えている入力モードを書き換えない', () => {
    const { buttons, state, click } = setup({ content: unclosed })
    click(buttons.form)
    assert.strictEqual(state.remembered, 'textarea')
  })
  it('フォームモードを覚えていても、分けられない記事はテキストエリアモードで出し、覚えは残す', () => {
    const { fullTextarea, state, switcher } = setup({ content: unclosed, remembered: 'form' })
    switcher.refresh()
    assert.strictEqual(switcher.mode(), 'textarea')
    assert.strictEqual(fullTextarea.hidden, false)
    assert.strictEqual(state.remembered, 'form')
  })
})

describe('入力モード切り替え器は、フォームモードにできない旨を作成者に示すことができる', () => {
  it('分けられない記事でフォームモードにしようとすると、その旨を示す', () => {
    const { buttons, state, click } = setup({ content: unclosed })
    click(buttons.form)
    assert.match(state.notices.at(-1), /フォームモードにできません/)
  })
  it('フォームモードにできたとき、またテキストエリアモードを選んだときは、示していた旨を消す', () => {
    const { fullTextarea, buttons, state, click } = setup({ content: unclosed })
    click(buttons.form)
    click(buttons.textarea)
    assert.strictEqual(state.notices.at(-1), '')
    click(buttons.form)
    fullTextarea.value = article
    click(buttons.form)
    assert.strictEqual(state.notices.at(-1), '')
  })
})
