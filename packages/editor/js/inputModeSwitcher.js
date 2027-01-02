import { splitFrontmatterFields } from './frontmatterFieldSplitter.js'

/**
 * @typedef {import('./inputModeMemory.js').InputMode} InputMode
 */

const NOT_SPLITTABLE_NOTICE = 'フロントマターを項目に分けられないため、フォームモードにできません（--- の閉じ忘れなどを確かめてください）'

/**
 * @vocab 入力モード切り替え器
 * @test tests/editor/inputModeSwitcher.test.js
 * #入力モード を切り替える。
 * - フォームモードにするとき、全文を #項目分解器 で分け、項目を欄に、本文を本文の欄に移す。
 *   フォームモードのあいだは #全文同期器 が欄と本文への入力を全文に反映するので、
 *   テキストエリアモードに戻すときは全文のテキストエリアを出し、項目の欄を片づける
 *   （隠れた欄の打ちかけが、公開の送信を止めないように）
 * - 項目に分けられない記事ではテキストエリアモードにとどまり、フォームモードにできない旨を示す
 * - 作成者が切り替えた入力モードは #入力モード記憶器 に覚えさせる。
 *   分けられずにとどまったときは、覚えを書き換えない
 * - 記事を開いたとき（全文が入れ替わったとき）は、使い手が refresh を呼び、覚えている入力モードで出しなおす
 * @param {{ fullTextarea: HTMLTextAreaElement, bodyTextarea: HTMLTextAreaElement, formEl: HTMLElement,
 *           buttons: { textarea: HTMLElement, form: HTMLElement },
 *           render: (fields: import('./frontmatterFieldSplitter.js').FrontmatterField[]) => import('./frontmatterFormRenderer.js').FieldEntry[],
 *           synchronizer: Pick<ReturnType<typeof import('./fullTextSynchronizer.js').createFullTextSynchronizer>, 'start'|'stop'>,
 *           memory: ReturnType<typeof import('./inputModeMemory.js').createInputModeMemory>,
 *           notify: (message: string) => void,
 *           split?: typeof splitFrontmatterFields }} deps
 * @returns {{ mode: () => InputMode, switchTo: (mode: InputMode) => void, refresh: () => void }}
 */
export function createInputModeSwitcher({ fullTextarea, bodyTextarea, formEl, buttons, render, synchronizer, memory, notify, split = splitFrontmatterFields }) {
  /** @type {InputMode} いま画面に出している入力モード */
  let mode = 'textarea'

  const show = (next) => {
    mode = next
    formEl.hidden = next !== 'form'
    fullTextarea.hidden = next === 'form'
    buttons.textarea.setAttribute('aria-pressed', String(next === 'textarea'))
    buttons.form.setAttribute('aria-pressed', String(next === 'form'))
  }

  const showTextarea = () => {
    synchronizer.stop()
    // 項目の欄は公開のフォームの内側にある。隠れた欄に打ちかけ（数字の欄の「-」など）が残ると、
    // ブラウザの入力の検査が公開の送信を止めるので、欄を片づけておく（フォームモードにするときに並べなおす）
    render([])
    show('textarea')
  }

  /**
   * フォームモードで出す。項目に分けられなければ、テキストエリアモードで出してその旨を示す。
   * @returns {boolean} フォームモードで出せたか
   */
  const showForm = () => {
    const result = split(fullTextarea.value)
    if (!result.splittable) {
      showTextarea()
      notify(NOT_SPLITTABLE_NOTICE)
      return false
    }
    const entries = render(result.segments.filter(segment => segment.kind === 'field'))
    bodyTextarea.value = result.body
    synchronizer.start(result, entries)
    show('form')
    notify('')
    return true
  }

  const switchTo = (next) => {
    if (next === 'form') {
      if (showForm()) memory.remember('form')
      return
    }
    showTextarea()
    notify('')
    memory.remember('textarea')
  }

  buttons.textarea.addEventListener('click', () => switchTo('textarea'))
  buttons.form.addEventListener('click', () => switchTo('form'))
  show('textarea')

  return {
    mode: () => mode,
    switchTo,
    refresh() {
      if (memory.recall() === 'form') {
        showForm()
      } else {
        showTextarea()
        notify('')
      }
    },
  }
}
