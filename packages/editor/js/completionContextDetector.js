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
