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

const plain = { type: 'string', multiple: false, default: '', options: [], problems: [] }
const image = { type: 'image', multiple: false, default: '', options: [], problems: [] }
const images = { type: 'image', multiple: true, default: '', options: [], problems: [] }
const strings = { type: 'string', multiple: true, default: '', options: [], problems: [] }
/** 型だけを指定した、値が1つの項目の定義 */
const typed = (type) => ({ type, multiple: false, default: '', options: [], problems: [] })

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
  it('数字の型の項目は、数字用の欄になる', () => {
    const { container, render } = setup()
    render(fieldsOf('published_year: 2020'), () => typed('number'))
    const { value } = partsOf(container.children[0])
    assert.strictEqual(value.type, 'number')
    assert.strictEqual(value.value, '2020')
  })
  it('日付の型の項目は、日付用の欄になる', () => {
    const { container, render } = setup()
    render(fieldsOf('published: 2024-01-15'), () => typed('date'))
    const { value } = partsOf(container.children[0])
    assert.strictEqual(value.type, 'date')
    assert.strictEqual(value.value, '2024-01-15')
  })
  it('真偽の型の項目は、チェックボックスになる（true ならチェックあり、false と空はチェックなし）', () => {
    const { container, render } = setup()
    render(fieldsOf('stock: true\nsold: false\nsigned:'), () => typed('boolean'))
    const boxes = container.children.map(row => partsOf(row).value)
    assert.deepStrictEqual(boxes.map(box => box.type), ['checkbox', 'checkbox', 'checkbox'])
    assert.deepStrictEqual(boxes.map(box => box.checked), [true, false, false])
  })
  it('欄を書き換えると、ファイルに書く文字を使い手に知らせる', () => {
    const { render } = setup()
    const entries = render(fieldsOf('title: 旅\npublished_year: 2020\nstock: true'),
      (name) => ({ title: plain, published_year: typed('number'), stock: typed('boolean') })[name])
    const told = []
    entries.forEach(entry => entry.onChange(value => told.push([entry.name, value])))
    entries[0].input.value = '"旅 2"'
    entries[0].input.dispatchEvent(new Event('input'))
    entries[1].input.value = '2021'
    entries[1].input.dispatchEvent(new Event('input'))
    entries[2].input.checked = false
    entries[2].input.dispatchEvent(new Event('change'))
    assert.deepStrictEqual(told, [['title', '"旅 2"'], ['published_year', '2021'], ['stock', 'false']])
  })
  it('値の並びの書き換えも、同じ形で使い手に知らせる', () => {
    const { render } = setup()
    const [entry] = render(fieldsOf('tags: ["絵画", "版画"]'), () => strings)
    const told = []
    entry.onChange(value => told.push(value))
    entry.list.remove(0)
    assert.deepStrictEqual(told, [['版画']])
  })
  it('数字用の欄は、小数も正しい入力として受け付ける（小数が入っていても、画面の送信を止めない）', () => {
    const { container, render } = setup()
    render(fieldsOf('price: 1.5'), () => typed('number'))
    assert.strictEqual(partsOf(container.children[0]).value.getAttribute('step'), 'any')
  })
  it('打ちかけで、欄がまだ値として読めていないあいだは、使い手に知らせない', () => {
    const { render } = setup()
    const [entry] = render(fieldsOf('published_year: 2020'), () => typed('number'))
    const told = []
    entry.onChange(value => told.push(value))
    // 数字用の欄に「-」だけを打った状態（欄の値は空で、打ちかけの印が立つ）
    Object.assign(entry.input, { value: '', validity: { badInput: true } })
    entry.input.dispatchEvent(new Event('input'))
    Object.assign(entry.input, { value: '-5', validity: { badInput: false } })
    entry.input.dispatchEvent(new Event('input'))
    assert.deepStrictEqual(told, ['-5'])
  })
  it('数字を並べる項目は、並んだ数字を1つずつ出し、足した値を数字として使い手に知らせる', () => {
    const { container, render } = setup()
    const [entry] = render(fieldsOf('years: [2020, 2021]'), () => ({ ...typed('number'), multiple: true }))
    assert.deepStrictEqual(findAll(container, 'frontmatter-field-item-value').map(el => el.textContent), ['2020', '2021'])
    const told = []
    entry.onChange(value => told.push(value))
    entry.addInput.value = '2022'
    click(findAll(container, 'frontmatter-field-add-button')[0])
    assert.deepStrictEqual(told, [[2020, 2021, 2022]])
  })
  it('数字を並べる項目の足す欄で、サイトを作る側が数字として読めない書き方（.5）を打っても、読める書き方に直して足す', () => {
    const { container, render } = setup()
    const [entry] = render(fieldsOf('rates: [1]'), () => ({ ...typed('number'), multiple: true }))
    const told = []
    entry.onChange(value => told.push(value))
    entry.addInput.value = '.5'
    click(findAll(container, 'frontmatter-field-add-button')[0])
    assert.deepStrictEqual(told, [[1, 0.5]])
    assert.strictEqual(entry.addInput.value, '')
  })
  it('足す欄の文字が、その型の値として読めないときは、足さない', () => {
    const { container, render } = setup()
    const [entry] = render(fieldsOf('days: ["2024-01-15"]'), () => ({ ...typed('date'), multiple: true }))
    entry.addInput.value = '2024/03/18'
    click(findAll(container, 'frontmatter-field-add-button')[0])
    assert.deepStrictEqual(entry.list.values(), ['2024-01-15'])
  })
  it('並んでいる値が項目の型に合わないときは、値の並びとしては出さない', () => {
    const { render } = setup()
    // 数字の項目に文字が並んでいる／文字列の項目に数字が並んでいる
    const [years] = render(fieldsOf('years: ["2020"]'), () => ({ ...typed('number'), multiple: true }))
    const [tags] = render(fieldsOf('tags: [1, 2]'), () => strings)
    assert.strictEqual(years.list, undefined)
    assert.strictEqual(tags.list, undefined)
    assert.strictEqual(tags.input.value, '[1, 2]')
  })
  it('値を並べる数字・日付の項目では、足す欄がその型の欄になる', () => {
    const { render } = setup()
    const [years] = render(fieldsOf('years: [2020]'), () => ({ ...typed('number'), multiple: true }))
    const [days] = render(fieldsOf('days: ["2024-01-15"]'), () => ({ ...typed('date'), multiple: true }))
    assert.strictEqual(years.addInput.type, 'number')
    assert.strictEqual(days.addInput.type, 'date')
  })
  it('補完の働く型の欄には、働く補完対象を添えて返す（値の並びでは足す欄に添え、決めた候補を並びに足す）', () => {
    const { render } = setup()
    const [title, cover] = render(fields, (name) => name === 'cover' ? image : plain)
    assert.strictEqual(title.completion, null)
    assert.strictEqual(cover.completion.target, 'image')
    assert.strictEqual(cover.completion.input, cover.input)
    const [list] = render(fieldsOf('images: ["/image/a.webp"]'), () => images)
    assert.strictEqual(list.completion.input, list.addInput)
    list.addInput.value = '/image/b.webp'
    list.completion.onPicked()
    assert.deepStrictEqual(list.list.values(), ['/image/a.webp', '/image/b.webp'])
  })
})

