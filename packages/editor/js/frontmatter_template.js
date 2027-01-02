import { toFieldDefinition } from './fieldDefinitionReader.js'

/**
 * `blog.json` の `frontmatter_templates` に並ぶ1件分。`path_prefix` が適用先のディレクトリ、
 * `fields` が挿入されるフロントマターの雛形にあたる。
 *
 * @vocab: テンプレート設定
 * @vocab: フロントマターテンプレート
 * @vocab: ディレクトリ
 *
 * `fields` の値は #項目の定義 。既定値だけを書く今までの書き方（文字列）と、
 * 型・値が複数あるか・既定値を項目ごとにまとめた書き方（オブジェクト）の、どちらでもよい。
 *
 * @typedef {{ path_prefix: string, fields: Object.<string, import('./fieldDefinitionReader.js').FieldDefinitionConfig> }} FrontmatterTemplateConfig
 */

/**
 * ファイルパスにマッチするフロントマターテンプレート設定を選択する。
 * 複数マッチする場合は最も長いプレフィックスを優先する。
 *
 * @vocab: テンプレートマッチャー
 * @test: tests/editor/editor-frontmatter-template.test.js
 *
 * @param {string} filePath - 新規ファイルのパス（例: "book/my-book.md"）
 * @param {FrontmatterTemplateConfig[]} templates - テンプレート設定の配列
 * @returns {FrontmatterTemplateConfig|null} マッチした設定、またはnull
 */
export function matchTemplate(filePath, templates) {
  if (!filePath || !templates || templates.length === 0) {
    return null
  }
  let best = null
  for (const tmpl of templates) {
    if (filePath.startsWith(tmpl.path_prefix)) {
      if (!best || tmpl.path_prefix.length > best.path_prefix.length) {
        best = tmpl
      }
    }
  }
  return best
}

/**
 * フロントマターテンプレート設定をフロントマター文字列に変換する。
 * title はファイル名から自動生成する（fields に title がある場合でもファイル名を優先）。
 * 項目ごとにまとめた定義で書かれた項目は、その既定値を値にする（既定値が無ければ空）。
 *
 * @vocab: テンプレートインジェクター
 * @vocab: フロントマターテンプレート
 * @test: tests/editor/editor-frontmatter-template.test.js
 *
 * @param {FrontmatterTemplateConfig} template - マッチしたテンプレート設定
 * @param {string} baseName - ファイル名（拡張子・ディレクトリなし、例: "my-book"）
 * @returns {string} `---\n...\n---\n` 形式のフロントマター文字列
 */
export function buildFrontmatterString(template, baseName) {
  // 項目ごとにまとめた定義（型・既定値）からは、既定値だけを取り出す
  const fields = Object.fromEntries(
    Object.entries(template.fields ?? {}).map(([key, config]) => [key, toFieldDefinition(config).default]))
  // title はファイル名から自動生成
  fields.title = baseName

  const lines = Object.entries(fields).map(([key, value]) => `${key}: ${value}`)
  return `---\n${lines.join('\n')}\n---\n`
}

/**
 * ファイルパスとテンプレート設定一覧からフロントマター文字列を生成する。
 * マッチするテンプレートがない場合は null を返す。
 *
 * @vocab: フロントマターテンプレートローダー
 * @test: tests/editor/editor-frontmatter-template.test.js
 *
 * @param {string} filePath - 新規ファイルのパス（例: "book/my-book.md"）
 * @param {FrontmatterTemplateConfig[]} templates - テンプレート設定の配列
 * @returns {string|null} フロントマター文字列、またはマッチしない場合は null
 */
export function loadFrontmatterTemplate(filePath, templates) {
  const matched = matchTemplate(filePath, templates)
  if (!matched) return null
  const baseName = filePath.split('/').pop().replace(/\.[^.]+$/, '')
  return buildFrontmatterString(matched, baseName)
}
