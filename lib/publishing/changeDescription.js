/**
 * リモートへ届ける一つの変更。ファイルと、そのファイルへの操作。
 * - published: リモートに無かったファイルを届けた
 * - updated: リモートに在るファイルの内容を変えた
 * - removed: リモートから取り除いた
 * @typedef {{ path: string, kind: 'published'|'updated'|'removed' }} DescribedChange
 */

/**
 * @test tests/publishing/changeDescription.test.js
 * 一度の反映・除去でリモートに届ける変更の説明（リモートの履歴に残る言葉）を作る。
 * 先頭の変更を「ファイル名 操作」の形で1行目に、残りの変更（記事と一緒に届く画像など）を
 * 空行のあとの本文に1行ずつ書く。先頭に何を置くかは呼び出し側が並びで決める。
 * @param {DescribedChange[]} changes - 届ける変更（1件以上）
 * @returns {string}
 */
export function describeChanges(changes) {
  const [subject, ...rest] = changes.map(change => `${change.path} ${change.kind}`)
  return rest.length > 0 ? `${subject}\n\n${rest.join('\n')}` : subject
}
