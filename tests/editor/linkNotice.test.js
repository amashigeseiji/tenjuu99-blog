import { describe, it } from 'node:test'
import assert from 'node:assert'
import { showLinkNotice, initLinkNotice } from '../../packages/editor/js/linkNotice.js'

const place = () => ({ textContent: '', title: '', href: '', hidden: true })

describe('つながり通知は、つながっていない・通らなくなったとき、つなぐ画面への入口を示せる', () => {
  it('つながっていないとき、そのことと、つなぐ画面への入口を示す', () => {
    const el = place()
    showLinkNotice(el, 'notLinked', '/editor.html?md=a.md')
    assert.match(el.textContent, /GitHub につながっていません/)
    assert.match(el.textContent, /GitHub につなぐ/)
    assert.strictEqual(el.href, `/github-link?return=${encodeURIComponent('/editor.html?md=a.md')}`)
    assert.strictEqual(el.hidden, false)
  })

  it('通らなくなったとき、そのことと、つなぐ画面への入口を示す（同じ操作でやり直せる）', () => {
    const el = place()
    showLinkNotice(el, 'broken', '/editor.html')
    assert.match(el.textContent, /通らなくなりました/)
    assert.strictEqual(el.href, `/github-link?return=${encodeURIComponent('/editor.html')}`)
    assert.strictEqual(el.hidden, false)
  })

  it('幅が足りず途中で切れても全文を読めるよう、同じ文を title にも置く', () => {
    const el = place()
    showLinkNotice(el, 'notLinked', '/editor.html')
    assert.strictEqual(el.title, el.textContent)
  })

  it('つながっているとき・状態が無いときは、何も示さない', () => {
    for (const state of ['linked', null]) {
      const el = place()
      showLinkNotice(el, state, '/editor.html')
      assert.strictEqual(el.textContent, '')
      assert.strictEqual(el.hidden, true)
    }
  })

  it('エンドポイントに聞いた状態を、画面の場所に示す', async () => {
    const el = place()
    await initLinkNotice({
      el,
      returnTo: '/editor.html',
      fetch: async (url) => {
        assert.strictEqual(url, '/github-link-state')
        return { ok: true, json: async () => ({ state: 'notLinked' }) }
      },
    })
    assert.match(el.textContent, /GitHub につながっていません/)
    assert.strictEqual(el.hidden, false)
  })

  it('聞けなかったときは、画面に何も増やさない（原稿を書く妨げにしない）', async () => {
    for (const fetch of [
      async () => ({ ok: false, json: async () => ({}) }),
      async () => { throw new Error('down') },
    ]) {
      const el = place()
      await initLinkNotice({ el, returnTo: '/editor.html', fetch })
      assert.strictEqual(el.hidden, true)
    }
    await initLinkNotice({ el: null, returnTo: '/editor.html', fetch: async () => { throw new Error('呼ばないはず') } })
  })
})
