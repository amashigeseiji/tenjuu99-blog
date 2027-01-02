import { matchTemplate } from './frontmatter_template.js'
import { fieldTypeNames, isKnownFieldType, allowsMultiple, choosesFromOptions } from './fieldTypeRegistry.js'

/**
 * 項目の型の名前。用意されている型は #項目の型レジストリ が持つ（'string' が文字列＝型の指定なし）。
 * @typedef {string} FieldType
 */

/**
 * @vocab 項目の定義
 * ある項目について、型・値が複数あるかどうか・既定値・ #選択肢 をまとめたもの。
 * options は、選択の型の項目の選択肢（文字の並び）。選択の型でなければ空。
 * problems は、設定の読めない書き方（知らない型など）。無ければ空。
 * @typedef {{ type: FieldType, multiple: boolean, default: string, options: string[], problems: string[] }} FieldDefinition
 */

/**
 * `blog.json` に書かれた、項目ひとつ分の定義。
 * 文字列なら既定値だけを書いた今までの書き方、オブジェクトなら項目ごとにまとめた書き方。
 * @typedef {string | { type?: string, multiple?: boolean, default?: unknown, options?: unknown }} FieldDefinitionConfig
 */

/** 設定の読めない書き方を、書いた人が気づけるようコンソールに出す */
const warnToConsole = (message) => console.warn(message)

/**
 * 設定に書かれた既定値を、ファイルに書く文字にする。文字列はそのまま、書かれていなければ空、
 * それ以外（数字、true / false、配列など）は JSON の書き方にする。
 * @param {unknown} value
 * @returns {string}
 */
const toDefaultText = (value) => {
  if (typeof value === 'string') return value
  return value === undefined || value === null ? '' : JSON.stringify(value)
}

/**
 * 設定に書かれたものを、 #選択肢 （文字の並び）として読む。数字は文字に直す。
 * 空の選択肢（空白だけのものも同じ）は、書かれた位置のまま、選択肢の1つとして読む（何も入れないことを選べる、という意味になる）。
 * 同じ選択肢の2つ目からは、並びに入れず、problems に添える。
 * 文字か数字の並びでないとき、空でない選択肢が1つも無いときは、読めないものとして null を答える。
 * @param {unknown} options
 * @returns {{ options: string[], problems: string[] }|null}
 */
const readOptions = (options) => {
  if (!Array.isArray(options) || !options.every(option => typeof option === 'string' || typeof option === 'number')) return null
  const texts = options.map(option => (String(option).trim() === '' ? '' : String(option)))
  const usable = [...new Set(texts)]
  if (usable.every(text => text === '')) return null
  /** @type {string[]} */
  const problems = []
  if (usable.length < texts.length) problems.push('options に同じ選択肢が2回書かれています。1つにまとめて扱います')
  return { options: usable, problems }
}

/**
 * @vocab 項目定義読み取り器
 * @test tests/editor/fieldDefinitionReader.test.js
 * 設定に書かれた項目ひとつ分を、 #項目の定義 として読む。
 * 既定値だけを書いた今までの書き方（項目名: 既定値）は、型の指定が無い定義になる。
 * 型を書いていない・知らない型（ #項目の型レジストリ に無い型）のときは文字列、`multiple` を書いていなければ値は1つとする。
 * 選択の型（選択肢から選ぶ欄になる型）の項目は、`options` に書かれた #選択肢 を、文字の並びとして読む（数字は文字に直す）。
 * `options` に書かれた空の選択肢は、選択肢の1つとして読む（書いてあれば、 #作成者 は何も入れないことを選べる）。
 * 読めない書き方（知らない型、true / false でない `multiple`、値を何個も並べられない型への `multiple`、
 * 選択肢の無い・選択肢として読めない選択の型、同じ選択肢、選択の型でない項目への `options`）は、
 * 定義に添えて答え（problems）、warn でも知らせたうえで、上の扱いにする（選択肢を読めない選択の型は、文字列とする）。
 * @param {FieldDefinitionConfig|undefined} config 設定に書かれた項目ひとつ分（設定に無い項目は undefined）
 * @param {(message: string) => void} [warn] 読めない書き方を知らせる先（渡さなければ知らせない）
 * @returns {FieldDefinition}
 */
export function toFieldDefinition(config, warn = () => {}) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    return { type: 'string', multiple: false, default: toDefaultText(config), options: [], problems: [] }
  }
  /** @type {string[]} */
  const problems = []
  const known = isKnownFieldType(config.type)
  if (config.type !== undefined && !known) {
    problems.push(`知らない型 ${JSON.stringify(config.type)} が書かれています（使える型: ${fieldTypeNames().join(', ')}）。文字列として扱います`)
  }
  const chooses = known && choosesFromOptions(config.type)
  const read = chooses ? readOptions(config.options) : null
  if (chooses && !read) {
    problems.push(`${config.type} の型には、options に選択肢（文字か数字）を1つ以上並べて書きます。文字列として扱います`)
  }
  if (read) problems.push(...read.problems)
  if (!chooses && config.options !== undefined) {
    problems.push('options（選択肢）は、選択肢から選ぶ型（select）の項目でだけ使えます。この項目では使いません')
  }
  const type = known && (!chooses || read) ? config.type : 'string'
  if (config.multiple !== undefined && typeof config.multiple !== 'boolean') {
    problems.push(`multiple に ${JSON.stringify(config.multiple)} が書かれています（true か false で書きます）。値は1つとして扱います`)
  }
  if (config.multiple === true && !allowsMultiple(type)) {
    problems.push(`${type} の型は、値を何個も並べられません（multiple は使えません）。値は1つとして扱います`)
  }
  problems.forEach(problem => warn(problem))
  return {
    type,
    multiple: config.multiple === true && allowsMultiple(type),
    default: toDefaultText(config.default),
    options: read ? read.options : [],
    problems,
  }
}

/**
 * @vocab 項目定義読み取り器
 * @test tests/editor/fieldDefinitionReader.test.js
 * 記事のパスと項目名から、その項目の #項目の定義 を答える。
 * #テンプレート設定 のうち記事のパスに合うもの（ #テンプレートマッチャー と同じ選び方。
 * 新規作成のときに使われるのと同じ1件）の `fields` から読む。
 * 設定に無い項目、合う設定の無い記事には「型の指定なし・値は1つ」と答える。
 * 設定の読めない書き方は、定義に添えて答えるほか、どの設定のどの項目かを添えて warn で知らせる（既定ではブラウザのコンソール）。
 * @param {string} articlePath 記事のパス（例: "book/my-book.md"）
 * @param {string} fieldName 項目の名前
 * @param {import('./frontmatter_template.js').FrontmatterTemplateConfig[]} templates
 * @param {(message: string) => void} [warn]
 * @returns {FieldDefinition}
 */
export function readFieldDefinition(articlePath, fieldName, templates, warn = warnToConsole) {
  const template = matchTemplate(articlePath, templates)
  const fields = template?.fields
  return toFieldDefinition(
    fields && Object.hasOwn(fields, fieldName) ? fields[fieldName] : undefined,
    (message) => warn(`[frontmatter_templates] ${template.path_prefix} の ${fieldName}: ${message}`),
  )
}
