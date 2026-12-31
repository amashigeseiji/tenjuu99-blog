/**
 * @vocab プレビュー描画器
 * @test tests/editor/previewRenderer.test.js
 * 編集中の内容をプレビューエンドポイントへ送り、返った描画結果を sandbox 付き iframe で
 * プレビュー領域に反映する。
 *
 * iframe は読み込みなおさず、中の文書を書き換える。iframe の読み込みなおし（srcdoc の差し替えや
 * 作りなおし）は、WebKit（Mac アプリ・Safari）ではページ全体の取り消し履歴を消し、編集欄で
 * 取り消す・やり直すが効かなくなるため。
 *
 * 同じ iframe に書き換えるあいだは前回のスクリプトの宣言が残るので、いちばん外側で
 * const / let / class を宣言するスクリプトは 2 回目以降の書き換えで実行されない。
 * まっさらな状態から描画しなおしたいとき（記事の切り替えなど、取り消し履歴がもともと
 * 引き継がれない場面）は fresh を指定する。
 * @param {HTMLElement} previewEl プレビュー領域
 * @param {{ fetchFn?: typeof fetch, notify?: (message: string) => void }} [options]
 * @returns {(fields: object, options?: { fresh?: boolean }) => Promise<void>}
 *   編集中の内容（フォームのフィールド）を渡して描画する。fresh が true なら新しい iframe に描画して入れ替える
 */
export function createPreviewRenderer(previewEl, { fetchFn = (...a) => fetch(...a), notify = (m) => alert(m) } = {}) {
  /**
   * プレビュー用の空の iframe を作ってプレビュー領域に加える。
   * @returns {HTMLIFrameElement}
   */
  const addIframe = () => {
    const iframe = previewEl.ownerDocument.createElement('iframe')
    iframe.setAttribute('sandbox', 'allow-same-origin allow-scripts')
    previewEl.appendChild(iframe)
    return iframe
  }
  /**
   * iframe を読み込みなおさずに、中の文書を描画結果で書き換える。
   * @param {HTMLIFrameElement} iframe
   * @param {string} html
   */
  const writeInto = (iframe, html) => {
    const doc = iframe.contentDocument
    doc.open()
    doc.write(html)
    doc.close()
  }
  return async (fields, { fresh = false } = {}) => {
    try {
      const response = await fetchFn('/preview', {
        method: 'post',
        body: JSON.stringify(fields)
      })
      const json = await response.json()
      if (!response.ok) {
        notify(json.message)
        return
      }
      if (json.preview) {
        const old = previewEl.querySelector('iframe')
        if (old && !fresh) {
          writeInto(old, json.preview)
        } else {
          // 新しい iframe に描画してから古いものを外す（ちらつき防止）
          writeInto(addIframe(), json.preview)
          if (old) old.remove()
        }
      }
    } catch (e) {
      console.log(e.message)
    }
  }
}
