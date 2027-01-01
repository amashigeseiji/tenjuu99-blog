/**
 * 画面なしのテストで本文入力欄の代わりに使う、最小限のテキストエリア。
 * イベントの受け渡しと、値・カーソル位置の保持だけを行う。
 * @param {string} [value]
 * @returns {EventTarget & { value: string, selectionStart: number, selectionEnd: number }}
 */
export function createFakeTextarea(value = '') {
  const textarea = new EventTarget()
  Object.assign(textarea, {
    value,
    selectionStart: value.length,
    selectionEnd: value.length,
    focused: false,
    focus() { textarea.focused = true },
    setSelectionRange(start, end) { textarea.selectionStart = start; textarea.selectionEnd = end },
    setRangeText(text, start, end) {
      textarea.value = textarea.value.slice(0, start) + text + textarea.value.slice(end)
      textarea.selectionStart = textarea.selectionEnd = start + text.length
    },
  })
  return textarea
}

/**
 * キーの打鍵イベントを作る。preventDefault されたかは defaultPrevented で読める。
 * @param {string} key
 * @param {object} [init] isComposing・keyCode・shiftKey 等
 * @returns {Event}
 */
export function keydown(key, init = {}) {
  const event = new Event('keydown', { cancelable: true })
  return Object.assign(event, { key, isComposing: false, keyCode: 0, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false }, init)
}
