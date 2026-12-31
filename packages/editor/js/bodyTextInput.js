/**
 * 本文（テキストエリア）への打鍵と位置を読むときの、装置をまたいで共通の読み方。
 */

/**
 * カーソルのある行の、先頭の位置を返す。
 * @param {string} text 本文全体
 * @param {number} cursor カーソルの位置
 * @returns {number}
 */
export function lineStartAt(text, cursor) {
  return cursor <= 0 ? 0 : text.lastIndexOf('\n', cursor - 1) + 1
}

/**
 * カーソルのある行の、カーソルより後ろの部分を返す。
 * @param {string} text 本文全体
 * @param {number} cursor カーソルの位置
 * @returns {string}
 */
export function restOfLineAt(text, cursor) {
  const nextBreak = text.indexOf('\n', cursor)
  return text.slice(cursor, nextBreak === -1 ? text.length : nextBreak)
}

/**
 * 日本語入力などの変換中の打鍵かを判定する。変換を確定する改行もこれに含まれる。
 * keyCode 229 は、isComposing が立たない環境（Safari の確定の改行）を拾うために見る。
 * @param {KeyboardEvent} event
 * @returns {boolean}
 */
export function isComposingKeydown(event) {
  return event.isComposing || event.keyCode === 229
}
