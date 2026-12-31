import { resolveListContinuation } from './listContinuationResolver.js'
import { applyBodyRewrite } from './bodyTextRewriter.js'
import { isComposingKeydown } from './bodyTextInput.js'

/**
 * @vocab 記法応答器
 * @test tests/editor/notationResponder.test.js
 * 本文での改行の打鍵を受け、 #続きの用意 を本文に反映する。
 * 日本語の変換を確定する改行、修飾キーつきの改行、範囲選択中の改行、
 * ほかの装置（補完）が既に引き受けた改行には応じない。
 * @param {HTMLTextAreaElement} textarea
 * @param {{ resolve?: typeof resolveListContinuation, apply?: typeof applyBodyRewrite }} [deps]
 * @returns {void}
 */
export function initNotationResponder(textarea, { resolve = resolveListContinuation, apply = applyBodyRewrite } = {}) {
  textarea.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return
    if (isComposingKeydown(e)) return
    if (e.defaultPrevented || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return
    if (textarea.selectionStart !== textarea.selectionEnd) return
    const rewrite = resolve(textarea.value, textarea.selectionStart)
    if (!rewrite) return
    e.preventDefault()
    apply(textarea, rewrite)
  })
}
