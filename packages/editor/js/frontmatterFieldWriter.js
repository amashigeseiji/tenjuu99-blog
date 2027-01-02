import { readValueList, readScalar } from './frontmatterFieldSplitter.js'

/**
 * @typedef {import('./frontmatterFieldSplitter.js').SplitArticle} SplitArticle
 * @typedef {import('./frontmatterFieldSplitter.js').FrontmatterField} FrontmatterField
 */

/**
 * 欄に入っている値の並びに、値の無かった項目への書き方を添えたもの。
 * emptyStyle が 'inline' なら、値の無かった項目には1行の配列で書く。添えなければ、値の並びだけを渡したときと同じく、リストで書く。
 * 値は、名前として比べる（ファイルに数字で書いてある `2024` と、欄の文字 `"2024"` は、同じ値とみなす）。
 * @typedef {{ values: (string|number)[], emptyStyle?: 'inline' }} StyledValueList
 */

/**
 * 項目の行の、改行の書き方（CRLF で書かれた記事なら、行末に残っている `\r`）を答える。
 * @param {FrontmatterField} field
 * @returns {string}
 */
const lineEndOf = (field) => field.lines[0].endsWith('\r') ? '\r' : ''

/**
 * 書き換えた値で、項目の行を作りなおす。改行の書き方（CRLF）は、もとの行に合わせる。
 * @param {FrontmatterField} field
 * @param {string} value
 * @returns {string}
 */
const rewriteLine = (field, value) => {
  const lineEnd = lineEndOf(field)
  return value === '' ? `${field.name}:${lineEnd}` : `${field.name}: ${value}${lineEnd}`
}

/**
 * リストの値ひとつを、ファイルに書く文字にする。数字は、数字のまま書く。
 * 文字は、そのまま書いても同じ値に読まれるならそのまま、
 * 違う値に読まれる（数字だけ、前後の空白、引用符つき、など）なら引用符でくるむ。
 * 改行を含む文字は、必ず引用符でくるんで1行に書く（サイトを作る側はリストを1行ずつ読むので、そのまま書くと値が切れる）。
 * @param {string|number} value
 * @returns {string}
 */
const formatListItem = (value) => {
  if (typeof value === 'number') return String(value)
  const readsAsWritten = value !== '' && value === value.trim() && !/[\r\n]/.test(value) && readScalar(value) === value
  return readsAsWritten ? value : JSON.stringify(value)
}

/**
 * 書き換えた値の並びで、項目の行を作りなおす。書き方（配列／リスト）と改行の書き方（CRLF）は、もとに合わせる。
 * @param {FrontmatterField} field
 * @param {import('./frontmatterFieldSplitter.js').ValueList} original もとの値の並び
 * @param {(string|number)[]} values
 * @returns {string[]}
 */
const rewriteListLines = (field, original, values) => {
  const lineEnd = lineEndOf(field)
  if (original.style === 'inline') {
    return [`${field.name}: [${values.map(value => JSON.stringify(value)).join(', ')}]${lineEnd}`]
  }
  return [`${field.name}:${lineEnd}`, ...values.map(value => `${original.indent}- ${formatListItem(value)}${lineEnd}`)]
}

/**
 * 並びが同じか（同じ値が同じ順に並んでいるか）を調べる。
 * @param {(string|number)[]} a
 * @param {(string|number)[]} b
 * @returns {boolean}
 */
const sameValues = (a, b) => a.length === b.length && a.every((value, i) => value === b[i])

/**
 * 項目の、書き戻す行を答える。書き換えられていなければ、書いてあったとおりの行を返す。
 * @param {FrontmatterField} field
 * @param {string|(string|number)[]|StyledValueList|undefined} edited
 *   欄に入っている値（ #値が複数ある項目 や、階層の並びとして書かれる項目では、値の並び）
 * @returns {string[]}
 */
const linesOf = (field, edited) => {
  if (Array.isArray(edited)) {
    const original = readValueList(field)
    return !original || sameValues(original.values, edited) ? field.lines : rewriteListLines(field, original, edited)
  }
  if (edited && typeof edited === 'object') {
    const original = readValueList(field)
    if (!original || !Array.isArray(edited.values)) return field.lines
    if (sameValues(original.values.map(String), edited.values.map(String))) return field.lines
    // 値の無かった項目には、もとの書き方が無い。1行の配列で書くよう添えられていれば、そう書く（添えられていなければ、リスト）
    const style = field.value === '' && edited.emptyStyle === 'inline' ? { style: 'inline', values: [] } : original
    return rewriteListLines(field, style, edited.values)
  }
  if (edited === undefined || field.multiline || edited === field.value) return field.lines
  return [rewriteLine(field, edited)]
}

/**
 * @vocab 項目書き戻し器
 * @test tests/editor/frontmatterFieldWriter.test.js
 * 項目の欄で書き換えた値と本文から、記事の全文を組み立てなおす。
 * 書き換えた項目の行だけを差し替える。もとと同じ値の項目、複数行にわたる項目、
 * 項目でない行は、書いてあったとおりに残す。
 * 値の並びを渡された項目（ #値が複数ある項目 ）は、もとの書き方（配列／リスト）のまま書き戻す。数字の値は、数字のまま書く。
 * 複数行にわたる配列は、書き換えたら1行の配列になる。並びとして読めない項目は、書いてあったとおりに残す。
 * 値の無かった項目に値の並びを書くときは、リストで書く。1行の配列で書くよう添えられていれば（階層の並び）、1行の配列で書く。
 * @param {SplitArticle} split #項目分解器 が分けた結果
 * @param {Record<number, string|(string|number)[]|StyledValueList>} edits 項目の位置（index）ごとの、欄に入っている値（または値の並び）
 * @param {string} body 本文
 * @returns {string} 記事の全文
 */
export function composeArticle(split, edits, body) {
  const lines = split.segments.flatMap(segment =>
    segment.kind === 'field' ? linesOf(segment, edits[segment.index]) : segment.lines)
  // フロントマターの閉じで終わっている記事に本文を書き足すときは、改行をはさむ
  const needsBreak = split.tail !== '' && !split.tail.endsWith('\n') && body !== ''
  return split.head + lines.join('\n') + split.tail + (needsBreak ? '\n' : '') + body
}
