import { lineStartAt, restOfLineAt } from './bodyTextInput.js'

// 字下げと引用の連なり（例: `  > > `）
const PREFIX = String.raw`(?<prefix>\s*(?:>[ \t]?)*)`
// 箇条書き（- * +）または番号付き（1. 1)）の行頭記号と、任意のチェックボックス
const LIST_LINE = new RegExp(
  String.raw`^${PREFIX}(?:(?<bullet>[-*+])|(?<number>\d+)(?<delimiter>[.)]))(?<gap>[ \t]+)(?<checkbox>\[[ xX]\][ \t]+)?(?<content>.*)$`
)
// 引用だけの行
const QUOTE_LINE = /^(?<prefix>\s*(?:>[ \t]?)+)(?<content>.*)$/

/**
 * リストの行から、次の行に用意する行頭記号（字下げ・引用の記号を含む）を組み立てる。
 * 番号は1つ進め、チェックボックスはチェックの入っていない箱にする。
 * @param {{ prefix: string, bullet?: string, number?: string, delimiter?: string, gap: string, checkbox?: string }} line
 * @returns {string}
 */
function nextListMarker({ prefix, bullet, number, delimiter, gap, checkbox }) {
  const marker = bullet ?? `${Number(number) + 1}${delimiter}`
  return `${prefix}${marker}${gap}${checkbox ? '[ ] ' : ''}`
}

/**
 * @vocab リスト継続判定器
 * @test tests/editor/listContinuationResolver.test.js
 * 改行が打たれた位置から、 #続きの用意 として本文に何を書き足すかを決める。
 * - リスト・引用の行で改行された: 次の行に同じ行頭記号を用意する（番号は1つ進め、チェックボックスは空で出す）
 * - 行頭記号だけの行で改行された: 記号を消して普通の行に戻す
 * - 記法でない行: 何もしない（null。改行は改行のまま）
 * @param {string} text 本文全体
 * @param {number} cursor カーソルの位置
 * @returns {import('./bodyTextRewriter.js').BodyRewrite|null}
 */
export function resolveListContinuation(text, cursor) {
  const lineStart = lineStartAt(text, cursor)
  const before = text.slice(lineStart, cursor)

  const list = before.match(LIST_LINE)?.groups
  const line = list ?? before.match(QUOTE_LINE)?.groups
  if (!line) return null

  if (line.content.trim() === '') {
    // 行頭記号だけの行: 後ろに文字が残っていれば、作成者が行を割ろうとしているので手を出さない
    if (restOfLineAt(text, cursor).trim() !== '') return null
    return { from: lineStart, to: cursor, insert: '' }
  }

  const next = list ? nextListMarker(list) : line.prefix
  return { from: cursor, to: cursor, insert: `\n${next}` }
}