describe('フォーム描画器は、その型として読めない値を、型の指定が無い項目と同じ欄で出すことができる', () => {
  const unreadable = 'published: 2024/03/18 00:00\npublished_year: 二千年\nstock: yes'
  const definitionOf = (name) => ({ published: typed('date'), published_year: typed('number'), stock: typed('boolean') })[name]
  it('日付・数字・真偽として読めない値は、書いてあるとおりの文字の入った1行の入力欄になる', () => {
    const { container, render } = setup()
    render(fieldsOf(unreadable), definitionOf)
    const values = container.children.map(row => partsOf(row).value)
    assert.deepStrictEqual(values.map(value => value.type), ['text', 'text', 'text'])
    assert.deepStrictEqual(values.map(value => value.value), ['2024/03/18 00:00', '二千年', 'yes'])
  })
  it('その型として読めないので文字のまま出していることを、欄に添えて示す', () => {
    const { container, render } = setup()
    render(fieldsOf(unreadable), definitionOf)
    const notes = container.children.map(row => findAll(row, 'frontmatter-field-note').map(note => note.textContent))
    assert.deepStrictEqual(notes.map(list => list.length), [1, 1, 1])
    assert.match(notes[0][0], /date/)
  })
  it('書き換えると、打った文字をそのまま使い手に知らせる', () => {
    const { render } = setup()
    const [entry] = render(fieldsOf(unreadable), definitionOf)
    const told = []
    entry.onChange(value => told.push(value))
    entry.input.value = '2024/03/19 00:00'
    entry.input.dispatchEvent(new Event('input'))
    assert.deepStrictEqual(told, ['2024/03/19 00:00'])
  })
  it('注記を添えた欄の読み上げ用の名前は、項目の名前だけにする', () => {
    const { container, render } = setup()
    render(fieldsOf(unreadable), definitionOf)
    assert.strictEqual(partsOf(container.children[0]).value.getAttribute('aria-label'), 'published')
  })
  it('注記を押しても、欄は反応しない（チェックが切り替わったりしない）', () => {
    const { container, render } = setup()
    render(fieldsOf('stock: true'), () => ({ ...typed('boolean'), problems: ['読めない書き方'] }))
    const [note] = findAll(container, 'frontmatter-field-problem')
    const event = new Event('click', { bubbles: true, cancelable: true })
    note.dispatchEvent(event)
    assert.strictEqual(event.defaultPrevented, true)
  })
  it('その型として読める値には、何も添えない', () => {
    const { container, render } = setup()
    render(fieldsOf('published: 2024-01-15'), () => typed('date'))
    assert.strictEqual(findAll(container, 'frontmatter-field-note').length, 0)
  })
})

