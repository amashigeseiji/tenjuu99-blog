/**
 * @typedef {import('./frontmatterFieldSplitter.js').FrontmatterField} FrontmatterField
 * @typedef {import('./fieldKindResolver.js').FieldKind} FieldKind
 */

/**
 * 書き換えられる欄ひとつ。index が項目の位置（書き換えの宛先）、kind がその欄の #項目の種類 。
 * @typedef {{ index: number, name: string, kind: FieldKind|null, input: HTMLInputElement }} FieldInput
 */

const MULTILINE_NOTE = '複数行の値は、テキストエリアモードで書き換えられます'

/**
 * @vocab フォーム描画器
 * @test tests/editor/frontmatterFormRenderer.test.js
 * 項目の並びを、ひとつずつ名前と値の欄として並べ、 #フロントマターフォーム を形にする。
 * 複数行にわたる値は、見えるが書き換えられない形で出す。
 * 欄は記事の公開を送信する画面の中にあるので、欄での改行の打鍵が送信を起こさないようにする
 * （補完など、改行を先に引き受ける装置があれば、そちらが済んだあとに止める）。
 * @param {{ container: HTMLElement, doc?: Document }} deps
 * @returns {(fields: FrontmatterField[], kindOf: (name: string) => FieldKind|null) => FieldInput[]}
 *   項目を並べなおし、書き換えられる欄を返す
 */
export function createFrontmatterFormRenderer({ container, doc = document }) {
  container.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target?.dataset?.fieldName !== undefined && !e.target.readOnly) e.preventDefault()
  })

  /** 項目の名前を添えた、欄の行を作る */
  const createRow = (field, valueEl, note) => {
    const row = doc.createElement('label')
    row.className = 'frontmatter-field'
    const name = doc.createElement('span')
    name.className = 'frontmatter-field-name'
    name.textContent = field.name
    valueEl.className = 'frontmatter-field-value'
    valueEl.dataset.fieldName = field.name
    row.append(name, valueEl)
    if (note) {
      const noteEl = doc.createElement('span')
      noteEl.className = 'frontmatter-field-note'
      noteEl.textContent = note
      row.append(noteEl)
    }
    return row
  }

  return (fields, kindOf) => {
    const inputs = []
    const rows = fields.map(field => {
      if (field.multiline) {
        const view = doc.createElement('textarea')
        view.readOnly = true
        view.rows = field.lines.length
        view.value = field.value.replace(/^\n/, '')
        return createRow(field, view, MULTILINE_NOTE)
      }
      const input = doc.createElement('input')
      input.type = 'text'
      input.autocomplete = 'off'
      input.value = field.value
      const kind = kindOf(field.name)
      if (kind) input.dataset.fieldKind = kind
      inputs.push({ index: field.index, name: field.name, kind, input })
      return createRow(field, input)
    })
    container.replaceChildren(...rows)
    return inputs
  }
}
