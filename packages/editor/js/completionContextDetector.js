/**
 * 補完の文脈。target はどの #補完対象 か、query は絞り込みに使う文字、
 * from は打ち始めた記法の先頭の位置（選ばれたとき、ここからカーソルまでが記法に置き換わる）。
 * @typedef {{ target: 'image'|'article', query: string, from: number }} CompletionContext
 */

import { lineStartAt, restOfLineAt } from './bodyTextInput.js'

const MAX_QUERY_LENGTH = 60

/**
 * @vocab 補完文脈検出器
 * @test tests/editor/completionContextDetector.test.js
 * カーソルの手前の本文から、どの #補完対象 を、どの文字で絞り込んでいるかを読み取る。
 * `![` に続けて打っていれば画像、`[` に続けて打っていれば記事。
 * 次のものは補完の文脈としない:
 * - 既に閉じた記法の後ろ
 * - カーソルの後ろで既に閉じている記法の中（書き終えたリンクの文字を直しているとき）
 * - 空白で始まるもの（チェックボックス `[ ]` 等）、脚注 `[^`、打ち消された `\[`
 * @param {string} text 本文全体
 * @param {number} cursor カーソルの位置
 * @returns {CompletionContext|null}
 */
export function detectCompletionContext(text, cursor) {
  const lineStart = lineStartAt(text, cursor)
  const before = text.slice(lineStart, cursor)
  const open = before.lastIndexOf('[')
  if (open === -1) return null
  const query = before.slice(open + 1)
  if (query.includes(']') || query.length > MAX_QUERY_LENGTH) return null
  if (/^[\s^]/.test(query)) return null
  // カーソルの後ろで、次の `[` より先に `]` が来るなら、この記法はもう閉じている
  if (/^[^\[\]]*\]/.test(restOfLineAt(text, cursor))) return null
  if (before[open - 1] === '\\') return null
  const isImage = before[open - 1] === '!'
  return {
    target: isImage ? 'image' : 'article',
    query,
    from: lineStart + open - (isImage ? 1 : 0),
  }
}

/**
 * @vocab 補完文脈検出器
 * @test tests/editor/completionContextDetector.test.js
 * 項目の欄での補完の文脈を読み取る。欄では、欄の先頭からカーソルの手前までの全体が絞り込みの文字になり、
 * 選ばれたときは、欄の中身がまるごと（カーソルの後ろの文字も）置き換わる。欄が空（カーソルが先頭）のあいだは文脈としない。
 * どの #補完対象 の番かは、欄の #項目の型 で決まっているので、本文のように読み取る必要はない。
 * @param {string} type 欄の項目の型（同じ名前の補完対象が働く）
 * @param {string} text 欄の中身
 * @param {number} cursor カーソルの位置
 * @returns {{ target: string, query: string, from: number, to: number }|null}
 *   to は、候補を決めたときに置き換える範囲の終わり（欄の末尾。カーソルの後ろの文字も置き換える）
 */
export function detectFieldCompletionContext(type, text, cursor) {
  if (cursor <= 0) return null
  return { target: type, query: text.slice(0, cursor), from: 0, to: text.length }
}
