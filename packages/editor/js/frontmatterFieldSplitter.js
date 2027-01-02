/**
 * フロントマターの項目ひとつ。name が項目の名前、value がファイルに書いてあるとおりの値
 * （複数行にわたる値は、2行目以降を改行でつないだもの）。lines がファイル上の行そのもの、
 * index が並び（segments）の中での位置で、書き換えの宛先になる。
 * @typedef {{ kind: 'field', index: number, name: string, value: string, multiline: boolean, lines: string[] }} FrontmatterField
 */

/**
 * 項目でない行のまとまり（空行や、項目の形をしていない行）。欄には出さず、書いてあったとおりに残す。
 * @typedef {{ kind: 'other', index: number, lines: string[] }} OtherLines
 */

/**
 * 記事の全文を分けた結果。head + （segments の行を改行でつないだもの） + tail + body が、もとの全文になる。
 * head はフロントマターの開始区切りまで、tail は終了区切りと、その直後の改行。
 * フロントマターのある記事では、segments の先頭は必ず「項目でない行」になる
 * （開始区切りと同じ行の、区切りより後ろの部分。ふつうは空）。
 * フロントマターの無い記事では head と tail が空で、全文が body になる。
 * @typedef {{ splittable: true, head: string, segments: (FrontmatterField|OtherLines)[], tail: string, body: string }} SplitArticle
 */

// 区切りと行の読み方は、サイトを作る側の読み方（lib/pageData.js）に合わせる。
// lib/pageData.js はブラウザから読めないため、同じ規則をここにもう一度書いている。
// 片方を直すときは、もう片方も直すこと（食い違いは tests/editor/frontmatterFieldSplitter.test.js が見張る）
// 先頭の BOM と空白だけの行は読み飛ばす。開始行ですでに閉じている <!-- ... --> は開始区切りにしない
const OPENING_REGEXP = /^\uFEFF?(?:[^\S\n]*\n)*(---|<!--(?![^\n]*-->))/
const KEY_REGEXP = /^([a-zA-Z\d_-]+):/
const LIST_ITEM_REGEXP = /^\s*-\s+(.+)/

/**
 * 文字列の指定位置にある `"` が、打ち消されていないかを調べる。
 * @param {string} str
 * @param {number} index
 * @returns {boolean}
 */
const isUnescapedQuoteAt = (str, index) => {
  if (str[index] !== '"') return false
  let backslashes = 0
  for (let i = index - 1; i >= 0 && str[i] === '\\'; i--) backslashes++
  return backslashes % 2 === 0
}

/**
 * 文字列の指定位置以降に、打ち消されていない `"` があるかを調べる。
 * @param {string} str
 * @param {number} from
 * @returns {boolean}
 */
const hasUnescapedQuote = (str, from) => {
  for (let i = from; i < str.length; i++) {
    if (isUnescapedQuoteAt(str, i)) return true
  }
  return false
}

/**
 * JSON として読めるかを調べる。
 * @param {string} text
 * @returns {boolean}
 */
const parsesAsJson = (text) => {
  try { JSON.parse(text); return true } catch { return false }
}

/**
 * 行頭記号で並べたリストが終わる行（最後の項目の行）を探す。項目の間の空行ではリストは終わらない。
 * リストが始まっていなければ start を返す。
 * @param {string[]} lines
 * @param {number} start 項目名の行の位置
 * @returns {number}
 */
const findListEnd = (lines, start) => {
  let end = start
  for (let i = start + 1; i < lines.length; i++) {
    if (LIST_ITEM_REGEXP.test(lines[i])) end = i
    else if (lines[i].trim() !== '') break
  }
  return end
}

/**
 * 複数行にわたる文字列が終わる行（末尾が打ち消されていない `"` の行）を探す。無ければ start を返す。
 * @param {string[]} lines
 * @param {number} start 値が始まる行の位置
 * @returns {number}
 */
