/**
 * 欄の形。'text' が1行の文字の欄、'number' が数字用の欄、'checkbox' がチェックボックス、'date' が日付用の欄。
 * @typedef {'text'|'number'|'checkbox'|'date'} FieldControl
 */

/**
 * 型ひとつ分の決まり。
 * - control: 欄の形
 * - canRead: ファイルに書いてある文字（前後の空白を除いたもの）が、この型の値として読めるか
 * - toFieldValue: ファイルに書いてある文字を、欄の値にする（チェックボックスでは、チェックの有無）
 * - toFileText: 欄の値を、ファイルに書く文字にする
 * - completionTarget: この型の欄で働く #補完対象 の名前（働かなければ null）
 * - multiple: 値を何個も並べられるか
 * - isListValue: 並んでいる値（ファイルから読んだ値）が、この型の値か
 * - toListValue: 足す欄の文字を、並びの値（ファイルに書く値）にする
 * - image: 値に画像の見た目を添えるか
 * - imageDrop: 欄が、手元の画像のドロップを受けるか
 * @typedef {{ control: FieldControl, canRead: (text: string) => boolean,
 *             toFieldValue: (text: string) => string|boolean, toFileText: (value: string|boolean) => string,
 *             completionTarget: string|null, multiple: boolean,
 *             isListValue: (value: unknown) => boolean, toListValue: (text: string) => string|number,
 *             image: boolean, imageDrop: boolean }} FieldTypeRule
 */

/** 書いてあるとおりの文字を、そのまま欄に出し、そのままファイルに書く型の決まり */
const asWritten = {
  control: 'text',
  canRead: () => true,
  toFieldValue: (text) => text,
  toFileText: (value) => String(value),
  completionTarget: null,
  multiple: true,
  isListValue: (value) => typeof value === 'string',
  toListValue: (text) => text,
  image: false,
  imageDrop: false,
}

/**
 * 年-月-日の形で、実在する日かを調べる（2月31日のように、暦に無い日は読めないものとする）。
 * @param {string} text
 * @returns {boolean}
 */
