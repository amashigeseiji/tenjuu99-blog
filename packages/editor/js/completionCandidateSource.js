/**
 * 補完対象が共通に使う型と部品（補完候補の形、一覧の取り寄せ、語による絞り込み）。
 */

/**
 * #補完ウィンドウ に並ぶ一件。label が主に見せる文字、detail が添える文字（無くてもよい）、
 * value が本文に入れるときの宛先。
 * @typedef {{ label: string, detail?: string, value: string }} CompletionCandidate
 */

/**
 * #補完対象 が満たす形。candidates は打った文字に合う補完候補を挙げ、
 * notation は選ばれた補完候補から本文に入れる記法を組み立てる。
 * fieldValue は項目の欄に入れる値を組み立てる（項目の欄で働く補完対象だけが持つ）。
 * @typedef {{ candidates: (query: string) => Promise<CompletionCandidate[]>,
 *             notation: (candidate: CompletionCandidate) => string,
 *             fieldValue?: (candidate: CompletionCandidate) => string }} CompletionTarget
 */

/**
 * 一覧を返す取得口から、指定のキーの配列を取り寄せる。応答が失敗なら例外にする
 * （使い手の補完コントローラーが、候補なしとして引き下がる）。
 * @param {string} url
 * @param {string} key 応答のうち一覧が入っているキー
 * @param {typeof fetch} [fetcher]
 * @returns {Promise<object[]>}
 */
export async function fetchCandidateList(url, key, fetcher = fetch) {
  const res = await fetcher(url)
  if (!res.ok) throw new Error(`補完候補を取り寄せられませんでした: ${url} (${res.status})`)
  const list = (await res.json())[key]
  if (!Array.isArray(list)) throw new Error(`補完候補の応答に ${key} がありません: ${url}`)
  return list
}

/**
 * 一覧は短いあいだだけ手元に置き、打鍵のたびに取り寄せなおさない。
 * 取り寄せに失敗したものは手元に置かず、次の機会に取り寄せなおす。
 * @template T
 * @param {() => Promise<T[]>} load 一覧の取り寄せ
 * @param {{ ttl?: number, now?: () => number }} [options]
 * @returns {() => Promise<T[]>}
 */
export function createCachedLoader(load, { ttl = 3000, now = Date.now } = {}) {
  let cached = null
  let loadedAt = 0
  return () => {
    if (!cached || now() - loadedAt > ttl) {
      loadedAt = now()
      const loading = load()
      cached = loading
      loading.catch(() => { if (cached === loading) cached = null })
    }
    return cached
  }
}

/**
 * 空白で区切った語のすべてが、相手の文字のどれかに含まれるか（大文字小文字は区別しない）。
 * 語が無ければ、すべてに合う。
 * @param {string} query
 * @param {string[]} haystacks
 * @returns {boolean}
 */
export function matchesAllTerms(query, haystacks) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  const lowered = haystacks.map(h => h.toLowerCase())
  return terms.every(term => lowered.some(h => h.includes(term)))
}
