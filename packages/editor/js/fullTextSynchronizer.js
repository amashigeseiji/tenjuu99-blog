import { composeArticle } from './frontmatterFieldWriter.js'

/**
 * @vocab 全文同期器
 * @test tests/editor/fullTextSynchronizer.test.js
 * フォームモードのあいだ、項目の欄や本文への入力を記事の全文に反映する。
 * #値が複数ある項目 では、値の並びの書き換え（足す・外す・順番を入れ替える）を反映する。
 * 保存・プレビュー・公開は全文だけを相手にするので、反映のたびに onSynced で知らせ、
 * 使い手がそれを保存とプレビュー更新の契機にする。
 * 全文のテキストエリアには入力のイベントを出さない（全文に配線された、本文の打鍵に応じる装置を動かさないため）。
 * @param {{ fullTextarea: HTMLTextAreaElement, bodyTextarea: HTMLTextAreaElement,
 *           onSynced?: () => void, compose?: typeof composeArticle }} deps
 * @returns {{ start: (split: import('./frontmatterFieldSplitter.js').SplitArticle,
 *                     entries: import('./frontmatterFormRenderer.js').FieldEntry[]) => void,
 *             stop: () => void, sync: () => void }}
 *   start で反映を始め（欄を並べなおすたびに呼ぶ）、stop で止める。
 *   sync は、打鍵を伴わない書き換え（画像のドロップなど）を反映させたいときに呼ぶ
 */
export function createFullTextSynchronizer({ fullTextarea, bodyTextarea, onSynced = () => {}, compose = composeArticle }) {
  /** @type {{ split: import('./frontmatterFieldSplitter.js').SplitArticle, edits: Record<number, string|string[]> }|null} */
  let session = null

  const sync = () => {
    if (!session) return
    fullTextarea.value = compose(session.split, session.edits, bodyTextarea.value)
    onSynced()
  }

  bodyTextarea.addEventListener('input', sync)

  return {
    start(split, entries) {
      const current = { split, edits: {} }
      session = current
      for (const { index, input, list } of entries) {
        if (list) {
          list.onChange((values) => {
            // 並べなおす前の並びの書き換えは、もう反映しない
            if (session !== current) return
            current.edits[index] = values
            sync()
          })
          continue
        }
        input.addEventListener('input', () => {
          // 並べなおす前の欄への入力は、もう反映しない
          if (session !== current) return
          current.edits[index] = input.value
          sync()
        })
      }
    },
    stop() { session = null },
    sync,
  }
}
