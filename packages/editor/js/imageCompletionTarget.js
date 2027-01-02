import { encodeDestination } from './destinationEncoder.js'
import { createCachedLoader, fetchCandidateList, matchesAllTerms } from './completionCandidateSource.js'

/**
 * @vocab 画像補完対象
 * @test tests/editor/imageCompletionTarget.test.js
 * #補完対象 のうち画像を担う。サイトにある画像を #補完候補 として挙げ、
 * 打った文字（パスの一部）で絞り込み、選ばれた候補から、本文には画像の記法を、
 * 項目の欄には画像のパスをそのまま組み立てる。
 * @param {{ load?: () => Promise<{ path: string, url: string }[]>, ttl?: number, now?: () => number }} [deps]
 * @returns {import('./completionCandidateSource.js').CompletionTarget}
 */
export function createImageCompletionTarget({ load = () => fetchCandidateList('/get_image_candidates', 'images'), ttl, now } = {}) {
  const loadCached = createCachedLoader(load, { ttl, now })
  return {
    candidates: async (query) => (await loadCached())
      .filter(image => matchesAllTerms(query, [image.path]))
      .map(image => ({ label: image.path, value: image.url })),
    // 空白や括弧を含むパスでも記法が壊れないよう、宛先は #宛先エンコーダー を通す
    notation: (candidate) => `![](${encodeDestination(candidate.value)})`,
    // frontmatter の画像パスは、本文の宛先と違い、直さずそのまま書く
    fieldValue: (candidate) => candidate.value,
  }
}
