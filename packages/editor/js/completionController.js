import { detectCompletionContext, detectFieldCompletionContext } from './completionContextDetector.js'
import { applyBodyRewrite } from './bodyTextRewriter.js'
import { isComposingKeydown } from './bodyTextInput.js'

/**
 * @typedef {import('./completionCandidateSource.js').CompletionCandidate} CompletionCandidate
 * @typedef {import('./completionCandidateSource.js').CompletionTarget} CompletionTarget
 */

/**
 * @vocab 補完コントローラー
 * @test tests/editor/completionController.test.js
 * 打鍵に合わせて #補完 を進める。相手は本文のほか、項目の欄でもよい（createFieldCompletion）。
 * - 打つたびに #補完文脈検出器 に尋ね、文脈があれば #補完対象 に候補を絞り込ませて #補完ウィンドウ を出す
 * - 合う候補が無い・文脈を外れた・本文からフォーカスが外れた、のいずれかで閉じる
 * - ウィンドウが出ているあいだだけ、上下で選び、Enter / Tab で決め、Escape で閉じる。ほかのキーには触らない。
 *   修飾キーつきの打鍵（Shift+上下の範囲選択、Shift+Tab など）と、ほかの装置が既に引き受けた打鍵にも触らない
 * - カーソルを動かされたら、動いた先で文脈を読みなおす（外れていれば閉じる）
 * - Escape で閉じた記法は、作成者が自分で打つつもりとみなし、その記法を打っているあいだは出しなおさない
 * - 決まった候補の記法は、打ちかけの記法と置き換える形で #本文書き換え器 から本文に入れる。
 *   決める時点で文脈を読みなおし、ウィンドウを出したときの記法から離れていれば、本文に触らず閉じる
 * - 絞り込みなおした候補が届くまでは、並んでいる前の候補を決めさせない（打った文字に合わない候補が入るため）。
 *   そのあいだの Enter / Tab は引き受けるだけで、本文には何も入れない
 * - 候補が届いた時点でも文脈を読みなおし、取り寄せを始めた記法から離れていれば、ウィンドウを出さない
 * - 候補を取り寄せられない・ウィンドウを出せないときは、書く邪魔をせず引き下がる
 * - #補完ウィンドウ は、ほかの入力欄の補完コントローラーと分け合ってよい。
 *   ウィンドウを出すたびに、クリックで決めた候補の届け先を自分にする
 * 変換中の打鍵には応じない。
 *
 * 改行を「候補を決める」操作として引き受けるので、改行に応じるほかの装置（記法応答器）より先に配線すること。
 * @param {{ textarea: HTMLTextAreaElement,
 *           window: ReturnType<typeof import('./completionWindow.js').createCompletionWindow>,
 *           targets: Record<string, CompletionTarget>,
 *           detect?: typeof detectCompletionContext,
 *           apply?: typeof applyBodyRewrite }} deps
 * @returns {{ close: () => void }}
 */
