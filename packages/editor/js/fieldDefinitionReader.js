import { matchTemplate } from './frontmatter_template.js'
import { fieldTypeNames, isKnownFieldType, allowsMultiple } from './fieldTypeRegistry.js'

/**
 * 項目の型の名前。用意されている型は #項目の型レジストリ が持つ（'string' が文字列＝型の指定なし）。
 * @typedef {string} FieldType
 */

/**
 * @vocab 項目の定義
 * ある項目について、型・値が複数あるかどうか・既定値をまとめたもの。
 * problems は、設定の読めない書き方（知らない型など）。無ければ空。
 * @typedef {{ type: FieldType, multiple: boolean, default: string, problems: string[] }} FieldDefinition
 */

/**
 * `blog.json` に書かれた、項目ひとつ分の定義。
 * 文字列なら既定値だけを書いた今までの書き方、オブジェクトなら項目ごとにまとめた書き方。
 * @typedef {string | { type?: string, multiple?: boolean, default?: unknown }} FieldDefinitionConfig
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
 * @vocab 項目定義読み取り器
 * @test tests/editor/fieldDefinitionReader.test.js
 * 設定に書かれた項目ひとつ分を、 #項目の定義 として読む。
 * 既定値だけを書いた今までの書き方（項目名: 既定値）は、型の指定が無い定義になる。
 * 型を書いていない・知らない型（ #項目の型レジストリ に無い型）のときは文字列、`multiple` を書いていなければ値は1つとする。
 * 読めない書き方（知らない型、true / false でない `multiple`、値を何個も並べられない型への `multiple`）は、
 * 定義に添えて答え（problems）、warn でも知らせたうえで、上の扱いにする。
 * @param {FieldDefinitionConfig|undefined} config 設定に書かれた項目ひとつ分（設定に無い項目は undefined）
 * @param {(message: string) => void} [warn] 読めない書き方を知らせる先（渡さなければ知らせない）
 * @returns {FieldDefinition}
 */
export function toFieldDefinition(config, warn = () => {}) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    return { type: 'string', multiple: false, default: toDefaultText(config), problems: [] }
  }
  /** @type {string[]} */
  const problems = []
  const known = isKnownFieldType(config.type)
  const type = known ? config.type : 'string'
  if (config.type !== undefined && !known) {
    problems.push(`知らない型 ${JSON.stringify(config.type)} が書かれています（使える型: ${fieldTypeNames().join(', ')}）。文字列として扱います`)
  }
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
