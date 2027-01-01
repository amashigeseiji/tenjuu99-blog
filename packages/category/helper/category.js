import { allData, config } from '@tenjuu99/blog'

let categoryTreeCache = null

/**
 * ページをカテゴリーに数えるかを判定する
 *
 * `category` が配列で指定されていて、かつ `index: false` でないページだけを数える。
 * `preview: true` のページは `index: false` になるので、ここで除かれる。
 * `index` を持たないページは数える（`false` と明示されたものだけを除く）。
 * @param {Object} page - ページデータ
 * @returns {boolean} カテゴリーに数えるなら true
 */
// @vocab: カテゴリー
// @vocab: ページ
// @test: tests/category/category-tree.test.js
function belongsToCategory(page) {
  return Array.isArray(page.category) && page.index !== false
}

/**
 * カテゴリーツリーを構築する
 *
 * `index: false` のページは数えない。そのページしか属さないカテゴリーはツリーに現れない。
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

    const categoryPath = page.category.slice(0, maxDepth)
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

  for (const [name, page] of Object.entries(data)) {
    if (!belongsToCategory(page)) {
      continue
    }

    if (JSON.stringify(page.category) === JSON.stringify(categoryPath)) {
      pages.push(page)
    }
  }

  return pages
}

/**
 * 特定のカテゴリーに所属するページを再帰的に取得する（サブカテゴリー含む）
 *
 * `index: false` のページは返さない。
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

  for (const [name, page] of Object.entries(data)) {
    if (!belongsToCategory(page)) {
      continue
    }

    // categoryPath が page.category の先頭部分と一致するか確認
    if (page.category.length >= categoryPath.length) {
      let match = true
      for (let i = 0; i < categoryPath.length; i++) {
        if (page.category[i] !== categoryPath[i]) {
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
