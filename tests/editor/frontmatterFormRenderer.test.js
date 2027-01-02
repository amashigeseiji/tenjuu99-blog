import { describe, it } from 'node:test'
import assert from 'node:assert'
import { createFrontmatterFormRenderer } from '../../packages/editor/js/frontmatterFormRenderer.js'
import { splitFrontmatterFields } from '../../packages/editor/js/frontmatterFieldSplitter.js'
import { createFakeElement, createFakeDoc } from './fixtures/fakeElement.js'
import { keydown } from './fixtures/fakeTextarea.js'

const fields = [
  { kind: 'field', index: 1, name: 'title', value: '旅の記録', multiline: false, lines: ['title: 旅の記録'] },
  { kind: 'field', index: 2, name: 'cover', value: '/image/a.png', multiline: false, lines: ['cover: /image/a.png'] },
  { kind: 'field', index: 3, name: 'tags', value: '\n  - a\n  - b', multiline: true, lines: ['tags:', '  - a', '  - b'] },
]

const plain = { type: 'string', multiple: false, default: '' }
const image = { type: 'image', multiple: false, default: '' }
const images = { type: 'image', multiple: true, default: '' }
const strings = { type: 'string', multiple: true, default: '' }

const setup = () => {
  const container = createFakeElement()
  const render = createFrontmatterFormRenderer({ container, doc: createFakeDoc() })
  return { container, render }
}
/** 欄の行から、名前の表示と値の欄を取り出す */
const partsOf = (row) => ({ name: row.children[0], value: row.children[1], note: row.children[2] })
/** フロントマターの中身から、項目の並びを作る */
const fieldsOf = (frontmatter) => splitFrontmatterFields(`---\n${frontmatter}\n---\n`).segments.filter(segment => segment.kind === 'field')
/** 要素の中から、クラス名の合うものをすべて探す */
const findAll = (el, className) => [
  ...(el.className?.split(' ').includes(className) ? [el] : []),
  ...el.children.flatMap(child => findAll(child, className)),
]
const click = (el) => el.dispatchEvent(new Event('click', { bubbles: true }))

describe('フォーム描画器は、項目をひとつずつ欄として並べることができる', () => {
  it('項目ごとに、名前と、値の入った欄を並べる', () => {
    const { container, render } = setup()
    render(fields, () => plain)
    assert.deepStrictEqual(container.children.map(row => partsOf(row).name.textContent), ['title', 'cover', 'tags'])
    assert.strictEqual(partsOf(container.children[0]).value.value, '旅の記録')
  })
  it('書き換えられる欄を、項目の位置と定義つきで返す', () => {
    const { render } = setup()
    const entries = render(fields, (name) => name === 'cover' ? image : plain)
    assert.deepStrictEqual(entries.map(({ index, name, definition }) => ({ index, name, type: definition.type })), [
      { index: 1, name: 'title', type: 'string' },
      { index: 2, name: 'cover', type: 'image' },
    ])
    assert.strictEqual(entries[1].input.value, '/image/a.png')
  })
  it('並べなおすと、前の欄は残らない', () => {
    const { container, render } = setup()
    render(fields, () => plain)
    render(fields.slice(0, 1), () => plain)
    assert.strictEqual(container.children.length, 1)
  })
  it('欄での改行の打鍵は、画面の送信（公開）を起こさない', () => {
    const { container, render } = setup()
    const [{ input }] = render(fields, () => plain)
    // 欄で起きた打鍵が、欄を並べた入れ物まで伝わってきた、という形で渡す
    const event = keydown('Enter')
    Object.defineProperty(event, 'target', { value: input })
    container.dispatchEvent(event)
    assert.strictEqual(event.defaultPrevented, true)
  })
  it('書き換えられない欄での改行の打鍵には触らない', () => {
    const { container, render } = setup()
    render(fields, () => plain)
    const event = keydown('Enter')
    Object.defineProperty(event, 'target', { value: container.children[2].children[1] })
    container.dispatchEvent(event)
    assert.strictEqual(event.defaultPrevented, false)
  })
})

