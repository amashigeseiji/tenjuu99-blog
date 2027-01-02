import { allData, config } from '@tenjuu99/blog'

let categoryTreeCache = null

/**
 * カテゴリー配列を、カテゴリー名として使える要素だけに整える
 *
 * - 空文字・空白だけの文字列は取り除く
 * - 数値は文字列に直して使う（`2024` → `"2024"`）
 * - それ以外（`null`・真偽値・オブジェクト・配列など）は取り除く
 *
 * 取り除いた要素の前後はそのままつなげる（`["Art", "", "Painting"]` → `["Art", "Painting"]`）。
 * 配列でない値には空配列を返す。
 * @param {*} category - フロントマターの `category` の値
 * @returns {string[]} 整えたカテゴリーパス
 */
// @vocab: カテゴリーパス
// @vocab: カテゴリー
// @test: tests/category/category-tree.test.js
export function normalizeCategoryPath(category) {
  if (!Array.isArray(category)) {
    return []
  }

  const normalized = []
  for (const item of category) {
    const name = typeof item === 'number' ? String(item) : item
    if (typeof name === 'string' && name.trim() !== '') {
      normalized.push(name)
    }
  }
  return normalized
}

/**
 * 設定から、カテゴリーシステムの並びを取り出す
 *
 * `categories`（配列）があればそれを、無ければ `category`（単数、後方互換）を1つのカテゴリーシステムとして使う。
 * どちらも無ければ空配列を返す。
 * @param {Object} conf - 設定オブジェクト
 * @returns {Object[]} カテゴリーシステムごとの設定
 */
// @vocab: カテゴリーシステム
// @test: tests/category/category-tree.test.js
export function categorySystemsOf(conf) {
  if (conf?.categories) {
    return conf.categories
  }
  return conf?.category ? [conf.category] : []
}

/**
 * ページが、カテゴリーシステムの対象範囲に入るかを判定する
 *
 * `path_filter` がページ名の先頭に合えば入る。`path_filter` が空・未設定なら全ページが入る。
 * @param {string} pageName - ページ名（例: `book/after-rain`）
 * @param {Object} categoryConfig - 単一カテゴリー設定オブジェクト
 * @returns {boolean} 対象範囲に入るなら true
 */
// @vocab: カテゴリーシステム
// @test: tests/category/category-tree.test.js
export function isInCategorySystem(pageName, categoryConfig) {
  return pageName.startsWith(categoryConfig.path_filter || '')
}

/**
 * ページをカテゴリーに数えるかを判定する
 *
 * `category` が配列で指定されていて、かつ `index: false` でないページだけを数える。
 * `preview: true` のページは `index: false` になるので、ここで除かれる。
 * `index` を持たないページは数える（`false` と明示されたものだけを除く）。
 * カテゴリー名として使える要素が1つもないページ（`category: [""]` など）は数えない。
 * @param {Object} page - ページデータ
 * @returns {boolean} カテゴリーに数えるなら true
 */
// @vocab: カテゴリー
// @vocab: ページ
// @test: tests/category/category-tree.test.js
function belongsToCategory(page) {
  return page.index !== false && normalizeCategoryPath(page.category).length > 0
}

/**
 * カテゴリーツリーを構築する
 *
 * `index: false` のページは数えない。そのページしか属さないカテゴリーはツリーに現れない。
 * カテゴリー配列の空文字などは取り除いてから数える。`max_depth` は取り除いた後に適用する。
 * @param {Object} allData - 全ページデータ
 * @param {Object} config - 設定オブジェクト
 * @returns {Object} カテゴリーツリー
 */
