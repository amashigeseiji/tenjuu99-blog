import { readValueList, readScalar } from './frontmatterFieldSplitter.js'
import { createValueListEditor } from './valueListEditor.js'
import { isComposingKeydown } from './bodyTextInput.js'
import { isImagePath } from './imagePathDetector.js'

/**
 * @typedef {import('./frontmatterFieldSplitter.js').FrontmatterField} FrontmatterField
 * @typedef {import('./fieldDefinitionReader.js').FieldDefinition} FieldDefinition
 */

/**
 * 書き換えられる欄ひとつ。index が項目の位置（書き換えの宛先）、definition がその項目の #項目の定義 。
 * 値が1つの項目では input が値の欄。 #値が複数ある項目 では list が値の並び、addInput が足す欄。
 * @typedef {{ index: number, name: string, definition: FieldDefinition, input: HTMLInputElement }
 *         | { index: number, name: string, definition: FieldDefinition,
 *             list: ReturnType<typeof createValueListEditor>, addInput: HTMLInputElement }} FieldEntry
 */

const MULTILINE_NOTE = '複数行の値は、テキストエリアモードで書き換えられます'

/**
 * 欄に書いてある文字から、添えて見せる画像の宛先を読む（引用符つきで書かれていれば外す）。
 * サイトの中の画像のパスの形（ #画像パス判定器 ）をしていないものは、見せない。
 * @param {string} raw 欄に入っている文字
 * @returns {string} 画像の宛先。画像のパスとして読めなければ空
 */
const imageSrcOf = (raw) => {
  const value = readScalar(raw.trim())
  return isImagePath(value) ? value : ''
}

/**
 * @vocab フォーム描画器
 * @test tests/editor/frontmatterFormRenderer.test.js
 * 項目の並びを、ひとつずつ名前と値の欄として並べ、 #フロントマターフォーム を形にする。
 * 欄の形は、項目ごとの #項目の定義 で決まる。
 * - 型の指定が無い項目は、書いてあるとおりの文字の入った1行の入力欄。複数行にわたる値は、見えるが書き換えられない形で出す
 * - 画像の型（ #項目の型 ）の値には、その画像の見た目を添える
 * - #値が複数ある項目 は、値1つずつの行（外す・前へ・後ろへ）の並びと、足す欄として出す。
 *   並びの書き換えは #値の並び編集器 に任せ、書き換わるたびに並びを出しなおす。
 *   出しなおしたあとも、動かした値のボタン（外したあとは足す欄）にフォーカスを置き、キーボードで続けて操作できるようにする。
 *   並びとして読めない値は、型の指定が無い項目と同じ欄で出す
 * 欄は記事の公開を送信する画面の中にあるので、欄での改行の打鍵が送信を起こさないようにする
 * （補完など、改行を先に引き受ける装置があれば、そちらが済んだあとに止める）。
 * 足す欄での改行は、ほかの装置が引き受けていなければ、欄の値を並びに足す。
 * @param {{ container: HTMLElement, doc?: Document }} deps
 * @returns {(fields: FrontmatterField[], definitionOf: (name: string) => FieldDefinition) => FieldEntry[]}
 *   項目を並べなおし、書き換えられる欄を返す
 */