describe('フォーム描画器は、複数行にわたる値を、書き換えられない形で見せることができる', () => {
  it('複数行の値は、書いてあるとおりに見え、書き換えられない', () => {
    const { container, render } = setup()
    render(fields, () => plain)
    const { value, note } = partsOf(container.children[2])
    assert.strictEqual(value.value, '  - a\n  - b')
    assert.strictEqual(value.readOnly, true)
    assert.match(note.textContent, /テキストエリアモード/)
  })
  it('複数行の値の欄は、書き換えられる欄としては返さない', () => {
    const { render } = setup()
    assert.ok(!render(fields, () => plain).some(({ name }) => name === 'tags'))
  })
})

describe('フォーム描画器は、項目の型に合った欄を並べることができる', () => {
  it('型の指定が無い項目は、1行の入力欄になる', () => {
    const { container, render } = setup()
    render(fields, () => plain)
    const { value } = partsOf(container.children[0])
    assert.strictEqual(value.tag, 'input')
    assert.strictEqual(value.dataset.fieldType, 'string')
    assert.strictEqual(findAll(container, 'frontmatter-field-thumb').length, 0)
  })
  it('画像の型の項目は、画像を入れる欄になる', () => {
    const { container, render } = setup()
    render(fields, (name) => name === 'cover' ? image : plain)
    const { value } = partsOf(container.children[1])
    assert.strictEqual(value.tag, 'input')
    assert.strictEqual(value.dataset.fieldType, 'image')
    assert.strictEqual(findAll(container.children[1], 'frontmatter-field-thumb').length, 1)
  })
})

describe('フォーム描画器は、画像の型の値に、その画像の見た目を添えることができる', () => {
  const thumbOf = (row) => findAll(row, 'frontmatter-field-thumb')[0]

  it('欄に入っているパスの画像を、欄に添えて見せる', () => {
    const { container, render } = setup()
    render(fields, () => image)
    assert.strictEqual(thumbOf(container.children[1]).src, '/image/a.png')
    assert.strictEqual(thumbOf(container.children[1]).hidden, false)
  })
  it('引用符つきで書かれたパスは、引用符を外して画像を見せる', () => {
    const { container, render } = setup()
    render(fieldsOf('cover: "/image/b c.png"'), () => image)
    assert.strictEqual(thumbOf(container.children[0]).src, '/image/b c.png')
  })
  it('欄が空のあいだは、画像を見せない', () => {
    const { container, render } = setup()
    render(fieldsOf('cover:'), () => image)
    assert.strictEqual(thumbOf(container.children[0]).hidden, true)
  })
  it('欄を書き換えると、添えた画像も変わる', () => {
    const { container, render } = setup()
    const [{ input }] = render(fieldsOf('cover:'), () => image)
    input.value = '/image/c.png'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    assert.strictEqual(thumbOf(container.children[0]).src, '/image/c.png')
    assert.strictEqual(thumbOf(container.children[0]).hidden, false)
  })
  it('サイトの中の画像のパスの形をしていない値（外のサイトの宛先、画像でないファイル）は、画像として見せない', () => {
    const { container, render } = setup()
    render(fieldsOf('cover: https://example.com/a.png\nthumbnail: /file/a.pdf'), () => image)
    assert.deepStrictEqual(container.children.map(row => thumbOf(row).hidden), [true, true])
    assert.deepStrictEqual(container.children.map(row => thumbOf(row).src), ['', ''])
  })
  it('画像を並べる項目では、並んだ値のひとつずつに画像を添える', () => {
    const { container, render } = setup()
    render(fieldsOf('images: ["/image/a.webp", "/image/b.webp"]'), () => images)
    assert.deepStrictEqual(findAll(container, 'frontmatter-field-thumb').map(img => img.src), ['/image/a.webp', '/image/b.webp'])
  })
})

