import { matchTemplate } from './frontmatter_template.js'

/**
 * 項目の種類。'image' が画像、'category' がカテゴリー、'template' がテンプレート名。
 * @typedef {'image'|'category'|'template'} FieldKind
 */

const KINDS = ['image', 'category', 'template']

/**
 * @vocab 項目の種類判定器
 * @test tests/editor/fieldKindResolver.test.js
 * 記事のパスと項目名から、その項目の #項目の種類 を答える。
 * #テンプレート設定 のうち記事のパスに合うもの（ #テンプレートマッチャー と同じ選び方）の
 * `kinds` に書かれた種類を当てる。決められていない項目、知らない種類には「無し」と答える。
 * @param {string} articlePath 記事のパス（例: "book/my-book.md"）
 * @param {string} fieldName 項目の名前
 * @param {(import('./frontmatter_template.js').FrontmatterTemplateConfig & { kinds?: Record<string, string> })[]} templates
 * @returns {FieldKind|null}
 */
export function resolveFieldKind(articlePath, fieldName, templates) {
  const kind = matchTemplate(articlePath, templates)?.kinds?.[fieldName]
  return KINDS.includes(kind) ? kind : null
}
