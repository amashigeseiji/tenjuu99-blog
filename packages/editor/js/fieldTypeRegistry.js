/**
 * 欄の形。'text' が1行の文字の欄、'number' が数字用の欄、'checkbox' がチェックボックス、'date' が日付用の欄、
 * 'select' が #選択肢 から選ぶ欄（選択肢は、型ではなく #項目の定義 が持つ）。
 * @typedef {'text'|'number'|'checkbox'|'date'|'select'} FieldControl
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
 * - chooses: 欄に入れる値を、 #項目の定義 の #選択肢 から選ぶ型か
 * - hierarchy: ファイルには階層の並びとして書かれる値を、階層をつないだ1行の欄で出す型の、階層どうしを区切る記号
 *   （そういう型でなければ null）
 * @typedef {{ control: FieldControl, canRead: (text: string) => boolean,
 *             toFieldValue: (text: string) => string|boolean, toFileText: (value: string|boolean) => string,
 *             completionTarget: string|null, multiple: boolean,
 *             isListValue: (value: unknown) => boolean, toListValue: (text: string) => string|number,
 *             image: boolean, imageDrop: boolean, chooses: boolean,
 *             hierarchy: { separator: string }|null }} FieldTypeRule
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
  chooses: false,
  hierarchy: null,
}

/** カテゴリーの型の欄で、階層どうしを区切る記号 */
const CATEGORY_SEPARATOR = '>'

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
 * 数字用の欄の値を、ファイルに書く文字にする。
 * サイトを作る側が数字として読める書き方（1.0、1e5 など）は、打ったとおりに書く。
 * 数字用の欄では打てるが、サイトを作る側では数字として読めない書き方（01、.5 など）は、読める書き方に直す。
 * 空と、数字でない文字は、そのまま書く。
 * @param {string|boolean} value
 * @returns {string}
 */
const numberToFileText = (value) => {
  const text = String(value).trim()
  if (text === '') return text
  try {
    if (typeof JSON.parse(text) === 'number') return text
  } catch (e) {
    // サイトを作る側では数字として読めない書き方。下で直す
  }
  const number = Number(text)
  return Number.isFinite(number) ? String(number) : text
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
    toFileText: numberToFileText,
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
  // ファイルには階層の並び（ #カテゴリーパス ）として書かれ、欄では階層をつないだ1行になる
  category: {
    ...asWritten,
    // canRead が相手にするのは、1つの文字として書かれた値。カテゴリーの値は階層の並びなので、
    // 1つの文字として書かれていたら、この型としては読めない（使い手が、型の指定が無い項目と同じ欄で、その旨を添えて出す）。
    // 階層の並びとして読めた値と、何も書いていない値は、使い手が階層をつないだ1行の欄で出すので、ここには来ない
    canRead: () => false,
    completionTarget: 'category',
    // サイトを作る側は、配列を1つのカテゴリーパスとして読む。1つの記事に付くカテゴリーパスは1つ
    multiple: false,
    // 階層の名前は、文字か数字（サイトを作る側は、数字を文字に直して名前として読む）。
    // 1行につなぐと読み戻せない名前（空の名前、区切りの記号を含む名前）は、階層の値としない
    isListValue: (value) => typeof value === 'number'
      || (typeof value === 'string' && value.trim() !== '' && !value.includes(CATEGORY_SEPARATOR)),
    hierarchy: { separator: CATEGORY_SEPARATOR },
  },
  // #選択肢 から選ぶ欄になる。選んだ値は、そのままの文字でファイルに書く。
  // どんな文字もこの型の値として読む。選択肢に無い値も、使い手（ #フォーム描画器 ）が選ぶ欄のまま出す
  select: {
    ...asWritten,
    control: 'select',
    chooses: true,
    // 選択肢は文字として比べるので、ファイルに数字で並んでいる値も、この型の値として読む
    isListValue: (value) => typeof value === 'string' || typeof value === 'number',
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

/**
 * @vocab 項目の型レジストリ
 * @test tests/editor/fieldTypeRegistry.test.js
 * その型が、欄に入れる値を #選択肢 から選ぶ型か（ #項目の定義 に選択肢が要る型か）を答える。
 * @param {string} typeName
 * @returns {boolean}
 */
export function choosesFromOptions(typeName) {
  return ruleOf(typeName).chooses
}

/**
 * @vocab 項目の型レジストリ
 * @test tests/editor/fieldTypeRegistry.test.js
 * その型の値（ファイルには階層の並びとして書かれる値）を、階層をつないだ1行の欄で出すかを答える。
 * @param {string} typeName
 * @returns {boolean}
 */
export function showsAsHierarchy(typeName) {
  return ruleOf(typeName).hierarchy !== null
}

/**
 * 階層をつないだ1行の欄で出す型の、階層どうしを区切る記号を引く。
 * @param {string} typeName
 * @returns {string}
 */
const separatorOf = (typeName) => {
  const { hierarchy } = ruleOf(typeName)
  if (!hierarchy) throw new Error(`${typeName} は、階層をつないだ1行の欄で出す型ではありません`)
  return hierarchy.separator
}

/**
 * @vocab 項目の型レジストリ
 * @test tests/editor/fieldTypeRegistry.test.js
 * 階層の並びを、階層をつないだ1行の文字（`Book > Art > Painting`）にする。数字の名前は、文字に直してつなぐ。
 * @param {string} typeName 階層をつないだ1行の欄で出す型
 * @param {(string|number)[]} levels 階層の並び（その型の値として見分けられたもの）
 * @returns {string}
 */
export function hierarchyToText(typeName, levels) {
  return levels.join(` ${separatorOf(typeName)} `)
}

/**
 * @vocab 項目の型レジストリ
 * @test tests/editor/fieldTypeRegistry.test.js
 * 階層をつないだ1行の文字を、階層の並びにする。打ちかけで名前の無い階層は、並びに入れない。
 * @param {string} typeName 階層をつないだ1行の欄で出す型
 * @param {string} text 欄の文字
 * @returns {string[]}
 */
export function textToHierarchy(typeName, text) {
  return text.split(separatorOf(typeName)).map(level => level.trim()).filter(level => level !== '')
}

/**
 * @vocab 項目の型レジストリ
 * @test tests/editor/fieldTypeRegistry.test.js
 * 欄の文字が、階層をつないで打っている途中のものか（区切りの記号を打っているか）を見分ける。
 * @param {string} typeName 階層をつないだ1行の欄で出す型
 * @param {string} text 欄の文字
 * @returns {boolean}
 */
export function isTypingHierarchy(typeName, text) {
  return text.includes(separatorOf(typeName))
}

/**
 * @vocab 項目の型レジストリ
 * @test tests/editor/fieldTypeRegistry.test.js
 * 階層をつないで打っている途中の文字が、階層の並びの先頭から合うかを見分ける（大文字小文字は区別しない）。
 * 打ち終えた階層（区切りの記号より前）は名前がそのまま合い、打ちかけの最後の階層は名前の先頭に合えばよい。
 * @param {string} typeName 階層をつないだ1行の欄で出す型
 * @param {string} text 欄の文字
 * @param {(string|number)[]} levels 階層の並び
 * @returns {boolean}
 */
export function matchesTypedHierarchy(typeName, text, levels) {
  const typed = text.split(separatorOf(typeName)).map(level => level.trim().toLowerCase())
  if (typed.length > levels.length) return false
  const names = levels.map(level => String(level).toLowerCase())
  const last = typed.length - 1
  return typed.slice(0, last).every((name, i) => name === names[i]) && names[last].startsWith(typed[last])
}
