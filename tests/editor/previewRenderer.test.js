import { describe, it } from 'node:test'
import assert from 'node:assert'
import { createPreviewRenderer } from '../../packages/editor/js/previewRenderer.js'

/**
 * プレビュー領域の代役。iframe は、中の文書への書き込み（open → write → close）と
 * 属性の設定を記録する。
 */
const makeFakePreviewEl = () => {
  let iframe = null
  const created = []
  const makeIframe = () => {
    const attrs = {}
    const calls = []
    const el = {
      attrs,
      calls,
      setAttribute(k, v) { attrs[k] = v },
      contentDocument: {
        open() { calls.push('open') },
        write(html) { calls.push(['write', html]) },
        close() { calls.push('close') },
      },
      remove() { if (iframe === el) iframe = null; el.removed = true },
    }
    created.push(el)
    return el
  }
  return {
    querySelector: () => iframe,
    appendChild(el) { iframe = el },
    ownerDocument: { createElement: () => makeIframe() },
    get iframe() { return iframe },
    created,
  }
}

describe('プレビュー描画器 は 編集中の内容から描画結果を取得してプレビュー領域に反映できる', () => {
  it('初回は sandbox 付き iframe が作られ、描画結果が中の文書に書き込まれる', async () => {
    const previewEl = makeFakePreviewEl()
    let captured
    const fetchFn = async (url, opts) => {
      captured = { url, body: JSON.parse(opts.body) }
      return { ok: true, json: async () => ({ preview: '<p>rendered</p>' }) }
    }
    const renderPreview = createPreviewRenderer(previewEl, { fetchFn })
    await renderPreview({ inputFileName: 'a.md', content: '# hello' })
    assert.strictEqual(captured.url, '/preview')
    assert.strictEqual(captured.body.content, '# hello')
    assert.deepStrictEqual(previewEl.iframe.calls, ['open', ['write', '<p>rendered</p>'], 'close'])
    assert.strictEqual(previewEl.iframe.attrs.sandbox, 'allow-same-origin allow-scripts')
  })

  it('2回目以降は iframe を読み込みなおさず、同じ iframe の中の文書が書き換えられる', async () => {
    // iframe の読み込みなおし（srcdoc の差し替え・作りなおし）は、WebKit で編集欄の取り消し履歴を消す
    const previewEl = makeFakePreviewEl()
    let n = 0
    const fetchFn = async () => ({ ok: true, json: async () => ({ preview: `<p>v${++n}</p>` }) })
    const renderPreview = createPreviewRenderer(previewEl, { fetchFn })
    await renderPreview({})
    const first = previewEl.iframe
    await renderPreview({})
    assert.strictEqual(previewEl.iframe, first)
    assert.strictEqual(previewEl.created.length, 1)
    assert.deepStrictEqual(first.calls.slice(3), ['open', ['write', '<p>v2</p>'], 'close'])
    assert.ok(!('srcdoc' in first.attrs))
  })

  it('fresh を指定すると、応答を待たずに新しい iframe に入れ替わり、描画結果はその iframe に書き込まれる', async () => {
    // iframe の作りなおしも取り消し履歴を消すので、応答が届いた時点（入力が始まっているかもしれない）ではなく
    // 呼び出した時点で済ませる
    const previewEl = makeFakePreviewEl()
    const pending = []
    const fetchFn = () => new Promise((resolve) => { pending.push(resolve) })
    const respond = (i, html) => pending[i]({ ok: true, json: async () => ({ preview: html }) })
    const renderPreview = createPreviewRenderer(previewEl, { fetchFn })
    const firstRender = renderPreview({})
    respond(0, '<p>v1</p>')
    await firstRender
    const first = previewEl.iframe

    const freshRender = renderPreview({}, { fresh: true })
    const second = previewEl.iframe
    assert.notStrictEqual(second, first)
    assert.strictEqual(first.removed, true)
    assert.strictEqual(second.attrs.sandbox, 'allow-same-origin allow-scripts')
    assert.deepStrictEqual(second.calls, [])

    respond(1, '<p>v2</p>')
    await freshRender
    assert.strictEqual(previewEl.iframe, second)
    assert.strictEqual(previewEl.created.length, 2)
    assert.deepStrictEqual(second.calls, ['open', ['write', '<p>v2</p>'], 'close'])
  })

  it('後から出した描画の応答が先に届いたら、遅れて届いた古い応答は捨てられる', async () => {
    const previewEl = makeFakePreviewEl()
    const pending = []
    const fetchFn = () => new Promise((resolve) => { pending.push(resolve) })
    const respond = (i, html) => pending[i]({ ok: true, json: async () => ({ preview: html }) })
    const renderPreview = createPreviewRenderer(previewEl, { fetchFn })
    // 記事を開いたときの描画（fresh）が遅れ、そのあいだに入力による描画が先に終わる
    const freshRender = renderPreview({}, { fresh: true })
    const iframe = previewEl.iframe
    const typedRender = renderPreview({})
    respond(1, '<p>typed</p>')
    await typedRender
    respond(0, '<p>opened</p>')
    await freshRender
    assert.strictEqual(previewEl.iframe, iframe)
    assert.strictEqual(previewEl.created.length, 1)
    assert.deepStrictEqual(iframe.calls, ['open', ['write', '<p>typed</p>'], 'close'])
  })

  it('iframe の中の文書に届かなくなっていたら（プレビュー内のリンクで外部へ移動したあとなど）、iframe を作りなおして描画する', async () => {
    const previewEl = makeFakePreviewEl()
    let n = 0
    const fetchFn = async () => ({ ok: true, json: async () => ({ preview: `<p>v${++n}</p>` }) })
    const renderPreview = createPreviewRenderer(previewEl, { fetchFn })
    await renderPreview({})
    const first = previewEl.iframe
    first.contentDocument = null
    await renderPreview({})
    assert.notStrictEqual(previewEl.iframe, first)
    assert.strictEqual(first.removed, true)
    assert.deepStrictEqual(previewEl.iframe.calls, ['open', ['write', '<p>v2</p>'], 'close'])
  })

  it('エラー応答ではメッセージが通知され、プレビューは変更されない', async () => {
    const previewEl = makeFakePreviewEl()
    const fetchFn = async () => ({ ok: false, json: async () => ({ message: 'filename is required.' }) })
    let notified
    const renderPreview = createPreviewRenderer(previewEl, { fetchFn, notify: (m) => { notified = m } })
    await renderPreview({})
    assert.strictEqual(notified, 'filename is required.')
    assert.strictEqual(previewEl.iframe, null)
  })
})
