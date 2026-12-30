import nodePath from 'node:path'
import { readLedger, setPublishedReferredBy, isDeclared, clearMovedFrom } from './imageLedger.js'
import { collectArticleReferences as collectArticleReferencesFromPages } from './articleReferenceCollector.js'
import { findReferencingArticles } from './referencingArticleFinder.js'
import { getPublicationStatus } from './publicationStatus.js'

/**
 * @vocab: 画像公開同期器
 * @test tests/editor/image-library.test.js
 * 記事の同期操作（公開・更新・非公開）ごとに呼び出す。その記事が今参照している画像集合
 * （非公開時は空配列）を画像台帳の #公開済み参照 に反映し、参照を失い #検出外参照宣言 もない
 * 画像をリモートから取り除く（#画像公開状態 のGC判定）。
 * 台帳の記録は取り除く候補を挙げるところまでで、取り除く前に実際の記事を確かめる。台帳に記録が
 * 残るのはエディタの同期操作を経た参照だけなので、エディタを経ずに公開された記事の参照は台帳に
 * 載っていない。候補の画像を、リモートに在る他の記事（公開済み・更新あり）が手元の内容で参照して
 * いれば取り除かず、その記事を #公開済み参照 に書き足す（台帳が実態に追いつく）。公開中と確認
 * できた記事が無く、公開状態を確認できない記事だけが参照しているときは、取り除かずに判断を保留
 * する（疑わしきは消さない）。保留した画像については台帳を書き換えない。除去に失敗したときと同じく、
 * 記録がそのまま残ることで次の同期でもう一度評価される（確認できていない記事は書き足さない）。
 * 記事の走査は候補があるときだけ、1回の呼び出しにつき1回行う。
 * リモートからの除去に失敗した画像については台帳を書き換えない。参照の記録がそのまま残ることで、
 * 次の同期で同じ画像がもう一度評価され、取り除きなおせる（台帳が「取り除いた」と言いながら
 * リモートに残る、という食い違いを作らない）。
 * @param {string} articlePath - 記事パス（pagesDir からの相対パス、例: `post/hello.md`）
 * @param {string[]} currentImageRefs - 記事が現在参照している画像パス（srcDir からの相対パス、例: `src/image/post/cat.jpg`）。非公開時は空配列
 * @param {{ srcDir: string, ledgerPath: string, collectArticleReferences?: (pagesDir: string) => import('./articleReferenceCollector.js').ArticleImageReferences[] }} deps
 *   collectArticleReferences: 記事参照コレクター（既定は実物。差し替えは検証用）
 * @param {import('@tenjuu99/blog/lib/publishing/publicationMeans.js').PublicationMeans} means
 * @returns {Promise<{ removed: string[], removedMovedFrom: string[], failed: string[], deferred: string[] }>}
 *   removed: 取り除いた画像パス / removedMovedFrom: 取り除いた #移動元パス /
 *   failed: 取り除こうとして失敗した画像パス（移動元パスを含む） /
 *   deferred: 参照している記事の公開状態を確認できず、取り除くかどうかの判断を保留した画像パス
 */
export async function syncImagePublicationState(articlePath, currentImageRefs, deps, means) {
  const { srcDir, ledgerPath, collectArticleReferences = collectArticleReferencesFromPages } = deps
  const imageDir = nodePath.join(srcDir, 'image')

  let otherArticleReferences = null
  /**
   * 台帳の記録によらず、手元の記事内容から画像を参照している他の記事を探す。
   * @param {string} imagePath
   * @returns {Promise<{ published: string[], unconfirmed: boolean }>}
   *   published: リモートに在る（公開済み・更新あり）参照記事 / unconfirmed: 公開状態を確認できない参照記事があるか
   */
  const findOtherReferrers = async (imagePath) => {
    otherArticleReferences ??= collectArticleReferences(nodePath.join(srcDir, 'pages'))
      .filter(article => article.path !== articlePath)
    const referrers = await findReferencingArticles(
      imagePath,
      otherArticleReferences,
      path => getPublicationStatus(`${srcDir}/pages/${path}`, means.remoteState)
    )
    return {
      published: referrers.filter(a => a.status === 'published' || a.status === 'modified').map(a => a.path),
      unconfirmed: referrers.some(a => a.status === 'unknown'),
    }
  }
  const currentLedgerKeys = new Set(
    currentImageRefs.map(f => `image/${nodePath.relative(imageDir, f)}`)
  )

  const ledger = readLedger(ledgerPath)
  const previouslyReferenced = Object.keys(ledger)
    .filter(imagePath => (ledger[imagePath].publishedReferredBy ?? []).includes(articlePath))

  const toEvaluate = new Set([...previouslyReferenced, ...currentLedgerKeys])

  const removed = []
  const removedMovedFrom = []
  const failed = []
  const deferred = []
  for (const imagePath of toEvaluate) {
    const before = ledger[imagePath]?.publishedReferredBy ?? []
    const withoutArticle = before.filter(a => a !== articlePath)
    const after = currentLedgerKeys.has(imagePath) ? [...withoutArticle, articlePath] : withoutArticle

    if (after.length === 0 && !isDeclared(ledgerPath, imagePath)) {
      const others = await findOtherReferrers(imagePath)
      if (others.published.length > 0) {
        setPublishedReferredBy(ledgerPath, imagePath, others.published)
        continue
      }
      if (others.unconfirmed) {
        deferred.push(imagePath)
        continue
      }
      const fullPath = nodePath.join(imageDir, imagePath.slice('image/'.length))
      const result = await means.remove([fullPath])
      if (!result.success) {
        failed.push(imagePath)
        continue
      }
      setPublishedReferredBy(ledgerPath, imagePath, after)
      removed.push(imagePath)
      continue
    }
    setPublishedReferredBy(ledgerPath, imagePath, after)

    // 移動した画像が新しいパスで届いたなら、リモートに残る #移動元パス はもう誰も参照しない。
    // 記事がまだ旧パスを参照している（参照を書き換えずに移動した）場合はこの条件に入らないため、
    // 公開中のサイトが参照しているパスを取り除いてしまうことはない。
    const movedFrom = ledger[imagePath]?.movedFrom
    if (movedFrom && currentLedgerKeys.has(imagePath)) {
      const result = await means.remove([nodePath.join(imageDir, movedFrom.slice('image/'.length))])
      if (!result.success) {
        failed.push(movedFrom)
        continue
      }
      clearMovedFrom(ledgerPath, imagePath)
      removedMovedFrom.push(movedFrom)
    }
  }

  return { removed, removedMovedFrom, failed, deferred }
}

/**
 * @vocab: 画像公開同期器
 * @test tests/editor/sync-operations.test.js
 * 同期の結果のうち作成者に伝えるべきこと（取り除けなかった画像・判断を保留した画像）を
 * warning の文言にする。伝えることが無ければ null を返す。
 * @param {{ failed: string[], deferred: string[] }} synced - syncImagePublicationState の結果
 * @returns {string|null}
 */
export function describeSyncWarning({ failed, deferred }) {
  const messages = []
  if (failed.length > 0) messages.push(`リモートから取り除けなかった画像があります: ${failed.join(', ')}`)
  if (deferred.length > 0) {
    messages.push(`参照している記事の公開状態を確認できなかったため、リモートに残した画像があります: ${deferred.join(', ')}`)
  }
  return messages.length > 0 ? messages.join(' / ') : null
}