export function createFrontmatterFormRenderer({ container, doc = document }) {
  /** @type {WeakMap<object, ReturnType<typeof createValueListEditor>>} 足す欄と、その値の並び */
  const listOfAddInput = new WeakMap()

  container.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.target?.dataset?.fieldName === undefined || e.target.readOnly) return
    if (!e.defaultPrevented && !isComposingKeydown(e)) listOfAddInput.get(e.target)?.commit()
    e.preventDefault()
  })

  /** クラス名つきの要素を作る */
  const create = (tag, className) => {
    const el = doc.createElement(tag)
    el.className = className
    return el
  }

  /** 項目の名前の表示を作る */
  const createName = (field) => {
    const name = create('span', 'frontmatter-field-name')
    name.textContent = field.name
    return name
  }

  /** 画像の見た目を作る。宛先が空のあいだは見せない */
  const createThumb = (src) => {
    const thumb = create('img', 'frontmatter-field-thumb')
    thumb.alt = ''
    thumb.loading = 'lazy'
    const show = (next) => {
      thumb.src = next
      thumb.hidden = next === ''
    }
    show(src)
    return { thumb, show }
  }

  /** 値の欄（1行の入力欄）を作る */
  const createInput = (field, definition, value) => {
    const input = create('input', 'frontmatter-field-value')
    input.type = 'text'
    input.autocomplete = 'off'
    input.value = value
    input.dataset.fieldName = field.name
    input.dataset.fieldType = definition.type
    return input
  }

  /** 項目の名前を添えた、値が1つの欄の行を作る */
  const createRow = (field, valueEl, ...extras) => {
    const row = create('label', 'frontmatter-field')
    row.append(createName(field), valueEl, ...extras)
    return row
  }

  /** 複数行にわたる値を、見えるが書き換えられない形で出す */
  const createReadOnlyRow = (field) => {
    const view = create('textarea', 'frontmatter-field-value')
    view.readOnly = true
    view.rows = field.lines.length
    view.value = field.value.replace(/^\n/, '')
    view.dataset.fieldName = field.name
    const note = create('span', 'frontmatter-field-note')
    note.textContent = MULTILINE_NOTE
    return createRow(field, view, note)
  }

  /** 値が1つの項目の欄を作る。画像の型なら、画像の見た目を添える */
  const createSingleRow = (field, definition) => {
    const input = createInput(field, definition, field.value)
    if (definition.type !== 'image') return { row: createRow(field, input), input }
    const { thumb, show } = createThumb(imageSrcOf(field.value))
    input.addEventListener('input', () => show(imageSrcOf(input.value)))
    return { row: createRow(field, input, thumb), input }
  }

  /**
   * 並びの中のボタン（画面の送信を起こさない種類）を作る。
   * 見た目が記号だけのボタンには name（何をするボタンか）を渡し、読み上げと、重ねたときの説明に使う。
   */
  const createButton = (className, label, onClick, name) => {
    const button = create('button', `frontmatter-field-button ${className}`)
    button.type = 'button'
    button.textContent = label
    if (name) {
      button.setAttribute('aria-label', name)
      button.title = name
    }
    button.addEventListener('click', onClick)
    return button
  }

  /**
   * 並びの値1つ分の行を作る。
   * @param {{ move: (index: number, delta: -1|1) => void, remove: (index: number) => void }} actions 行のボタンが起こす操作
   * @returns {{ item: HTMLElement, forward: HTMLButtonElement, backward: HTMLButtonElement }}
   */
  const createItem = (actions, definition, value, index, count) => {
    const item = create('div', 'frontmatter-field-item')
    item.setAttribute('role', 'listitem')
    if (definition.type === 'image') item.append(createThumb(imageSrcOf(value)).thumb)
    const text = create('span', 'frontmatter-field-item-value')
    text.textContent = value
    const forward = createButton('frontmatter-field-item-forward', '前へ', () => actions.move(index, -1))
    forward.disabled = index === 0
    const backward = createButton('frontmatter-field-item-backward', '後ろへ', () => actions.move(index, 1))
    backward.disabled = index === count - 1
    item.append(text, forward, backward, createButton('frontmatter-field-item-remove', '-', () => actions.remove(index), '外す'))
    return { item, forward, backward }
  }

  /** 値が複数ある項目の欄（値の並びと足す欄）を作る */
  const createListRow = (field, definition, values) => {
    const row = create('div', 'frontmatter-field frontmatter-field-list')
    row.setAttribute('role', 'group')
    row.setAttribute('aria-label', field.name)
    const items = create('div', 'frontmatter-field-items')
    items.setAttribute('role', 'list')
    const addInput = createInput(field, definition, '')
    addInput.setAttribute('aria-label', `${field.name} に足す値`)
    const list = createValueListEditor({ values, addInput })
    listOfAddInput.set(addInput, list)
    const addRow = create('div', 'frontmatter-field-add')
    addRow.append(addInput, createButton('frontmatter-field-add-button', '+', () => list.commit(), '足す'))
    // 並びを出しなおすと押したボタンごと作りなおされるので、操作のあとのフォーカスの行き先を覚えておく。
    // 動かした値には、同じ向きのボタン（端に着いて押せなくなったら、逆向きのボタン）。外したあとは足す欄
    /** @type {{ index: number, delta: -1|1 }|'add'|null} */
    let focusAfter = null
    const actions = {
      move(index, delta) {
        focusAfter = { index: index + delta, delta }
        list.move(index, delta)
        focusAfter = null
      },
      remove(index) {
        focusAfter = 'add'
        list.remove(index)
        focusAfter = null
      },
    }
    const renderItems = (current) => {
      const rendered = current.map((value, index) => createItem(actions, definition, value, index, current.length))
      items.replaceChildren(...rendered.map(({ item }) => item))
      if (focusAfter === 'add') addInput.focus()
      else if (focusAfter) {
        const { forward, backward } = rendered[focusAfter.index]
        const [same, opposite] = focusAfter.delta === -1 ? [forward, backward] : [backward, forward]
        ;(same.disabled ? opposite : same).focus()
      }
    }
    list.onChange(renderItems)
    renderItems(values)
    const column = create('div', 'frontmatter-field-list-body')
    column.append(items, addRow)
    row.append(createName(field), column)
    return { row, list, addInput }
  }

  return (fields, definitionOf) => {
    /** @type {FieldEntry[]} */
    const entries = []
    const rows = fields.map(field => {
      const definition = definitionOf(field.name)
      const base = { index: field.index, name: field.name, definition }
      const valueList = definition.multiple ? readValueList(field) : null
      if (valueList) {
        const { row, list, addInput } = createListRow(field, definition, valueList.values)
        entries.push({ ...base, list, addInput })
        return row
      }
      if (field.multiline) return createReadOnlyRow(field)
      const { row, input } = createSingleRow(field, definition)
      entries.push({ ...base, input })
      return row
    })
    container.replaceChildren(...rows)
    return entries
  }
}