const findStringEnd = (lines, start) => {
  for (let i = start + 1; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (isUnescapedQuoteAt(trimmed, trimmed.length - 1)) return i
  }
  return start
}

/**
 * 複数行にわたる配列・オブジェクトが終わる行を探す。1行ずつ足して JSON として読めた行が終わり。
 * 読めないまま次の項目に来たら、複数行の値ではないので start を返す。
 * @param {string[]} lines
 * @param {number} start 値が始まる行の位置
 * @param {string} firstValue 値が始まる行の値
 * @returns {number}
 */
const findJsonEnd = (lines, start, firstValue) => {
  let joined = firstValue
  for (let i = start + 1; i < lines.length; i++) {
    if (KEY_REGEXP.test(lines[i])) return start
    joined += '\n' + lines[i]
    if (parsesAsJson(joined)) return i
  }
  return start
}

/**
 * 項目の値が、どの行まで続くかを答える。
 * @param {string[]} lines
 * @param {number} start 項目名の行の位置
 * @param {string} value 項目名の行に書かれた値
 * @returns {number} 値の最後の行の位置（1行の値なら start）
 */
const findValueEnd = (lines, start, value) => {
  if (value === '') return findListEnd(lines, start)
  if (parsesAsJson(value)) return start
  if (value.startsWith('"') && !hasUnescapedQuote(value, 1)) return findStringEnd(lines, start)
  if (value.startsWith('[') || value.startsWith('{')) return findJsonEnd(lines, start, value)
  return start
}

/**
 * フロントマターの中身の行を、項目と、項目でない行のまとまりに分ける。
 * @param {string[]} lines
 * @returns {(FrontmatterField|OtherLines)[]}
 */
const toSegments = (lines) => {
  const segments = []
  for (let i = 0; i < lines.length; i++) {
    const matched = lines[i].match(KEY_REGEXP)
    if (!matched) {
      const last = segments.at(-1)
      if (last?.kind === 'other') last.lines.push(lines[i])
      else segments.push({ kind: 'other', index: segments.length, lines: [lines[i]] })
      continue
    }
    const firstValue = lines[i].slice(lines[i].indexOf(':') + 1).trim()
    const end = findValueEnd(lines, i, firstValue)
    const valueLines = lines.slice(i, end + 1)
    segments.push({
      kind: 'field',
      index: segments.length,
      name: matched[1],
      value: [firstValue, ...valueLines.slice(1)].join('\n'),
      multiline: end > i,
      lines: valueLines,
    })
    i = end
  }
  return segments
}

/**
 * @vocab 項目分解器
 * @test tests/editor/frontmatterFieldSplitter.test.js
 * 記事の全文を、フロントマターの項目の並びと本文に分ける。
 * 項目ごとに、名前と、ファイルに書いてあるとおりの値を取り出す。
 * 複数行にわたる値（行頭記号のリスト、複数行の文字列・配列・オブジェクト）は、ひとまとまりの項目にする。
 * 開始区切りがあるのに終了区切りが無い記事は、項目に分けられない。
 * @param {string} content 記事の全文
 * @returns {SplitArticle | { splittable: false }}
 */
export function splitFrontmatterFields(content) {
  const opening = content.match(OPENING_REGEXP)
  if (!opening) return { splittable: true, head: '', segments: [], tail: '', body: content }
  const closer = opening[1] === '---' ? '\n---' : '\n-->'
  const start = opening[0].length
  const end = content.indexOf(closer, start)
  if (end === -1) return { splittable: false }
  const rest = content.slice(end + closer.length)
  // 終了区切りの直後の改行は、本文の欄には出さない
  const lineBreak = rest.match(/^\r?\n/)?.[0] ?? ''
  return {
    splittable: true,
    head: opening[0],
    segments: toSegments(content.slice(start, end).split('\n')),
    tail: closer + lineBreak,
    body: rest.slice(lineBreak.length),
  }
}