describe('フォーム描画器は、定義の読めない書き方を、その項目の欄に添えて示すことができる', () => {
  const broken = { ...plain, problems: ['知らない型 "datee" が書かれています'] }
  it('値が1つの項目の欄に、読めない書き方を添える', () => {
    const { container, render } = setup()
    render(fields.slice(0, 2), (name) => name === 'cover' ? broken : plain)
    assert.strictEqual(findAll(container.children[0], 'frontmatter-field-problem').length, 0)
    assert.deepStrictEqual(findAll(container.children[1], 'frontmatter-field-problem').map(note => note.textContent),
      ['設定: 知らない型 "datee" が書かれています'])
  })
  it('値が複数ある項目の欄、書き換えられない欄にも添える', () => {
    const { container, render } = setup()
    render(fieldsOf('tags: ["絵画"]'), () => ({ ...strings, problems: ['読めない書き方'] }))
    assert.strictEqual(findAll(container, 'frontmatter-field-problem').length, 1)
    render(fields.slice(2), () => broken)
    assert.strictEqual(findAll(container, 'frontmatter-field-problem').length, 1)
  })
  it('読めない書き方がいくつもあれば、すべて添える', () => {
    const { container, render } = setup()
    render(fields.slice(0, 1), () => ({ ...plain, problems: ['ひとつめ', 'ふたつめ'] }))
    assert.strictEqual(findAll(container, 'frontmatter-field-problem').length, 2)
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

describe('フォーム描画器は、画像の型の項目の欄を、画像をドロップできる場所として差し出すことができる', () => {
  it('値が1つの画像の項目は、欄の行がドロップできる場所になり、入れたパスで欄の中身が置き換わる', () => {
    const { container, render } = setup()
    const entries = render(fields, (name) => name === 'cover' ? image : plain)
    const { drop, onChange } = entries[1]
    const changed = []
    onChange(value => changed.push(value))
    assert.strictEqual(drop.area, container.children[1])
    assert.strictEqual(drop.multiple, false)
    drop.put('/image/post/new.webp')
    assert.strictEqual(entries[1].input.value, '/image/post/new.webp')
    assert.deepStrictEqual(changed, ['/image/post/new.webp'])
    assert.strictEqual(findAll(container.children[1], 'frontmatter-field-thumb')[0].src, '/image/post/new.webp')
  })
  it('画像を並べる項目は、欄の行がドロップできる場所になり、入れたパスが並びの末尾に足される', () => {
    const { container, render } = setup()
    const [{ drop, list, onChange }] = render(fieldsOf('images: ["/image/a.webp"]'), () => images)
    const changed = []
    onChange(value => changed.push(value))
    assert.strictEqual(drop.area, container.children[0])
    assert.strictEqual(drop.multiple, true)
    drop.put('/image/b.webp')
    assert.deepStrictEqual(list.values(), ['/image/a.webp', '/image/b.webp'])
    assert.deepStrictEqual(changed, [['/image/a.webp', '/image/b.webp']])
  })
  it('画像の型でない項目の欄は、ドロップできる場所にならない', () => {
    const { render } = setup()
    const entries = render(fieldsOf('title: 本\ntags: ["a"]'), (name) => name === 'tags' ? strings : plain)
    assert.deepStrictEqual(entries.map(({ drop }) => drop), [null, null])
  })
  it('画像を並べる項目でも、並びとして読めない値を出しているあいだは、ドロップできる場所にならない（値を置き換えない）', () => {
    const { render } = setup()
    const [{ drop }] = render(fieldsOf('images: /image/a.webp, /image/b.webp'), () => images)
    assert.strictEqual(drop, null)
  })
  it('ドロップで入ったパスは、打鍵を装わずに知らせる（欄に、打鍵の知らせは起きない）', () => {
    const { render } = setup()
    const entries = render(fields, (name) => name === 'cover' ? image : plain)
    let typed = false
    entries[1].input.addEventListener('input', () => { typed = true })
    entries[1].drop.put('/image/post/new.webp')
    assert.strictEqual(typed, false)
  })
  it('ドロップについての知らせを、その項目の欄に添えて出し、空の知らせで消す', () => {
    const { container, render } = setup()
    const [{ drop }] = render(fieldsOf('images: ["/image/a.webp"]'), () => images)
    const noteOf = () => findAll(container.children[0], 'frontmatter-field-drop-note')[0]
    assert.strictEqual(noteOf().hidden, true)
    drop.note('追加できませんでした')
    assert.strictEqual(noteOf().textContent, '追加できませんでした')
    assert.strictEqual(noteOf().hidden, false)
    drop.note('')
    assert.strictEqual(noteOf().hidden, true)
  })
})

describe('フォーム描画器は、カテゴリーの型の項目を、階層をつないだ1行の欄として出すことができる', () => {
  const category = typed('category')
  it('1行の配列でもリストでも、階層をつないだ文字の入った1行の欄で出す', () => {
    const { container, render } = setup()
    render(fieldsOf('category: ["Book", "Art", "Painting"]'), () => category)
    assert.strictEqual(partsOf(container.children[0]).value.type, 'text')
    assert.strictEqual(partsOf(container.children[0]).value.value, 'Book > Art > Painting')
    render(fieldsOf('category:\n  - Book\n  - Art'), () => category)
    assert.strictEqual(partsOf(container.children[0]).value.value, 'Book > Art')
  })
  it('値の無い項目は、空の欄で出す', () => {
    const { container, render } = setup()
    render(fieldsOf('category:'), () => category)
    assert.strictEqual(partsOf(container.children[0]).value.value, '')
    assert.strictEqual(findAll(container, 'frontmatter-field-note').length, 0)
  })
  it('書き換えると、階層の並びを使い手に知らせる（値が無かったら1行の配列で書くもの）', () => {
    const { render } = setup()
    const [entry] = render(fieldsOf('category: ["Book", "Art", "Painting"]'), () => category)
    const heard = []
    entry.onChange(value => heard.push(value))
    entry.input.value = 'Book > Art > Sculpture'
    entry.input.dispatchEvent(new Event('input', { bubbles: true }))
    assert.deepStrictEqual(heard, [{ values: ['Book', 'Art', 'Sculpture'], emptyStyle: 'inline' }])
  })
  it('数字で書いてある名前も、階層の名前として出す（サイトを作る側と同じ読み方）', () => {
    const { container, render } = setup()
    render(fieldsOf('category: ["Art", 2024]'), () => category)
    assert.strictEqual(partsOf(container.children[0]).value.value, 'Art > 2024')
    assert.strictEqual(findAll(container, 'frontmatter-field-note').length, 0)
  })
  it('値の無い項目の欄に打つと、打ったところまでの階層の並びを知らせる', () => {
    const { render } = setup()
    const [entry] = render(fieldsOf('category:'), () => category)
    const heard = []
    entry.onChange(value => heard.push(value.values))
    for (const text of ['Book', 'Book > ', 'Book > Art']) {
      entry.input.value = text
      entry.input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    assert.deepStrictEqual(heard, [['Book'], ['Book'], ['Book', 'Art']])
  })
  it('欄で、カテゴリーの補完対象が働くようにする', () => {
    const { render } = setup()
    const [entry] = render(fieldsOf('category: ["Book"]'), () => category)
    assert.strictEqual(entry.completion.input, entry.input)
    assert.strictEqual(entry.completion.target, 'category')
    assert.strictEqual(entry.drop, null)
  })
  it('階層の並びとして読めない値は、書いてあるとおりの文字の欄で出し、その旨を添える', () => {
    const { container, render } = setup()
    const entries = render(fieldsOf('a: Book\nb: ["A > B", "C"]\nc: ["Art", ""]'), () => category)
    assert.deepStrictEqual(container.children.map(row => partsOf(row).value.value), ['Book', '["A > B", "C"]', '["Art", ""]'])
    assert.deepStrictEqual(container.children.map(row => findAll(row, 'frontmatter-field-note').length), [1, 1, 1])
    assert.deepStrictEqual(entries.map(entry => entry.completion), [null, null, null])
  })
})

/** 選択の型の項目の定義 */
const selectOf = (options, multiple = false) => ({ type: 'select', multiple, default: '', options, problems: [] })
const templateOptions = ['default.html', 'index.html']
/** 選ぶ欄に並んでいる値 */
const optionValuesOf = (selectEl) => selectEl.children.map(option => option.value)
/** 選ぶ欄で、値を選ぶ */
const chooseOption = (selectEl, value) => {
  selectEl.value = value
  selectEl.dispatchEvent(new Event('change', { bubbles: true }))
}

describe('フォーム描画器は、選択の型の項目を、選択肢から選ぶ欄として出すことができる', () => {
  it('選択肢を、定義に書かれた順に並べた欄になり、書いてある値が選ばれている', () => {
    const { container, render } = setup()
    render(fieldsOf('template: index.html'), () => selectOf(templateOptions))
    const { value } = partsOf(container.children[0])
    assert.strictEqual(value.tag, 'select')
    assert.strictEqual(value.dataset.fieldType, 'select')
    assert.deepStrictEqual(optionValuesOf(value).filter(v => v !== ''), templateOptions)
    assert.strictEqual(value.value, 'index.html')
  })
  it('引用符つきで書いてある値も、同じ選択肢が選ばれている', () => {
    const { container, render } = setup()
    render(fieldsOf('template: "index.html"'), () => selectOf(templateOptions))
    assert.strictEqual(partsOf(container.children[0]).value.value, 'index.html')
  })
  it('数字で書いてある値も、同じ文字の選択肢が選ばれている', () => {
    const { container, render } = setup()
    render(fieldsOf('columns: 2'), () => selectOf(['1', '2', '3']))
    assert.strictEqual(partsOf(container.children[0]).value.value, '2')
  })
  it('選ぶと、選んだ値を使い手に知らせる', () => {
    const { render } = setup()
    const [entry] = render(fieldsOf('template: index.html'), () => selectOf(templateOptions))
    const told = []
    entry.onChange(value => told.push(value))
    chooseOption(entry.input, 'default.html')
    assert.deepStrictEqual(told, ['default.html'])
  })
  it('欄の読み上げ用の名前は、項目の名前だけにする（選択肢の文字を混ぜない）', () => {
    const { container, render } = setup()
    render(fieldsOf('template: index.html'), () => selectOf(templateOptions))
    assert.strictEqual(partsOf(container.children[0]).value.getAttribute('aria-label'), 'template')
  })
  it('補完は働かない', () => {
    const { render } = setup()
    const [entry] = render(fieldsOf('template: index.html'), () => selectOf(templateOptions))
    assert.strictEqual(entry.completion, null)
  })
})

describe('フォーム描画器は、空の選択肢が無い項目を、値が無いときだけ、何も選んでいない欄として出すことができる', () => {
  it('空の選択肢が無い定義で、値の無い項目は、何も選んでいない状態で出る', () => {
    const { container, render } = setup()
    render(fieldsOf('template:'), () => selectOf(templateOptions))
    const { value } = partsOf(container.children[0])
    assert.strictEqual(value.tag, 'select')
    assert.deepStrictEqual(optionValuesOf(value), ['', ...templateOptions])
    assert.strictEqual(value.value, '')
  })
  it('何も選んでいないことを表す選択肢は、選びなおせない（一度選ぶと空には戻せない）', () => {
    const { container, render } = setup()
    render(fieldsOf('template:'), () => selectOf(templateOptions))
    const [unchosen, ...rest] = partsOf(container.children[0]).value.children
    assert.strictEqual(unchosen.disabled, true)
    assert.ok(rest.every(option => !option.disabled))
  })
  it('出しただけでは、使い手に何も知らせない（ファイルを書き換えない）', () => {
    const { render } = setup()
    const [entry] = render(fieldsOf('template:'), () => selectOf(templateOptions))
    const told = []
    entry.onChange(value => told.push(value))
    assert.deepStrictEqual(told, [])
  })
  it('空の選択肢が無い定義で、値のある項目には、空の選択肢を出さない', () => {
    const { container, render } = setup()
    render(fieldsOf('template: index.html'), () => selectOf(templateOptions))
    assert.deepStrictEqual(optionValuesOf(partsOf(container.children[0]).value), templateOptions)
  })
  it('空の選択肢がある定義では、空を、書かれた位置の選択肢として出し、選べる', () => {
    const { container, render } = setup()
    const [entry] = render(fieldsOf('template: index.html'), () => selectOf(['', ...templateOptions]))
    const { value } = partsOf(container.children[0])
    assert.deepStrictEqual(optionValuesOf(value), ['', ...templateOptions])
    assert.ok(value.children.every(option => !option.disabled))
    const told = []
    entry.onChange(v => told.push(v))
    chooseOption(entry.input, '')
    assert.deepStrictEqual(told, [''])
  })
  it('空の選択肢がある定義で、値の無い項目は、空の選択肢が選ばれた状態で出る（選択肢は増えない）', () => {
    const { container, render } = setup()
    render(fieldsOf('template:'), () => selectOf([...templateOptions, '']))
    const { value } = partsOf(container.children[0])
    assert.deepStrictEqual(optionValuesOf(value), [...templateOptions, ''])
    assert.strictEqual(value.value, '')
    assert.deepStrictEqual(findAll(container, 'frontmatter-field-note'), [])
  })
})

describe('フォーム描画器は、選択肢に無い値が書かれた項目を、選ぶ欄のまま、書いてある値を選択肢に添えて出すことができる', () => {
  it('選択肢に無い値でも選ぶ欄で出し、書いてある値を先頭の選択肢に足して、それが選ばれている', () => {
    const { container, render } = setup()
    render(fieldsOf('template: old.html'), () => selectOf(templateOptions))
    const { value } = partsOf(container.children[0])
    assert.strictEqual(value.tag, 'select')
    assert.deepStrictEqual(optionValuesOf(value), ['old.html', ...templateOptions])
    assert.strictEqual(value.value, 'old.html')
  })
  it('足した選択肢は、選択肢に無い値と分かる見出しになる', () => {
    const { container, render } = setup()
    render(fieldsOf('template: old.html'), () => selectOf(templateOptions))
    const [added, ...defined] = partsOf(container.children[0]).value.children
    assert.match(added.textContent, /old\.html/)
    assert.match(added.textContent, /選択肢に無い/)
    assert.deepStrictEqual(defined.map(option => option.textContent), templateOptions)
  })
  it('選択肢に無い値であることを、欄に添えて示す', () => {
    const { container, render } = setup()
    render(fieldsOf('template: old.html'), () => selectOf(templateOptions))
    const notes = findAll(container, 'frontmatter-field-note').map(note => note.textContent)
    assert.strictEqual(notes.length, 1)
    assert.match(notes[0], /選択肢に無い/)
  })
  it('出しただけでは、使い手に何も知らせない（ファイルを書き換えない）', () => {
    const { render } = setup()
    const [entry] = render(fieldsOf('template: old.html'), () => selectOf(templateOptions))
    const told = []
    entry.onChange(value => told.push(value))
    assert.deepStrictEqual(told, [])
  })
  it('定義の値へ選びなおすと、選択肢に無い値であることの注記を隠す（もとの値に戻すと、また見せる）', () => {
    const { container, render } = setup()
    const [entry] = render(fieldsOf('template: old.html'), () => selectOf(templateOptions))
    const [note] = findAll(container, 'frontmatter-field-note')
    chooseOption(entry.input, 'default.html')
    assert.strictEqual(note.hidden, true)
    chooseOption(entry.input, 'old.html')
    assert.strictEqual(note.hidden, false)
  })
  it('定義の値へ選びなおすと、選んだ値を使い手に知らせる', () => {
    const { render } = setup()
    const [entry] = render(fieldsOf('template: old.html'), () => selectOf(templateOptions))
    const told = []
    entry.onChange(value => told.push(value))
    chooseOption(entry.input, 'default.html')
    assert.deepStrictEqual(told, ['default.html'])
  })
})

describe('フォーム描画器は、選択の型で値が複数ある項目で、足す値を選択肢から選ばせることができる', () => {
  const colors = ['red', 'green', 'blue']
  const valuesOf = (container) => findAll(container, 'frontmatter-field-item-value').map(el => el.textContent)
  it('書いてある値を1つずつ並べ、足す欄は選択肢から選ぶ欄になる', () => {
    const { container, render } = setup()
    const [entry] = render(fieldsOf('colors: ["red"]'), () => selectOf(colors, true))
    assert.deepStrictEqual(valuesOf(container), ['red'])
    assert.strictEqual(entry.addInput.tag, 'select')
    assert.deepStrictEqual(optionValuesOf(entry.addInput).filter(v => v !== ''), colors)
    assert.strictEqual(entry.addInput.value, '')
  })
  it('選んで足すと、並びの最後に足され、足す欄は何も選んでいない形に戻る', () => {
    const { container, render } = setup()
    const [entry] = render(fieldsOf('colors: ["red"]'), () => selectOf(colors, true))
    const told = []
    entry.onChange(value => told.push(value))
    entry.addInput.value = 'blue'
    click(findAll(container, 'frontmatter-field-add-button')[0])
    assert.deepStrictEqual(told, [['red', 'blue']])
    assert.deepStrictEqual(valuesOf(container), ['red', 'blue'])
    assert.strictEqual(entry.addInput.value, '')
  })
  it('空の選択肢がある定義でも、足す欄は、何も選んでいない形から始まり、空は足す値にならない', () => {
    const { render } = setup()
    const [entry] = render(fieldsOf('colors: ["red"]'), () => selectOf(['', ...colors], true))
    assert.deepStrictEqual(optionValuesOf(entry.addInput), ['', ...colors])
    assert.strictEqual(entry.addInput.value, '')
  })
  it('何も選ばずに足しても、並びは変わらない', () => {
    const { container, render } = setup()
    const [entry] = render(fieldsOf('colors: ["red"]'), () => selectOf(colors, true))
    click(findAll(container, 'frontmatter-field-add-button')[0])
    assert.deepStrictEqual(entry.list.values(), ['red'])
  })
  it('数字で並んでいる値も、1つずつ並べる', () => {
    const { container, render } = setup()
    const [entry] = render(fieldsOf('cols: [1, 2]'), () => selectOf(['1', '2', '3'], true))
    assert.deepStrictEqual(valuesOf(container), ['1', '2'])
    assert.strictEqual(entry.addInput.tag, 'select')
  })
  it('選択肢に無い値が並んでいても、書いてあるとおりに並べる（外すまで残る）', () => {
    const { container, render } = setup()
    render(fieldsOf('colors: ["red", "purple"]'), () => selectOf(colors, true))
    assert.deepStrictEqual(valuesOf(container), ['red', 'purple'])
  })
})
