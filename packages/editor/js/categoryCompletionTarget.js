import { createCachedLoader, fetchCandidateList, matchesAllTerms } from './completionCandidateSource.js'
import { isListValue, hierarchyToText, textToHierarchy, isTypingHierarchy, matchesTypedHierarchy } from './fieldTypeRegistry.js'

/** この補完対象が働く #項目の型 。階層のつなぎ方・割り方は、 #項目の型レジストリ のこの型の決まりを使う */
const TYPE = 'category'

/**
 * #カテゴリー候補エンドポイント に、記事が属する #カテゴリーシステム で使われている #カテゴリーパス を尋ねる。
 * @param {string} articlePath 記事のパス
 * @returns {Promise<string[][]>}
 */
const fetchCategoryPaths = (articlePath) =>
  fetchCandidateList(`/get_category_candidates?path=${encodeURIComponent(articlePath)}`, 'categories')

/**
 * 欄に打った文字に、カテゴリーパスが合うかを見分ける。
 * 階層をつないで打っているとき（区切りの記号を打っているとき）は、打ったところまでが先頭から合うもの。
 * そうでなければ、打った語のすべてを含むもの（途中の階層の語でも合う）。
 * @param {string} query 欄に打った文字
 * @param {string[]} levels カテゴリーパス
 * @param {string} label カテゴリーパスを、階層をつないだ1行にした文字
 * @returns {boolean}
 */
const matchesQuery = (query, levels, label) =>
  isTypingHierarchy(TYPE, query) ? matchesTypedHierarchy(TYPE, query, levels) : matchesAllTerms(query, [label])

/**
 * 並びが同じか（同じ名前が同じ順に並んでいるか）を調べる。
 * @param {string[]} a
 * @param {string[]} b
 * @returns {boolean}
 */
const sameLevels = (a, b) => a.length === b.length && a.every((level, i) => level === b[i])

/**
 * @vocab カテゴリー補完対象
 * @test tests/editor/categoryCompletionTarget.test.js
 * #補完対象 のうちカテゴリーを担う。開いている記事が属する #カテゴリーシステム で使われている #カテゴリーパス を、
 * 階層をつないだ1行（`Book > Art > Painting`）の #補完候補 として挙げ、打った文字で絞り込む。
 * - 絞り込みは、打った語のすべてを含むもの（途中の階層の語でも合う）。
 *   階層をつないで打っているとき（区切りの記号を打っているとき）は、打ったところまでが先頭から合うものに絞る
 * - 欄の中身と同じカテゴリーパスは挙げない（選び終えた値に、同じ候補を出しなおさない）
 * - 1行につなぐと読み戻せない名前（区切りの記号を含む名前など）をもつカテゴリーパスは挙げない
 *   （選ぶと、別のカテゴリーパスとして書かれてしまうため）
 * - 候補は、開いている記事のパスを添えて取り寄せる。記事が変われば取り寄せなおす
 * 選ばれた候補からは、階層をつないだ1行の文字を、そのまま欄に入れる文字として答える
 * （ファイルに階層の並びとして書くのは、欄の側の仕事）。本文で働く補完対象ではないが、形をそろえるため notation も同じ文字を答える。
 * @param {{ articlePath: () => string, load?: (articlePath: string) => Promise<string[][]>,
 *           ttl?: number, now?: () => number }} deps articlePath は、いま開いている記事のパスを答えるもの
 * @returns {import('./completionCandidateSource.js').CompletionTarget}
 */
export function createCategoryCompletionTarget({ articlePath, load = fetchCategoryPaths, ttl, now }) {
  /** @type {{ path: string, load: () => Promise<string[][]> }|null} 一覧を手元に置いている記事と、その取り寄せ */
  let cached = null
  const loadFor = (path) => {
    if (cached?.path !== path) cached = { path, load: createCachedLoader(() => load(path), { ttl, now }) }
    return cached.load()
  }
  return {
    candidates: async (query) => {
      const typed = textToHierarchy(TYPE, query)
      return (await loadFor(articlePath()))
        .filter(levels => levels.every(level => isListValue(TYPE, level)))
        .map(levels => ({ levels, label: hierarchyToText(TYPE, levels) }))
        .filter(({ levels, label }) => matchesQuery(query, levels, label) && !sameLevels(levels, typed))
        .map(({ label }) => ({ label, value: label }))
    },
    notation: (candidate) => candidate.value,
    fieldValue: (candidate) => candidate.value,
  }
}
