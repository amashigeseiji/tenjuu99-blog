import { readValueList, readScalar } from './frontmatterFieldSplitter.js'
import { createValueListEditor } from './valueListEditor.js'
import { isComposingKeydown } from './bodyTextInput.js'
import { isImagePath } from './imagePathDetector.js'
import {
  controlOf, canRead, toFieldValue, toFileText, completionTargetOf, showsImage, isListValue, toListValue, acceptsImageDrop,
  showsAsHierarchy, hierarchyToText, textToHierarchy, choosesFromOptions,
} from './fieldTypeRegistry.js'

/**
 * @typedef {import('./frontmatterFieldSplitter.js').FrontmatterField} FrontmatterField
 * @typedef {import('./fieldDefinitionReader.js').FieldDefinition} FieldDefinition
 */

/**
 * 欄で働く補完。input が補完の働く欄、target が働く #補完対象 の名前。
 * onPicked は、決めた候補が欄に入ったあとに呼ぶもの（値の並びの足す欄が、入った値を並びに足す）。
 * @typedef {{ input: HTMLInputElement, target: string, onPicked?: () => void }} FieldCompletion
 */

/**
 * 書き換えられる欄ひとつ。index が項目の位置（書き換えの宛先）、definition がその項目の #項目の定義 。
 * 欄の種別（1行の欄・チェックボックス・値の並び）によらず、onChange で、書き換わるたびにファイルに書く文字
 * （ #値が複数ある項目 では値の並び）を知らせる。completion は、その欄で働く補完（働かなければ null）。
 * 値が1つの項目では input が値の欄。 #値が複数ある項目 では list が値の並び（画面に出している文字の並び）、addInput が足す欄。
 * drop は、その欄の、画像をドロップできる場所（画像の型の項目でなければ null）。
 * 階層をつないだ1行の欄（カテゴリーの型）は、input が値の欄で、階層の並びを、値が無かった項目への書き方を添えて知らせる。
 * @typedef {{ index: number, name: string, definition: FieldDefinition,
 *             onChange: (listener: (value: string|(string|number)[]|import('./frontmatterFieldWriter.js').StyledValueList) => void) => void,
 *             completion: FieldCompletion|null,
 *             drop: import('./dropReceiver.js').FieldDropArea|null,
 *             input?: HTMLInputElement|HTMLSelectElement,
 *             list?: ReturnType<typeof createValueListEditor>, addInput?: HTMLInputElement|HTMLSelectElement }} FieldEntry
 */

const MULTILINE_NOTE = '複数行の値は、テキストエリアモードで書き換えられます'
/** 書いてある値が、項目の型として読めないときに添える注記 */
const unreadableNote = (type) => `この値は ${type} の型として読めないので、文字のまま出しています`
/** 書いてある値が、選択肢に無いときに添える注記 */
const NOT_IN_OPTIONS_NOTE = 'この値は選択肢に無い値です。選択肢から選びなおせます'
/** 選択肢から選ぶ欄に足す、選択肢に無い値の見出し */
const notInOptionsLabel = (value) => `${value}（選択肢に無い値）`
/** 選択肢から選ぶ欄の、空の選択肢（何も入れないことを選ぶ）の見出し */
const NO_CHOICE_LABEL = '（選択なし）'
/** 選択肢から選ぶ欄の、まだ何も選んでいないことを表す（選びなおせない）選択肢の見出し */
const UNCHOSEN_LABEL = '（未選択）'

/**
 * ファイルに書いてある文字を、 #選択肢 と比べる値にする（引用符つきで書かれていれば外し、数字は文字に直す）。
 * @param {string} raw ファイルに書いてある文字
 * @returns {string}
 */
const chosenOptionOf = (raw) => {
  const value = readScalar(raw.trim())
  return typeof value === 'string' || typeof value === 'number' ? String(value) : raw.trim()
}

/**
 * 選ぶ欄で選ばれている値が、 #選択肢 に対してどの状態かを答える。
 * - 'listed': 選択肢にある（空の選択肢が書いてある定義での、空も含む）
 * - 'unchosen': まだ何も選んでいない（値が空で、空の選択肢が無い）
 * - 'unlisted': 選択肢に無い値が書いてある
 * @param {string} value 選ばれている値
 * @param {string[]} options
 * @returns {'listed'|'unchosen'|'unlisted'}
 */
