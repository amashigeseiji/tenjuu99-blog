import config from '@tenjuu99/blog/lib/config.js'
import { watch } from '@tenjuu99/blog/lib/dir.js'
import makePageData from '@tenjuu99/blog/lib/pageData.js'
// 体系の選び方と名前の整え方は、サイトを作る側（category パッケージ）の決まりをそのまま使う
import {
  normalizeCategoryPath, categorySystemsOf, isInCategorySystem,
} from '@tenjuu99/blog/packages/category/helper/category.js'
import { readArticles } from './articleReader.js'
import { createJsonGetHandler } from './handlerFoundation.js'

export const path = '/get_category_candidates'

/**
 * @vocab カテゴリー候補エンドポイント
 * @test tests/editor/categoryCandidatesEndpoint.test.js
 * 記事のパスから、その記事が属する #カテゴリーシステム で使われている #カテゴリーパス を挙げる。
 * - 記事が対象範囲に入るカテゴリーシステムの記事だけを見る。どのカテゴリーシステムにも属さない記事
 *   （カテゴリーの設定が無いサイトを含む）には、空の一覧を答える
 * - 途中の階層（`["Book"]`、`["Book", "Art"]`）も挙げる
 * - いま手元にある記事をそのつど読むので、付けたばかりのカテゴリーも挙がる。
 *   一覧に出さない記事（index: false）や、サイトに出さない記事に付けたカテゴリーも挙げる
 *   （書きかけの記事に付けたカテゴリーを、次の記事で選べるように）
 * - 階層の数の上限（`max_depth`）では切らない（記事に書いてあるとおりのカテゴリーパスを挙げる）
 * @param {string} pageDir 記事の置き場所
 * @param {string} articlePath 記事のパス（例: "book/my-book.md"）
 * @param {object} [conf] サイトの設定
 * @returns {string[][]} カテゴリーパスの一覧（名前の順）
 */
export function collectCategoryCandidates(pageDir, articlePath, conf = config) {
  const articleName = articlePath.replace(/^\/+/, '')
  if (articleName === '') return []
  const systems = categorySystemsOf(conf).filter(system => isInCategorySystem(articleName, system))
  if (systems.length === 0) return []
  /** @type {Map<string, string[]>} 同じカテゴリーパスを1つにまとめる */
  const found = new Map()
  for (const { filename, content } of readArticles(pageDir)) {
    const page = makePageData(filename, content)
    if (!systems.some(system => isInCategorySystem(page.name, system))) continue
    const levels = normalizeCategoryPath(page.category)
    for (let depth = 1; depth <= levels.length; depth++) {
      const prefix = levels.slice(0, depth)
      found.set(JSON.stringify(prefix), prefix)
    }
  }
  return [...found.values()].sort((a, b) => a.join('\n').localeCompare(b.join('\n')))
}

export const get = createJsonGetHandler('get_category_candidates', async (url) => {
  return { body: { categories: collectCategoryCandidates(watch.pageDir, url.searchParams.get('path') ?? '') } }
})