// @vocab: カテゴリーシステム
// @vocab: カテゴリー
// @vocab: カテゴリーパス
// @vocab: サブカテゴリー
// @test: tests/category/category-tree.test.js
export function buildCategoryTree(data = allData, conf = config) {
  const tree = {}
  const urlCase = conf.category?.url_case || 'lower'
  const urlSeparator = conf.category?.url_separator || '-'
  const rawUrlPrefix = conf.category?.url_prefix || ''
  const urlPrefix = rawUrlPrefix
    ? '/' + rawUrlPrefix.replace(/^\/+|\/+$/g, '')
    : ''
  const maxDepth = conf.category?.max_depth || 3

  for (const [name, page] of Object.entries(data)) {
    if (!belongsToCategory(page)) {
      continue
    }

    const categoryPath = normalizeCategoryPath(page.category).slice(0, maxDepth)
    let currentPath = urlPrefix

    for (let i = 0; i < categoryPath.length; i++) {
      const category = categoryPath[i]
      let categoryUrl = urlCase === 'lower' ? category.toLowerCase() : category
      categoryUrl = categoryUrl.replace(/\s+/g, urlSeparator)
      currentPath += `/${categoryUrl}`

      if (!tree[currentPath]) {
        tree[currentPath] = {
          title: category,
          path: categoryPath.slice(0, i + 1),
          pages: [],
          children: {}
        }
      }

      tree[currentPath].pages.push(name)
    }
  }

  // children を計算
  for (const [url, node] of Object.entries(tree)) {
    const depth = node.path.length
    for (const [childUrl, childNode] of Object.entries(tree)) {
      if (childNode.path.length === depth + 1 && childUrl.startsWith(url + '/')) {
        node.children[childUrl] = childNode
      }
    }
  }

  return tree
}

/**
 * カテゴリーツリーを取得する（キャッシュあり）
 * @returns {Object} カテゴリーツリー
 */
export function getCategoryTree() {
  if (!categoryTreeCache) {
    categoryTreeCache = buildCategoryTree()
  }
  return categoryTreeCache
}

/**
 * 特定のカテゴリーに所属するページを取得する（完全一致）
 *
 * `index: false` のページは返さない。
 * ページ側・引数側とも、カテゴリー配列の空文字などを取り除いてから比べる。
 * @param {Array} categoryPath - カテゴリーパス（例: ["Art", "Painting"]）
 * @param {Object} data - 全ページデータ（省略時は allData）
 * @returns {Array} ページデータの配列
 */
// @vocab: カテゴリーパス
// @vocab: カテゴリー
// @vocab: ページ
// @test: tests/category/category-tree.test.js
export function getCategoryPages(categoryPath, data = allData) {
  const pages = []
  const target = JSON.stringify(normalizeCategoryPath(categoryPath))

  for (const [name, page] of Object.entries(data)) {
    if (!belongsToCategory(page)) {
      continue
    }

    if (JSON.stringify(normalizeCategoryPath(page.category)) === target) {
      pages.push(page)
    }
  }

  return pages
}

/**
 * 特定のカテゴリーに所属するページを再帰的に取得する（サブカテゴリー含む）
 *
 * `index: false` のページは返さない。
 * ページ側・引数側とも、カテゴリー配列の空文字などを取り除いてから比べる。
 * 空配列を渡すと、カテゴリーに数える全ページを返す。
 * 使える要素が1つも残らない引数（`[""]` など）には、空配列を返す。
 * @param {Array} categoryPath - カテゴリーパス（例: ["Art"]）
 * @param {Object} data - 全ページデータ（省略時は allData）
 * @returns {Array} ページデータの配列
 */
// @vocab: サブカテゴリー
// @vocab: カテゴリーパス
// @vocab: ページ
// @test: tests/category/category-tree.test.js
export function getCategoryPagesRecursive(categoryPath, data = allData) {
  const pages = []
  const target = normalizeCategoryPath(categoryPath)

  // 空でない引数から使える要素が1つも残らない場合（[""] など）は、どのカテゴリーも指していない。
  // 空配列として全カテゴリーのページを返してしまわないよう、ここで打ち切る。
  if (target.length === 0 && Array.isArray(categoryPath) && categoryPath.length > 0) {
    return pages
  }

  for (const [name, page] of Object.entries(data)) {
    if (!belongsToCategory(page)) {
      continue
    }

    // target が、ページのカテゴリーパスの先頭部分と一致するか確認
    const pagePath = normalizeCategoryPath(page.category)
    if (pagePath.length >= target.length) {
      let match = true
      for (let i = 0; i < target.length; i++) {
        if (pagePath[i] !== target[i]) {
          match = false
          break
        }
      }
      if (match) {
        pages.push(page)
      }
    }
  }

  return pages
}

/**
 * カテゴリーキャッシュをクリアする（テスト用）
 */
export function clearCategoryCache() {
  categoryTreeCache = null
}
