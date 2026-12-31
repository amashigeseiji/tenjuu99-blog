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
 * 引き継がれない場面）は fresh を指定する。iframe の作りなおしも取り消し履歴を消すので、
 * 応答が届いた時点ではなく呼び出した時点で済ませる（応答を待つあいだに入力が始まっていても、
 * その入力を取り消せるようにするため）。
 *
 * 描画の応答は、後から出した描画があれば捨てる（古い内容で上書きしない）。
 * @param {HTMLElement} previewEl プレビュー領域
 * @param {{ fetchFn?: typeof fetch, notify?: (message: string) => void }} [options]
 * @returns {(fields: object, options?: { fresh?: boolean }) => Promise<void>}
 *   編集中の内容（フォームのフィールド）を渡して描画する。fresh が true なら、呼び出した時点で
 *   空の新しい iframe に入れ替えてから描画する
 */
export function createPreviewRenderer(previewEl, { fetchFn = (...a) => fetch(...a), notify = (m) => alert(m) } = {}) {
  /** 最後に出した描画の番号。応答が届いたとき、後から出した描画があるかを見分ける */
  let latest = 0
  /**
   * プレビュー領域の iframe を空の新しいものに入れ替える（無ければ作る）。
   * @returns {HTMLIFrameElement}
   */
  const replaceIframe = () => {
    const old = previewEl.querySelector('iframe')
    if (old) old.remove()
    const iframe = previewEl.ownerDocument.createElement('iframe')
    iframe.setAttribute('sandbox', 'allow-same-origin allow-scripts')
    previewEl.appendChild(iframe)
    return iframe
  }
  /**
   * iframe を読み込みなおさずに、中の文書を描画結果で書き換える。
   * iframe がまだ無いときと、中の文書に届かないとき（プレビュー内のリンクで別のオリジンへ
   * 移動したあとなど）は、iframe を作りなおしてから書き込む。
   * @param {string} html
   */
  const write = (html) => {
    const current = previewEl.querySelector('iframe')
    const iframe = current && current.contentDocument ? current : replaceIframe()
    const doc = iframe.contentDocument
    doc.open()
    doc.write(html)
    doc.close()
  }
  return async (fields, { fresh = false } = {}) => {
    const mine = ++latest
    if (fresh) replaceIframe()
    try {
      const response = await fetchFn('/preview', {
        method: 'post',
        body: JSON.stringify(fields)
      })
      const json = await response.json()
      if (mine !== latest) return
      if (!response.ok) {
        notify(json.message)
        return
      }
      if (json.preview) write(json.preview)
    } catch (e) {
      console.log(e.message)
    }
  }
}
