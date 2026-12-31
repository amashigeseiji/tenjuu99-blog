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

describe('つながり通知は、つなぐ画面へ進む前に、書きかけを保存し、いま開いている場所を戻り先にできる', () => {
  /** クリックできる画面の場所を模す */
  const clickable = () => {
    const listeners = {}
    return {
      textContent: '', title: '', href: '', hidden: true,
      addEventListener: (type, fn) => { listeners[type] = fn },
      click: async () => {
        const event = { prevented: false, preventDefault() { this.prevented = true } }
        await listeners.click?.(event)
        return event
      },
    }
  }
  const notLinked = async () => ({ ok: true, json: async () => ({ state: 'notLinked' }) })

  it('押したときに開いている場所を、戻り先にする（開いたあとで記事を切り替えていても、その記事に戻る）', async () => {
    const el = clickable()
    let current = '/editor?md=a.md'
    const navigated = []
    await initLinkNotice({ el, returnTo: () => current, fetch: notLinked, navigate: (url) => navigated.push(url) })
    current = '/editor?md=b.md'
    const event = await el.click()
    assert.strictEqual(event.prevented, true)
    assert.deepStrictEqual(navigated, [`/github-link?return=${encodeURIComponent('/editor?md=b.md')}`])
  })

  it('進む前に、書きかけの保存を済ませる', async () => {
    const el = clickable()
    const order = []
    await initLinkNotice({
      el, returnTo: () => '/editor', fetch: notLinked,
      beforeLeave: async () => { order.push('saved'); return true },
      navigate: () => order.push('navigated'),
    })
    await el.click()
    assert.deepStrictEqual(order, ['saved', 'navigated'])
  })

  it('保存できなかったときは、編集画面に留まる', async () => {
    const el = clickable()
    const navigated = []
    await initLinkNotice({ el, returnTo: () => '/editor', fetch: notLinked, beforeLeave: async () => false, navigate: (url) => navigated.push(url) })
    const event = await el.click()
    assert.strictEqual(event.prevented, true)
    assert.deepStrictEqual(navigated, [])
  })
})
