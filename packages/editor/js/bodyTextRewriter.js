/**
 * 本文の範囲 [from, to) を insert に置き換える、という書き換えの指示。
 * @typedef {{ from: number, to: number, insert: string }} BodyRewrite
 */

/**
 * @vocab 本文書き換え器
 * @test tests/editor/bodyTextRewriter.test.js
 * 本文の範囲を別の文字に置き換える。置き換えは作成者自身の入力と同じ経路で行うので、
 * 取り消しの操作で戻せ、自動保存とプレビュー更新の契機（input イベント）にもなる。
 * その経路が使えない環境では値を直接書き換え、input イベントだけは自分で出す
 * （この場合、取り消しでは戻せない）。
 * @param {HTMLTextAreaElement} textarea
 * @param {BodyRewrite} rewrite
 * @param {Document} [doc]
 * @returns {void}
 */
export function applyBodyRewrite(textarea, rewrite, doc = document) {
  const { from, to, insert } = rewrite
  if (from === to && insert === '') return
  textarea.focus()
  textarea.setSelectionRange(from, to)
  const applied = insert === ''
    ? doc.execCommand('delete', false)
    : doc.execCommand('insertText', false, insert)
  if (applied) return
  textarea.setRangeText(insert, from, to, 'end')
  textarea.dispatchEvent(new Event('input', { bubbles: true }))
}
