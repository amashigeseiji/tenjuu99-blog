import { watch } from '@tenjuu99/blog/lib/dir.js'
import makePageData from '@tenjuu99/blog/lib/pageData.js'
import { readArticles } from './articleReader.js'
import { createJsonGetHandler } from './handlerFoundation.js'

export const path = '/get_article_candidates'

/**
 * サイト上でその記事が開かれる宛先を組み立てる。
 * @param {{ name: string, url: string, ext: string }} page
 * @returns {string}
 */
function siteUrlOf(page) {
  if (page.name === 'index') return '/'
  if (page.url.endsWith('/')) return page.url
  if (page.ext === 'html') return page.url.replace(/\/index$/, '/')
  return `${page.url}.${page.ext}`
}

/**
 * @vocab 記事候補エンドポイント
 * @test tests/editor/articleCandidatesEndpoint.test.js
 * サイトにある記事の題名とリンク先の一覧を挙げる。
 * いま手元にある記事をそのつど読むので、書き換えたばかりの題名や、増えたばかりの記事も挙がる
 * （#ページインデックス は記事を書き換えても作りなおされないため、出どころにしない）。
 * リンク先は、サイト上でその記事が開かれる宛先。`lib/pageData.js` が出力先を決める規則に合わせる
 * （HTML の `index` は末尾 `/`、HTML 以外は `index` でも拡張子つき。いちばん上の `index` は拡張子によらず `/`）。
 * サイトに出さない記事（distribute: false）は挙げない。
 * @param {string} pageDir 記事の置き場所
 * @returns {{ title: string, path: string, url: string }[]} path は記事のパス（拡張子なし）
 */
export function collectArticleCandidates(pageDir) {
  return readArticles(pageDir)
    .map(({ filename, content }) => makePageData(filename, content))
    .filter(page => page.distribute)
    .map(page => ({
      title: String(page.title),
      path: page.name,
      url: siteUrlOf(page),
    }))
    .sort((a, b) => a.path.localeCompare(b.path))
}

export const get = createJsonGetHandler('get_article_candidates', async () => {
  return { body: { articles: collectArticleCandidates(watch.pageDir) } }
})