const chosenStateOf = (value, options) => {
  if (options.includes(value)) return 'listed'
  return value === '' ? 'unchosen' : 'unlisted'
}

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
 * 欄の形は、項目ごとの #項目の定義 で決まる。型ごとの決まり（欄の形、読み書き、働く補完対象）は #項目の型レジストリ に尋ねる。
 * - 型の指定が無い項目は、書いてあるとおりの文字の入った1行の入力欄。複数行にわたる値は、見えるが書き換えられない形で出す
 * - 数字・日付の型は、それぞれ用の欄。真偽の型は、チェックボックス
 * - 選択の型は、定義の #選択肢 から選ぶ欄。空を選べるのは、定義に空の選択肢が書いてあるときだけ。
 *   空の選択肢が無い定義で値の無い項目は、先頭に「まだ選んでいない」（選びなおせない）を置き、それが選ばれた状態で出す
 *   （出しただけでは、何も書き換えない）。選択肢に無い値が書いてあるときも選ぶ欄のままで、書いてある値を、
 *   選択肢に無い値と分かる見出しで先頭に足し、その旨を添える（定義の値へ選びなおせる）。
 *   #値が複数ある項目 では、足す欄が選択肢から選ぶ欄になる（並んでいる値は、選択肢に無くても、書いてあるとおりに並べる。
 *   足す欄は「何も選んでいない」から始まり、空は足す値にならない）
 * - 書いてある値がその型として読めないときは、型の指定が無い項目と同じ欄で、書いてあるとおりに出し、その旨を添える
 * - 画像の型（ #項目の型 ）の値には、その画像の見た目を添える
 * - カテゴリーの型は、ファイルに書いてある階層の並び（1行の配列でもリストでも）を、階層をつないだ文字の入った1行の欄で出す。
 *   書き換えると、階層の並びを知らせる。階層の並びとして読めない値は、型の指定が無い項目と同じ欄で出す
 * - 定義の読めない書き方（知らない型など）は、その項目の欄に添えて示す
 * - 画像の型の項目の欄は、手元の画像をドロップできる場所として差し出す（受け付けるのは #ドロップレシーバー ）。
 *   入れられたパスは、値が1つの項目では欄の中身と置き換え、 #値が複数ある項目 では並びの末尾に足す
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
  /** @type {WeakMap<object, () => void>} 足す欄と、その欄の値を並びに足す操作 */
  const commitOfAddInput = new WeakMap()

  container.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.target?.dataset?.fieldName === undefined || e.target.readOnly) return
    if (!e.defaultPrevented && !isComposingKeydown(e)) commitOfAddInput.get(e.target)?.()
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

  /**
   * 選択肢から選ぶ欄を作る。選択肢を、渡された順に並べる（空の選択肢は「選択なし」の見出しで出す）。
   * 選ばれている値が選択肢に無いときは、その値を先頭に足す。
   * 値が空なら、まだ選んでいないことを表す、選びなおせない選択肢として（一度選ぶと、空には戻せない）。
   * 空でなければ、選択肢に無い値と分かる見出しで。
   * @param {FrontmatterField} field
   * @param {string} type 項目の型の名前
   * @param {string} value 選ばれている値（何も選んでいなければ空）
   * @param {string[]} options
   * @returns {HTMLSelectElement}
   */
  const createSelect = (field, type, value, options) => {
    const select = create('select', 'frontmatter-field-value')
    const createOption = (optionValue, label) => {
      const option = doc.createElement('option')
      option.value = optionValue
      option.textContent = label
      return option
    }
    const state = chosenStateOf(value, options)
    if (state !== 'listed') {
      const extra = createOption(value, state === 'unchosen' ? UNCHOSEN_LABEL : notInOptionsLabel(value))
      if (state === 'unchosen') extra.disabled = true
      select.append(extra)
    }
    select.append(...options.map(optionValue => createOption(optionValue, optionValue === '' ? NO_CHOICE_LABEL : optionValue)))
    // 選ばれている値は、選択肢を並べたあとに入れる（並べる前に入れても、選ばれない）
    select.value = value
    // 欄の行（名札）の文字には、並べた選択肢の文字も混ざるので、読み上げ用の名前は、項目の名前だけにしておく
    select.setAttribute('aria-label', field.name)
    select.dataset.fieldName = field.name
    select.dataset.fieldType = type
    return select
  }

  /**
   * 値の欄を作る。
   * @param {FrontmatterField} field
   * @param {string} type 項目の型の名前
   * @param {import('./fieldTypeRegistry.js').FieldControl} control 欄の形
   * @param {string|boolean} value 欄の値（チェックボックスでは、チェックの有無）
   * @param {string[]} [options] 選択肢から選ぶ欄に並べる #選択肢
   */
  const createInput = (field, type, control, value, options = []) => {
    if (control === 'select') return createSelect(field, type, value, options)
    const input = create('input', 'frontmatter-field-value')
    input.type = control
    // 数字用の欄は、指定が無いと整数しか正しい入力と見なさず、小数が入っていると画面の送信（公開）を止めてしまう
    if (control === 'number') input.setAttribute('step', 'any')
    input.autocomplete = 'off'
    if (control === 'checkbox') input.checked = value === true
    else input.value = value
    input.dataset.fieldName = field.name
    input.dataset.fieldType = type
    return input
  }

  /**
   * 欄に添える注記を作る。
   * 注記は欄の行（欄の名札）の中に入るので、注記を押しても欄が反応しない（チェックが切り替わらない）ようにする。
   */
  const createNote = (text, className = 'frontmatter-field-note') => {
    const note = create('span', className)
    note.textContent = text
    note.addEventListener('click', (e) => e.preventDefault())
    return note
  }

  /**
   * 欄を、画像をドロップできる場所にする。ドロップについての知らせ（追加できなかった画像など）を出す注記も作る。
   * @param {string} type 項目の型の名前
   * @param {boolean} multiple 値を何枚も並べる項目か
   * @param {(path: string) => void} put 画像のパスを欄に入れる操作
   * @returns {{ dropNote: HTMLElement[], dropOf: (area: HTMLElement) => import('./dropReceiver.js').FieldDropArea|null }}
   *   dropNote は欄に添える注記（ドロップを受けない型では空）、dropOf は欄の行からドロップできる場所を作るもの
   */
  const createDrop = (type, multiple, put) => {
    if (!acceptsImageDrop(type)) return { dropNote: [], dropOf: () => null }
    const note = createNote('', 'frontmatter-field-note frontmatter-field-drop-note')
    note.setAttribute('role', 'alert')
    note.hidden = true
    const show = (message) => {
      note.textContent = message
      note.hidden = message === ''
    }
    return { dropNote: [note], dropOf: (area) => ({ area, multiple, put, note: show }) }
  }

  /** 定義の読めない書き方を、欄に添える注記にする */
  const createProblemNotes = (definition) =>
    definition.problems.map(problem => createNote(`設定: ${problem}`, 'frontmatter-field-note frontmatter-field-problem'))

  /**
   * 項目の名前を添えた、値が1つの欄の行を作る。
   * 行には注記も入るので、欄の読み上げ用の名前は、項目の名前だけにしておく（注記の文字を名前に混ぜない）。
   */
  const createRow = (field, valueEl, ...extras) => {
    const row = create('label', 'frontmatter-field')
    if (extras.length > 0) valueEl.setAttribute('aria-label', field.name)
    row.append(createName(field), valueEl, ...extras)
    return row
  }

  /** 複数行にわたる値を、見えるが書き換えられない形で出す */
  const createReadOnlyRow = (field, definition) => {
    const view = create('textarea', 'frontmatter-field-value')
    view.readOnly = true
    view.rows = field.lines.length
    view.value = field.value.replace(/^\n/, '')
    view.dataset.fieldName = field.name
    return createRow(field, view, createNote(MULTILINE_NOTE), ...createProblemNotes(definition))
  }

  /**
   * 値が1つの項目の欄を作る。欄の形は型で決まる。画像の型なら、画像の見た目を添える。
   * 書いてある値がその型として読めないときは、型の指定が無い項目と同じ欄で出し、その旨を添える。
   * 選択肢から選ぶ型では、選択肢に無い値も選ぶ欄のまま出し、その旨を添える。
   * droppable が偽のとき（並びとして読めない値を出しているとき）は、ドロップで値を置き換えさせない。
   * @returns {{ row: HTMLElement, input: HTMLInputElement|HTMLSelectElement,
   *             onChange: (listener: (value: string) => void) => void, completion: FieldCompletion|null,
   *             drop: import('./dropReceiver.js').FieldDropArea|null }}
   */
  const createSingleRow = (field, definition, droppable = true) => {
    // その型として読めない値は、型の指定が無い項目（文字列）として扱う
    const readable = canRead(definition.type, field.value)
    const type = readable ? definition.type : 'string'
    const control = controlOf(type)
    // 選択肢から選ぶ型では、書いてある値を、選択肢と比べる文字にして選ぶ欄に渡す（選択肢に無い値も、選ぶ欄のまま出す）
    const chooses = choosesFromOptions(type)
    const chosen = chooses ? chosenOptionOf(field.value) : ''
    const input = chooses
      ? createInput(field, type, control, chosen, definition.options)
      : createInput(field, type, control, toFieldValue(type, field.value))
    const extras = readable ? [] : [createNote(unreadableNote(definition.type))]
    if (chooses && chosenStateOf(chosen, definition.options) === 'unlisted') {
      // 選択肢に無い値であることの注記は、その値が選ばれているあいだだけ見せる（定義の値へ選びなおしたら隠す）
      const note = createNote(NOT_IN_OPTIONS_NOTE)
      input.addEventListener('change', () => { note.hidden = chosenStateOf(input.value, definition.options) !== 'unlisted' })
      extras.push(note)
    }
    /** 欄に添えた画像を、欄の中身に合わせる（画像を添えない型では何もしない） */
    let showThumb = () => {}
    if (showsImage(type)) {
      const { thumb, show } = createThumb(imageSrcOf(field.value))
      showThumb = () => show(imageSrcOf(input.value))
      input.addEventListener('input', showThumb)
      extras.push(thumb)
    }
    const target = completionTargetOf(type)
    /** @type {((value: string) => void)[]} 書き換えを知らせる先 */
    const listeners = []
    const emit = (value) => listeners.forEach(listener => listener(value))
    // チェックボックスは、打鍵ではなくチェックの切り替えで書き換わる
    if (control === 'checkbox') input.addEventListener('change', () => emit(toFileText(type, input.checked)))
    // 選択肢から選ぶ欄も、選びなおしで書き換わる
    else if (control === 'select') input.addEventListener('change', () => emit(toFileText(type, input.value)))
    // 打ちかけで、欄がまだ値として読めていないあいだ（数字用の欄の「-」だけ、など）は知らせない
    else input.addEventListener('input', () => { if (!input.validity?.badInput) emit(toFileText(type, input.value)) })
    // ドロップで入ったパスは、打鍵を装わずに知らせる（打鍵に応じる補完が、選び終えた値に対して開かないように）
    const { dropNote, dropOf } = createDrop(droppable ? type : 'string', false, (path) => {
      input.value = path
      showThumb()
      emit(toFileText(type, path))
    })
    const row = createRow(field, input, ...extras, ...dropNote, ...createProblemNotes(definition))
    return {
      row,
      drop: dropOf(row),
      input,
      onChange: (listener) => { listeners.push(listener) },
      completion: target ? { input, target } : null,
    }
  }

  /**
   * 階層をつないだ1行の欄を作る（カテゴリーの型）。欄には階層をつないだ文字を出し、使い手には階層の並びとして知らせる。
   * ファイルの書き方（1行の配列／リスト）は書き戻すときに保たれる。値の無かった項目には、1行の配列で書かせる。
   * @param {FrontmatterField} field
   * @param {FieldDefinition} definition
   * @param {string[]} levels ファイルから読んだ階層の並び
   * @returns {{ row: HTMLElement, input: HTMLInputElement, completion: FieldCompletion|null,
   *             onChange: (listener: (value: import('./frontmatterFieldWriter.js').StyledValueList) => void) => void }}
   */
  const createHierarchyRow = (field, definition, levels) => {
    const { type } = definition
    const input = createInput(field, type, controlOf(type), hierarchyToText(type, levels))
    /** @type {((value: import('./frontmatterFieldWriter.js').StyledValueList) => void)[]} 書き換えを知らせる先 */
    const listeners = []
    input.addEventListener('input', () => {
      const value = { values: textToHierarchy(type, input.value), emptyStyle: 'inline' }
      listeners.forEach(listener => listener(value))
    })
    const target = completionTargetOf(type)
    return {
      row: createRow(field, input, ...createProblemNotes(definition)),
      input,
      onChange: (listener) => { listeners.push(listener) },
      completion: target ? { input, target } : null,
    }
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
    if (showsImage(definition.type)) item.append(createThumb(imageSrcOf(value)).thumb)
    const text = create('span', 'frontmatter-field-item-value')
    text.textContent = value
    const forward = createButton('frontmatter-field-item-forward', '前へ', () => actions.move(index, -1))
    forward.disabled = index === 0
    const backward = createButton('frontmatter-field-item-backward', '後ろへ', () => actions.move(index, 1))
    backward.disabled = index === count - 1
    item.append(text, forward, backward, createButton('frontmatter-field-item-remove', '-', () => actions.remove(index), '外す'))
    return { item, forward, backward }
  }

  /**
   * 値が複数ある項目の欄（値の並びと足す欄）を作る。
   * 画面では値を文字として並べ、使い手には、型に合った値（数字の型なら数字）の並びとして知らせる。
   * @param {FrontmatterField} field
   * @param {FieldDefinition} definition
   * @param {(string|number)[]} fileValues ファイルから読んだ値の並び
   */
  const createListRow = (field, definition, fileValues) => {
    const { type } = definition
    const values = fileValues.map(String)
    const row = create('div', 'frontmatter-field frontmatter-field-list')
    row.setAttribute('role', 'group')
    row.setAttribute('aria-label', field.name)
    const items = create('div', 'frontmatter-field-items')
    items.setAttribute('role', 'list')
    // 足す欄は、何も選んでいない形から始める。空は足す値にならないので、空の選択肢は「何も選んでいない」を兼ねる
    const addInput = createInput(field, type, controlOf(type), '', ['', ...definition.options.filter(option => option !== '')])
    addInput.setAttribute('aria-label', `${field.name} に足す値`)
    const list = createValueListEditor({ values, addInput })
    // 足す欄の値を並びに足す。値が1つの欄と同じく、ファイルに書く文字に直してから（数字の .5 は 0.5 に）見る。
    // その型の値として読めない文字は、足さずに欄に残す
    const commit = () => {
      const text = toFileText(type, addInput.value)
      if (!canRead(type, text)) return
      addInput.value = text
      list.commit()
    }
    commitOfAddInput.set(addInput, commit)
    const addRow = create('div', 'frontmatter-field-add')
    addRow.append(addInput, createButton('frontmatter-field-add-button', '+', commit, '足す'))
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
    const { dropNote, dropOf } = createDrop(type, true, (path) => list.add(path))
    column.append(items, addRow, ...dropNote, ...createProblemNotes(definition))
    row.append(createName(field), column)
    const target = completionTargetOf(type)
    // 足す欄で決めた候補は、そのまま並びの最後に足す
    const completion = target ? { input: addInput, target, onPicked: commit } : null
    const onChange = (listener) => list.onChange(current => listener(current.map(text => toListValue(type, text))))
    return { row, list, addInput, completion, onChange, drop: dropOf(row) }
  }

  return (fields, definitionOf) => {
    /** @type {FieldEntry[]} */
    const entries = []
    const rows = fields.map(field => {
      const definition = definitionOf(field.name)
      const base = { index: field.index, name: field.name, definition }
      const hierarchy = showsAsHierarchy(definition.type) ? readValueList(field) : null
      // 1行につなぐと読み戻せない値が並んでいるときは、階層の並びとして読めない値として扱う（下の、文字のままの欄で出す）
      if (hierarchy && hierarchy.values.every(value => isListValue(definition.type, value))) {
        const { row, input, onChange, completion } = createHierarchyRow(field, definition, hierarchy.values)
        entries.push({ ...base, input, onChange, completion, drop: null })
        return row
      }
      const valueList = definition.multiple ? readValueList(field) : null
      // 並んでいる値が項目の型に合わない（文字列の項目に数字が並んでいる、など）ときは、並びとして読めない値として扱う
      if (valueList && valueList.values.every(value => isListValue(definition.type, value))) {
        const { row, list, addInput, completion, onChange, drop } = createListRow(field, definition, valueList.values)
        entries.push({ ...base, list, addInput, onChange, completion, drop })
        return row
      }
      if (field.multiline) return createReadOnlyRow(field, definition)
      // 値が複数ある項目なのに並びとして読めなかった値は、ドロップで置き換えさせない（勝手に書き換えない）
      const { row, input, onChange, completion, drop } = createSingleRow(field, definition, !definition.multiple)
      entries.push({ ...base, input, onChange, completion, drop })
      return row
    })
    container.replaceChildren(...rows)
    return entries
  }
}
