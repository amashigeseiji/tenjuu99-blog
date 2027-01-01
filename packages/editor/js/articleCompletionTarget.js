import { encodeDestination } from './destinationEncoder.js'
import { createCachedLoader, fetchCandidateList, matchesAllTerms } from './completionCandidateSource.js'

/**
 * @vocab 記事補完対象
 * @test tests/editor/articleCompletionTarget.test.js
 * #補完対象 のうち記事を担う。サイトにある記事を #補完候補 として挙げ、
 * 題名とパスの両方を相手に打った文字で絞り込み、選ばれた候補からリンクの記法を組み立てる。
 * @param {{ load?: () => Promise<{ title: string, path: string, url: string }[]>, ttl?: number, now?: () => number }} [deps]
 * @returns {import('./completionCandidateSource.js').CompletionTarget}
 */
export function createArticleCompletionTarget({ load = () => fetchCandidateList('/get_article_candidates', 'articles'), ttl, now } = {}) {
  const loadCached = createCachedLoader(load, { ttl, now })
  return {
    candidates: async (query) => (await loadCached())
      .filter(article => matchesAllTerms(query, [article.title, article.path]))
      .map(article => ({ label: article.title, detail: article.path, value: article.url })),
    // 題名に `[` `]` があるとリンクの記法が壊れるので打ち消す。
    // `\` も打ち消す（題名が `\` で終わると、閉じ括弧のほうが打ち消されてしまう）
    notation: (candidate) => `[${candidate.label.replace(/([\\\[\]])/g, '\\$1')}](${encodeDestination(candidate.value)})`,
  }
}
