import { describe, it } from 'node:test'
import assert from 'node:assert'
import { noticeFor, initTemplateSetAvailabilityNotice } from '../../packages/editor/js/templateSetAvailabilityNotice.js'

const REASONS = ['offline', 'noCredential', 'unauthorized', 'notFound', 'other']

describe('テンプレート状態表示は、取り寄せ状態と届かない理由を、作成者の言葉で示せる', () => {
  it('最新のとき・状態が無いときは、何も示さない', () => {
    assert.strictEqual(noticeFor({ state: 'latest', reason: null }), '')
    assert.strictEqual(noticeFor({ state: null, reason: null }), '')
  })

  it('前のままのときは、最新を確かめられなかったことと、前のテンプレートで表示していることを示す', () => {
    const text = noticeFor({ state: 'previous', reason: 'offline' })
    assert.match(text, /最新のテンプレートを確かめられませんでした/)
    assert.match(text, /前に取り寄せたテンプレート/)
  })

  it('なしのときは、テンプレートを取り寄せられず開けなかったことを示す', () => {
    const text = noticeFor({ state: 'none', reason: 'noCredential' })
    assert.match(text, /テンプレートを取り寄せられないため、開けませんでした/)
  })


  it('届かない理由ごとに、別の言葉で理由を示す', () => {
    const texts = REASONS.map(reason => noticeFor({ state: 'none', reason }))
    assert.strictEqual(new Set(texts).size, REASONS.length)
    assert.match(noticeFor({ state: 'none', reason: 'offline' }), /通信できません/)
    assert.match(noticeFor({ state: 'none', reason: 'noCredential' }), /認証情報がありません/)
    assert.match(noticeFor({ state: 'none', reason: 'unauthorized' }), /認証情報が通りません/)
    assert.match(noticeFor({ state: 'none', reason: 'notFound' }), /見つかりません/)
  })

  it('知らない理由でも、プログラムの言葉を出さずに理由を示す', () => {
    assert.strictEqual(noticeFor({ state: 'none', reason: 'somethingNew' }), noticeFor({ state: 'none', reason: 'other' }))
  })

  it('取得口に聞いた結果を、画面の場所に示す', async () => {
    const el = { textContent: '', title: '', hidden: true }
    await initTemplateSetAvailabilityNotice({
      el,
      fetch: async (url) => {
        assert.strictEqual(url, '/template-set-availability')
        return { ok: true, json: async () => ({ state: 'previous', reason: 'offline' }) }
      },
    })
    assert.strictEqual(el.textContent, noticeFor({ state: 'previous', reason: 'offline' }))
    assert.strictEqual(el.hidden, false)
    assert.strictEqual(el.title, el.textContent, '幅が足りず途中で切れても、全文を読める')
  })

  it('最新のとき、または取得口に聞けなかったときは、画面に何も増やさない', async () => {
    for (const fetch of [
      async () => ({ ok: true, json: async () => ({ state: 'latest', reason: null }) }),
      async () => ({ ok: false, json: async () => ({}) }),
      async () => { throw new Error('down') },
    ]) {
      const el = { textContent: '', hidden: true }
      await initTemplateSetAvailabilityNotice({ el, fetch })
      assert.strictEqual(el.textContent, '')
      assert.strictEqual(el.hidden, true)
    }
  })
})

describe('テンプレート状態表示は、認証情報が理由のとき、つなげば解けると伝えられる', () => {
  it('認証情報が無いときは、GitHub につなげば最新のテンプレートを取り寄せられると伝える', () => {
    assert.match(noticeFor({ state: 'previous', reason: 'noCredential' }), /GitHub につなぐと、最新のテンプレートを取り寄せられます/)
  })

  it('認証情報が通らないときは、GitHub につなぎ直せば最新のテンプレートを取り寄せられると伝える', () => {
    assert.match(noticeFor({ state: 'previous', reason: 'unauthorized' }), /GitHub につなぎ直すと、最新のテンプレートを取り寄せられます/)
  })

  it('作成者が自分で開き直すことは求めない', () => {
    for (const reason of ['noCredential', 'unauthorized']) {
      assert.doesNotMatch(noticeFor({ state: 'previous', reason }), /開き直して/)
    }
  })
})