describe('フォーム描画器は、値が複数ある項目を、値1つずつの欄の並びとして出すことができる', () => {
  const valuesOf = (container) => findAll(container, 'frontmatter-field-item-value').map(el => el.textContent)

  it('1行の配列でもリストでも、値を1つずつ並べる', () => {
    const { container, render } = setup()
    render(fieldsOf('images: ["/image/a.webp", "/image/b.webp"]'), () => images)
    assert.deepStrictEqual(valuesOf(container), ['/image/a.webp', '/image/b.webp'])
    render(fieldsOf('images:\n  - /image/a.webp\n  - /image/b.webp'), () => images)
    assert.deepStrictEqual(valuesOf(container), ['/image/a.webp', '/image/b.webp'])
  })
  it('型の指定が無くても、値が複数ある項目なら、文字列を1つずつ並べる', () => {
    const { container, render } = setup()
    render(fieldsOf('tags: ["絵画", "版画"]'), () => strings)
    assert.deepStrictEqual(valuesOf(container), ['絵画', '版画'])
    assert.strictEqual(findAll(container, 'frontmatter-field-thumb').length, 0)
  })
  it('並びと足す欄を、項目の位置と定義つきで返す', () => {
    const { render } = setup()
    const [entry] = render(fieldsOf('images: ["/image/a.webp"]'), () => images)
    assert.strictEqual(entry.name, 'images')
    assert.strictEqual(entry.definition.type, 'image')
    assert.deepStrictEqual(entry.list.values(), ['/image/a.webp'])
    assert.strictEqual(entry.addInput.tag, 'input')
    assert.strictEqual(entry.input, undefined)
  })
  it('値ごとの「外す」を押すと、その値が並びから消える', () => {
    const { container, render } = setup()
    const [{ list }] = render(fieldsOf('images: ["/image/a.webp", "/image/b.webp"]'), () => images)
    click(findAll(container, 'frontmatter-field-item-remove')[0])
    assert.deepStrictEqual(list.values(), ['/image/b.webp'])
    assert.deepStrictEqual(valuesOf(container), ['/image/b.webp'])
  })
  it('値ごとの「前へ」「後ろへ」を押すと、並びの順番が入れ替わる', () => {
    const { container, render } = setup()
    const [{ list }] = render(fieldsOf('images: ["/image/a.webp", "/image/b.webp", "/image/c.webp"]'), () => images)
    click(findAll(container, 'frontmatter-field-item-forward')[2])
    assert.deepStrictEqual(valuesOf(container), ['/image/a.webp', '/image/c.webp', '/image/b.webp'])
    click(findAll(container, 'frontmatter-field-item-backward')[0])
    assert.deepStrictEqual(list.values(), ['/image/c.webp', '/image/a.webp', '/image/b.webp'])
  })
  it('先頭の「前へ」と末尾の「後ろへ」は押せない', () => {
    const { container, render } = setup()
    render(fieldsOf('images: ["/image/a.webp", "/image/b.webp"]'), () => images)
    assert.deepStrictEqual(findAll(container, 'frontmatter-field-item-forward').map(button => button.disabled), [true, false])
    assert.deepStrictEqual(findAll(container, 'frontmatter-field-item-backward').map(button => button.disabled), [false, true])
  })
  it('順番を入れ替えたあとも、動かした値の同じ向きのボタンにフォーカスがあり、続けて動かせる', () => {
    const { container, render } = setup()
    render(fieldsOf('images: ["/image/a.webp", "/image/b.webp", "/image/c.webp"]'), () => images)
    click(findAll(container, 'frontmatter-field-item-forward')[2])
    const forwards = findAll(container, 'frontmatter-field-item-forward')
    assert.deepStrictEqual(forwards.map(button => button.focused), [false, true, false])
    click(forwards[1])
    assert.deepStrictEqual(valuesOf(container), ['/image/c.webp', '/image/a.webp', '/image/b.webp'])
  })
  it('端まで動かして同じ向きに押せなくなったら、逆向きのボタンにフォーカスを置く', () => {
    const { container, render } = setup()
    render(fieldsOf('images: ["/image/a.webp", "/image/b.webp"]'), () => images)
    click(findAll(container, 'frontmatter-field-item-forward')[1])
    assert.strictEqual(findAll(container, 'frontmatter-field-item-forward')[0].focused, false)
    assert.strictEqual(findAll(container, 'frontmatter-field-item-backward')[0].focused, true)
  })
  it('値を外したあとは、足す欄にフォーカスを置く', () => {
    const { container, render } = setup()
    const [{ addInput }] = render(fieldsOf('images: ["/image/a.webp", "/image/b.webp"]'), () => images)
    click(findAll(container, 'frontmatter-field-item-remove')[0])
    assert.strictEqual(addInput.focused, true)
  })
  it('足したときは、フォーカスを動かさない（足す欄で打ち続けられる）', () => {
    const { container, render } = setup()
    const [{ list, addInput }] = render(fieldsOf('images: ["/image/a.webp"]'), () => images)
    list.add('/image/b.webp')
    assert.strictEqual(addInput.focused, false)
    assert.ok(findAll(container, 'frontmatter-field-button').every(button => !button.focused))
  })
  it('足す欄に打って改行すると、その値が並びの最後に足され、画面の送信（公開）は起こさない', () => {
    const { container, render } = setup()
    const [{ list, addInput }] = render(fieldsOf('images: ["/image/a.webp"]'), () => images)
    addInput.value = '/image/b.webp'
    const event = keydown('Enter')
    Object.defineProperty(event, 'target', { value: addInput })
    container.dispatchEvent(event)
    assert.strictEqual(event.defaultPrevented, true)
    assert.deepStrictEqual(list.values(), ['/image/a.webp', '/image/b.webp'])
    assert.deepStrictEqual(valuesOf(container), ['/image/a.webp', '/image/b.webp'])
  })
  it('補完などが先に引き受けた改行、変換を確定する改行では、足さない', () => {
    const { container, render } = setup()
    const [{ list, addInput }] = render(fieldsOf('images: []'), () => images)
    addInput.value = 'sun'
    for (const event of [keydown('Enter'), keydown('Enter', { isComposing: true })]) {
      if (!event.isComposing) event.preventDefault()
      Object.defineProperty(event, 'target', { value: addInput })
      container.dispatchEvent(event)
    }
    assert.deepStrictEqual(list.values(), [])
  })
  it('「足す」を押しても、足す欄の値が並びに足される', () => {
    const { container, render } = setup()
    const [{ list, addInput }] = render(fieldsOf('tags:'), () => strings)
    addInput.value = '絵画'
    click(findAll(container, 'frontmatter-field-add-button')[0])
    assert.deepStrictEqual(list.values(), ['絵画'])
  })
  it('外すボタンは「-」、足すボタンは「+」で出し、何をするボタンかは読み上げ用の名前で伝える', () => {
    const { container, render } = setup()
    render(fieldsOf('images: ["/image/a.webp"]'), () => images)
    const remove = findAll(container, 'frontmatter-field-item-remove')[0]
    const add = findAll(container, 'frontmatter-field-add-button')[0]
    assert.deepStrictEqual([remove.textContent, remove.getAttribute('aria-label')], ['-', '外す'])
    assert.deepStrictEqual([add.textContent, add.getAttribute('aria-label')], ['+', '足す'])
  })
  it('並びの中のボタンは、どれも画面の送信（公開）を起こさない種類のボタンになっている', () => {
    const { container, render } = setup()
    render(fieldsOf('images: ["/image/a.webp"]'), () => images)
    const buttons = findAll(container, 'frontmatter-field-button')
    assert.strictEqual(buttons.length, 4)
    assert.ok(buttons.every(button => button.type === 'button'))
  })
})

describe('フォーム描画器は、並びとして読めない値を、型の指定が無い項目と同じ欄で出すことができる', () => {
  it('値が1つだけ書かれた項目は、書いてあるとおりの文字の入った1行の入力欄になる', () => {
    const { container, render } = setup()
    const [entry] = render(fieldsOf('images: /image/a.webp'), () => images)
    assert.strictEqual(entry.input.value, '/image/a.webp')
    assert.strictEqual(entry.list, undefined)
    assert.strictEqual(partsOf(container.children[0]).value.tag, 'input')
  })
  it('文字列でない値の並ぶリストは、見えるが書き換えられない欄になる', () => {
    const { container, render } = setup()
    const entries = render(fieldsOf('images:\n  - 1\n  - 2'), () => images)
    assert.deepStrictEqual(entries, [])
    assert.strictEqual(partsOf(container.children[0]).value.readOnly, true)
  })
})