const isCalendarDate = (text) => {
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return false
  const [year, month, day] = match.slice(1).map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/**
 * 用意されている型。型を足すときは、ここに1件足す。
 * @type {Record<string, FieldTypeRule>}
 */
const FIELD_TYPES = {
  string: asWritten,
  image: { ...asWritten, completionTarget: 'image', image: true, imageDrop: true },
  number: {
    ...asWritten,
    control: 'number',
    // 数字用の欄で打てる書き方（小数、指数）を読む。サイトを作る側でも数字として読まれる書き方に限る
    canRead: (text) => /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(text),
    toFieldValue: (text) => text.trim(),
    isListValue: (value) => typeof value === 'number',
    toListValue: (text) => Number(text),
  },
  boolean: {
    ...asWritten,
    control: 'checkbox',
    canRead: (text) => text === 'true' || text === 'false',
    toFieldValue: (text) => text.trim() === 'true',
    toFileText: (value) => value === true ? 'true' : 'false',
    multiple: false,
  },
  date: {
    ...asWritten,
    control: 'date',
    canRead: isCalendarDate,
    toFieldValue: (text) => text.trim(),
  },
}

/**
 * 型の名前から、その型の決まりを引く。知らない型は、文字列と同じに扱う。
 * @param {string} typeName
 * @returns {FieldTypeRule}
 */
const ruleOf = (typeName) => Object.hasOwn(FIELD_TYPES, typeName) ? FIELD_TYPES[typeName] : FIELD_TYPES.string

/**
 * @vocab 項目の型レジストリ
 * @test tests/editor/fieldTypeRegistry.test.js
 * 用意されている #項目の型 の名前を、挙げる。
 * @returns {string[]}
 */
export function fieldTypeNames() {
  return Object.keys(FIELD_TYPES)
}

/**
 * @vocab 項目の型レジストリ
 * @test tests/editor/fieldTypeRegistry.test.js
 * 用意されている #項目の型 の名前かどうかを答える。
 * @param {unknown} typeName
 * @returns {boolean}
 */
export function isKnownFieldType(typeName) {
  return typeof typeName === 'string' && Object.hasOwn(FIELD_TYPES, typeName)
}

/**
 * @vocab 項目の型レジストリ
 * @test tests/editor/fieldTypeRegistry.test.js
 * 型の名前から、その型の欄の形を答える。
 * @param {string} typeName
 * @returns {FieldControl}
 */
export function controlOf(typeName) {
  return ruleOf(typeName).control
}

/**
 * @vocab 項目の型レジストリ
 * @test tests/editor/fieldTypeRegistry.test.js
 * ファイルに書いてある文字が、その型の値として読めるかを見分ける。
 * 何も書いていない値は、どの型でも読める（空の欄になる）。
 * @param {string} typeName
 * @param {string} text ファイルに書いてある文字
 * @returns {boolean}
 */
export function canRead(typeName, text) {
  const trimmed = text.trim()
  return trimmed === '' || ruleOf(typeName).canRead(trimmed)
}

/**
 * @vocab 項目の型レジストリ
 * @test tests/editor/fieldTypeRegistry.test.js
 * ファイルに書いてある文字を、その型の欄の値にする。チェックボックスになる型では、チェックの有無を答える。
 * @param {string} typeName
 * @param {string} text ファイルに書いてある文字（その型の値として読めるもの）
 * @returns {string|boolean}
 */
export function toFieldValue(typeName, text) {
  return ruleOf(typeName).toFieldValue(text)
}

/**
 * @vocab 項目の型レジストリ
 * @test tests/editor/fieldTypeRegistry.test.js
 * 欄の値を、ファイルに書く文字にする。
 * @param {string} typeName
 * @param {string|boolean} value 欄の値（チェックボックスでは、チェックの有無）
 * @returns {string}
 */
export function toFileText(typeName, value) {
  return ruleOf(typeName).toFileText(value)
}

/**
 * @vocab 項目の型レジストリ
 * @test tests/editor/fieldTypeRegistry.test.js
 * その型の欄で働く #補完対象 の名前を答える。補完の働かない型には null を答える。
 * @param {string} typeName
 * @returns {string|null}
 */
export function completionTargetOf(typeName) {
  return ruleOf(typeName).completionTarget
}

/**
 * @vocab 項目の型レジストリ
 * @test tests/editor/fieldTypeRegistry.test.js
 * その型の値を、何個も並べられるか（ #値が複数ある項目 にできるか）を答える。
 * @param {string} typeName
 * @returns {boolean}
 */
export function allowsMultiple(typeName) {
  return ruleOf(typeName).multiple
}

/**
 * @vocab 項目の型レジストリ
 * @test tests/editor/fieldTypeRegistry.test.js
 * 並んでいる値（ #値が複数ある項目 の、ファイルから読んだ値ひとつ）が、その型の値かを見分ける。
 * 数字の型の並びには数字が、ほかの型の並びには文字が並ぶ。
 * @param {string} typeName
 * @param {unknown} value
 * @returns {boolean}
 */
export function isListValue(typeName, value) {
  return ruleOf(typeName).isListValue(value)
}

/**
 * @vocab 項目の型レジストリ
 * @test tests/editor/fieldTypeRegistry.test.js
 * 足す欄の文字を、その型の並びの値（ファイルに書く値）にする。数字の型では数字になる。
 * @param {string} typeName
 * @param {string} text 足す欄の文字（その型の値として読めるもの）
 * @returns {string|number}
 */
export function toListValue(typeName, text) {
  return ruleOf(typeName).toListValue(text)
}

/**
 * @vocab 項目の型レジストリ
 * @test tests/editor/fieldTypeRegistry.test.js
 * その型の値に、画像の見た目を添えるかを答える。
 * @param {string} typeName
 * @returns {boolean}
 */
export function showsImage(typeName) {
  return ruleOf(typeName).image
}

/**
 * @vocab 項目の型レジストリ
 * @test tests/editor/fieldTypeRegistry.test.js
 * その型の欄が、手元の画像のドロップを受けるかを答える。
 * @param {string} typeName
 * @returns {boolean}
 */
export function acceptsImageDrop(typeName) {
  return ruleOf(typeName).imageDrop
}