export function createCompletionController({ textarea, window: completionWindow, targets, detect = detectCompletionContext, apply = applyBodyRewrite }) {
  /** @type {import('./completionContextDetector.js').CompletionContext|null} ウィンドウを出している記法 */
  let context = null
  /** ウィンドウを出した（または最後に読みなおした）ときのカーソルの位置 */
  let cursorAtUpdate = -1
  let dismissedFrom = null
  let requestId = 0
  /** 絞り込みなおした候補を待っているあいだ true。並んでいるのは前の打鍵の候補なので、決めさせない */
  let awaitingCandidates = false

  /** いまのカーソルの位置での補完の文脈（範囲選択中は無し） */
  const detectNow = () => textarea.selectionStart === textarea.selectionEnd
    ? detect(textarea.value, textarea.selectionStart)
    : null

  const close = () => {
    requestId++
    awaitingCandidates = false
    context = null
    completionWindow.hide()
  }

  const update = async () => {
    cursorAtUpdate = textarea.selectionStart
    const detected = detectNow()
    if (!detected) { dismissedFrom = null; return close() }
    if (detected.from === dismissedFrom) return close()
    dismissedFrom = null
    const target = targets[detected.target]
    if (!target) return close()
    const id = ++requestId
    awaitingCandidates = true
    try {
      const candidates = await target.candidates(detected.query)
      if (id !== requestId) return // 待っているあいだに次の打鍵があった
      awaitingCandidates = false
      if (candidates.length === 0) return close()
      // 待っているあいだにカーソルが記法の外へ動いていたら出さない
      const current = detectNow()
      if (!current || current.from !== detected.from || current.target !== detected.target) return close()
      context = detected
      completionWindow.onPick(pick)
      completionWindow.show(candidates)
    } catch (e) {
      console.log(e)
      if (id === requestId) close()
    }
  }

  const pick = (candidate) => {
    if (awaitingCandidates) return
    const current = detectNow()
    const stillSameNotation = context && current && current.from === context.from && current.target === context.target
    if (!stillSameNotation || !candidate) return close()
    const rewrite = {
      from: current.from,
      // 置き換える範囲の終わりは、文脈が決めていればそれに従う（項目の欄は欄の末尾まで）。本文はカーソルまで
      to: current.to ?? textarea.selectionStart,
      insert: targets[current.target].notation(candidate),
    }
    close()
    apply(textarea, rewrite)
  }

  textarea.addEventListener('input', (e) => {
    if (e.isComposing) return
    update()
  })
  // 変換の確定で入った文字（`[` を全角入力から確定した場合など）にも応じる
  textarea.addEventListener('compositionend', () => update())

  textarea.addEventListener('keydown', (e) => {
    if (!completionWindow.isOpen()) return
    if (isComposingKeydown(e)) return
    if (e.defaultPrevented || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return
    switch (e.key) {
      case 'ArrowDown': completionWindow.move(1); break
      case 'ArrowUp': completionWindow.move(-1); break
      case 'Enter':
      case 'Tab': pick(completionWindow.current()); break
      case 'Escape': dismissedFrom = context?.from ?? null; close(); break
      default: return
    }
    e.preventDefault()
  })

  // 左右・Home・End などでカーソルが動いたら、動いた先で文脈を読みなおす
  textarea.addEventListener('keyup', () => {
    if (!completionWindow.isOpen()) return
    if (textarea.selectionStart !== cursorAtUpdate) update()
  })

  textarea.addEventListener('blur', close)
  // クリックでカーソルを動かしたら、打っていた記法からは離れたとみなす
  textarea.addEventListener('click', close)

  return { close }
}

/**
 * @vocab 補完コントローラー
 * @test tests/editor/completionController.test.js
 * 項目の欄で #補完 を進められるようにする。欄の #項目の型 が決める #補完対象 （使い手が名前で渡す）が、その欄で働く。
 * 欄の中身（カーソルの手前まで）の全体が絞り込みの文字になり、決めた候補は、
 * 記法ではなく欄に入れる値（補完対象の fieldValue）として、欄の中身とまるごと置き換わる（カーソルの後ろの文字も残さない）。
 * 欄が空のあいだは補完ウィンドウを出さない。渡された名前の補完対象が無い欄、欄に入れる値を持たない補完対象の欄では働かない。
 * onPicked を渡すと、決めた候補が欄に入ったあとに呼ぶ（値の並びの足す欄が、入った値を並びに足すため）。
 * @param {{ window: ReturnType<typeof import('./completionWindow.js').createCompletionWindow>,
 *           targets: Record<string, CompletionTarget>,
 *           apply?: typeof applyBodyRewrite }} deps window は欄どうしで分け合う
 * @returns {(input: HTMLInputElement, type: string|null, options?: { onPicked?: (input: HTMLInputElement) => void }) => void}
 *   欄ひとつに補完を配線する
 */
export function createFieldCompletion({ window: completionWindow, targets, apply = applyBodyRewrite }) {
  return (input, type, { onPicked } = {}) => {
    const target = targets[type]
    if (!target?.fieldValue) return
    createCompletionController({
      textarea: input,
      window: completionWindow,
      targets: { [type]: { candidates: target.candidates, notation: target.fieldValue } },
      detect: (text, cursor) => detectFieldCompletionContext(type, text, cursor),
      apply: (field, rewrite) => {
        apply(field, rewrite)
        onPicked?.(field)
      },
    })
  }
}
