/**
 * @typedef {import('./frontmatterFieldSplitter.js').SplitArticle} SplitArticle
 * @typedef {import('./frontmatterFieldSplitter.js').FrontmatterField} FrontmatterField
 */

/**
 * 書き換えた値で、項目の行を作りなおす。改行の書き方（CRLF）は、もとの行に合わせる。
 * @param {FrontmatterField} field
 * @param {string} value
 * @returns {string}
 */
const rewriteLine = (field, value) => {
  const lineEnd = field.lines[0].endsWith('\r') ? '\r' : ''
  return value === '' ? `${field.name}:${lineEnd}` : `${field.name}: ${value}${lineEnd}`
}

/**
 * @vocab 項目書き戻し器
 * @test tests/editor/frontmatterFieldWriter.test.js
 * 項目の欄で書き換えた値と本文から、記事の全文を組み立てなおす。
 * 書き換えた項目の行だけを差し替える。もとと同じ値の項目、複数行にわたる項目、
 * 項目でない行は、書いてあったとおりに残す。
 * @param {SplitArticle} split #項目分解器 が分けた結果
 * @param {Record<number, string>} edits 項目の位置（index）ごとの、欄に入っている値
 * @param {string} body 本文
 * @returns {string} 記事の全文
 */
export function composeArticle(split, edits, body) {
  const lines = split.segments.flatMap(segment => {
    const edited = segment.kind === 'field' && !segment.multiline ? edits[segment.index] : undefined
    return edited === undefined || edited === segment.value ? segment.lines : [rewriteLine(segment, edited)]
  })
  // フロントマターの閉じで終わっている記事に本文を書き足すときは、改行をはさむ
  const needsBreak = split.tail !== '' && !split.tail.endsWith('\n') && body !== ''
  return split.head + lines.join('\n') + split.tail + (needsBreak ? '\n' : '') + body
}
