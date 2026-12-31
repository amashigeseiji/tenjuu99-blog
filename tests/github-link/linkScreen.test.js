import { describe, it } from 'node:test'
import assert from 'node:assert'
import { showLinkCode, showLinkResult, showUnreachableTargets, initLinkScreen, returnLocation } from '../../lib/github-link/linkScreen.js'

/** 画面の場所を模す */
const place = () => {
  const listeners = {}
  return {
    textContent: '', hidden: true, href: '',
    addEventListener: (type, fn) => { listeners[type] = fn },
    click: () => listeners.click?.(),
  }
}
const allPlaces = () => Object.fromEntries(
  ['start', 'retry', 'section', 'code', 'entry', 'waiting', 'result', 'unreachable', 'back'].map(name => [name, place()]),
)
const linkCode = { code: 'WDJB-MJHT', entryUrl: 'https://github.com/login/device', expiresInSeconds: 900 }
const jsonResponse = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body })

describe('つなぐ画面は、接続コードと GitHub の画面への入口を示せる', () => {
  it('接続コードを、そのまま読める形で示す', () => {
    const places = { code: place(), entry: place() }
    showLinkCode(places, linkCode)
    assert.strictEqual(places.code.textContent, 'WDJB-MJHT')
    assert.strictEqual(places.code.hidden, false)
  })

  it('コードを入れる GitHub の画面への入口を示す', () => {
    const places = { code: place(), entry: place() }
    showLinkCode(places, linkCode)
    assert.strictEqual(places.entry.href, 'https://github.com/login/device')
    assert.strictEqual(places.entry.hidden, false)
  })

  it('つなぐ操作をすると、エンドポイントに開始を頼み、受け取った接続コードを示す', async () => {
    const places = allPlaces()
    const asked = []
    const fetch = async (url, init = {}) => {
      asked.push(`${init.method ?? 'GET'} ${url}`)
      if (url === '/github-link/start') return jsonResponse({ state: 'waiting', linkCode })
      return jsonResponse({ state: 'idle' })
    }
    await initLinkScreen({ places, location: { search: '', assign: () => {} }, fetch, wait: () => new Promise(() => {}) })
    places.start.click()
    await new Promise(resolve => setImmediate(resolve))
    assert.ok(asked.includes('POST /github-link/start'))
    assert.strictEqual(places.code.textContent, 'WDJB-MJHT')
    assert.strictEqual(places.section.hidden, false)
    assert.strictEqual(places.start.hidden, true)
  })

  it('始められなかったときは、そのことを示し、同じ画面からやり直せる', async () => {
    const places = allPlaces()
    const fetch = async (url) => (url === '/github-link/start' ? jsonResponse({ state: 'idle', failure: 'offline' }, 502) : jsonResponse({ state: 'idle' }))
    await initLinkScreen({ places, location: { search: '', assign: () => {} }, fetch, wait: async () => {} })
    places.start.click()
    await new Promise(resolve => setImmediate(resolve))
    assert.match(places.result.textContent, /通信できませんでした/)
    assert.strictEqual(places.retry.hidden, false)
  })
})

describe('つなぐ画面は、つないだ結果（つながった・許可されなかった・時間切れ）を示せる', () => {
  it('つながったときは、つながったと示す（やり直しの入口は出さない）', () => {
    const places = { result: place(), retry: place() }
    showLinkResult(places, 'linked')
    assert.match(places.result.textContent, /つながりました/)
    assert.strictEqual(places.result.hidden, false)
    assert.strictEqual(places.retry.hidden, true)
  })

  it('許可されなかったときは、つながらなかったと示し、同じ画面からやり直す入口を出す', () => {
    const places = { result: place(), retry: place() }
    showLinkResult(places, 'denied')
    assert.match(places.result.textContent, /許可されなかった/)
    assert.match(places.result.textContent, /つながりませんでした/)
    assert.strictEqual(places.retry.hidden, false)
  })

  it('時間切れのときは、つながらなかったと示し、同じ画面からやり直す入口を出す', () => {
    const places = { result: place(), retry: place() }
    showLinkResult(places, 'expired')
    assert.match(places.result.textContent, /時間内/)
    assert.match(places.result.textContent, /つながりませんでした/)
    assert.strictEqual(places.retry.hidden, false)
  })

  it('結果ごとに、別の言葉で示す', () => {
    const texts = ['linked', 'denied', 'expired'].map(outcome => {
      const places = { result: place(), retry: place() }
      showLinkResult(places, outcome)
      return places.result.textContent
    })
    assert.strictEqual(new Set(texts).size, 3)
  })

  /** つなぐ操作をして、進み具合が順に返る画面を最後まで動かす */
  const run = async ({ progresses, reopenStatus, search = '' }) => {
    const places = allPlaces()
    const queue = [...progresses]
    const asked = []
    const assigned = []
    const fetch = async (url, init = {}) => {
      asked.push(`${init.method ?? 'GET'} ${url}`)
      if (url === '/github-link/start') return jsonResponse({ state: 'waiting', linkCode })
      if (url === '/github-link/reopen') return jsonResponse({ reopening: reopenStatus === 202 }, reopenStatus)
      return jsonResponse(queue.length > 1 ? queue.shift() : queue[0])
    }
    await initLinkScreen({ places, location: { search, assign: (url) => assigned.push(url) }, fetch, wait: async () => {} })
    places.start.click()
    for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve))
    return { places, asked, assigned }
  }

  it('許可を待っているあいだ進み具合を聞き続け、結果が出たら示す', async () => {
    const { places } = await run({ progresses: [{ state: 'idle' }, { state: 'waiting', linkCode }, { state: 'denied' }], reopenStatus: 404 })
    assert.match(places.result.textContent, /許可されなかった/)
    assert.strictEqual(places.section.hidden, true, '使い終えた接続コードは片づける')
    assert.strictEqual(places.retry.hidden, false)
  })

  it('止まった場面でつながったら、開き直しを頼み、開こうとしていた場所へ進む', async () => {
    const { asked, assigned } = await run({
      progresses: [{ state: 'idle' }, { state: 'linked', reach: [{ target: 'templateSource', reachable: true, reason: null }] }],
      reopenStatus: 202,
      search: `?return=${encodeURIComponent('/editor.html?md=a.md')}`,
    })
    assert.ok(asked.includes('POST /github-link/reopen'))
    assert.deepStrictEqual(assigned, ['/editor.html?md=a.md'])
  })

  it('開いているコンテンツルートでつながったら、元の場所へ戻る入口を示す', async () => {
    const { places, assigned } = await run({
      progresses: [{ state: 'idle' }, { state: 'linked', reach: [] }],
      reopenStatus: 200,
      search: '?return=/editor.html',
    })
    assert.strictEqual(places.back.hidden, false)
    assert.strictEqual(places.back.href, '/editor.html')
    assert.deepStrictEqual(assigned, [])
  })

  it('画面を開き直したとき、待っている途中なら、つなぐ操作なしで続きから示す', async () => {
    const places = allPlaces()
    const queue = [{ state: 'waiting', linkCode }, { state: 'waiting', linkCode }, { state: 'denied' }]
    const asked = []
    const fetch = async (url, init = {}) => {
      asked.push(`${init.method ?? 'GET'} ${url}`)
      return jsonResponse(queue.length > 1 ? queue.shift() : queue[0])
    }
    await initLinkScreen({ places, location: { search: '', assign: () => {} }, fetch, wait: async () => {} })
    assert.strictEqual(places.code.textContent, 'WDJB-MJHT', '開いた時点で、待っている接続コードを示す')
    assert.strictEqual(places.start.hidden, true)
    for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve))
    assert.match(places.result.textContent, /許可されなかった/)
    assert.ok(!asked.includes('POST /github-link/start'), 'つなぐ操作はしていない')
  })

  it('開けないあいだに画面を開き直したとき、もうつながっていたら、つなぐ操作なしで開き直しを頼んで先へ進む', async () => {
    const places = allPlaces()
    const asked = []
    const assigned = []
    const fetch = async (url, init = {}) => {
      asked.push(`${init.method ?? 'GET'} ${url}`)
      if (url === '/github-link/reopen') return jsonResponse({ reopening: true }, 202)
      return jsonResponse({ state: 'linked', reach: [{ target: 'templateSource', reachable: true, reason: null }] })
    }
    await initLinkScreen({ places, location: { search: '?return=/editor.html', assign: (url) => assigned.push(url) }, fetch, wait: async () => {} })
    for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve))
    assert.ok(asked.includes('POST /github-link/reopen'))
    assert.ok(!asked.includes('POST /github-link/start'), 'つなぐ操作はしていない')
    assert.deepStrictEqual(assigned, ['/editor.html'])
  })

  it('開けないあいだに画面を開き直したとき、つながらなかった結果が出ていたら、その結果を示す（つなぐ操作は出したまま）', async () => {
    for (const [progress, text] of [[{ state: 'denied' }, /許可されなかった/], [{ state: 'expired' }, /時間内/], [{ state: 'idle', failure: 'offline' }, /通信できませんでした/]]) {
      const places = allPlaces()
      places.start.hidden = false
      await initLinkScreen({ places, location: { search: '', assign: () => {} }, fetch: async () => jsonResponse(progress), wait: async () => {} })
      assert.match(places.result.textContent, text)
      assert.strictEqual(places.start.hidden && places.retry.hidden, false, 'つなぎ直す入口が残っている')
    }
  })

  it('開いているコンテンツルートでは、前につないだ結果が残っていても、つなぐ操作から始める（古い結果を今の結果として見せない）', async () => {
    const places = allPlaces()
    places.start.hidden = false
    const asked = []
    const fetch = async (url, init = {}) => {
      asked.push(`${init.method ?? 'GET'} ${url}`)
      return jsonResponse({ state: 'linked', opened: true, reach: [] })
    }
    await initLinkScreen({ places, location: { search: '', assign: () => {} }, fetch, wait: async () => {} })
    for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve))
    assert.strictEqual(places.start.hidden, false)
    assert.strictEqual(places.result.hidden, true)
    assert.ok(!asked.includes('POST /github-link/reopen'))
  })

  it('アプリの識別子が設定されていないときは、待っても直らないことが読める', async () => {
    const places = allPlaces()
    const fetch = async (url) => (url === '/github-link/start' ? jsonResponse({ state: 'idle', failure: 'notConfigured' }, 502) : jsonResponse({ state: 'idle' }))
    await initLinkScreen({ places, location: { search: '', assign: () => {} }, fetch, wait: async () => {} })
    places.start.click()
    await new Promise(resolve => setImmediate(resolve))
    assert.match(places.result.textContent, /設定/)
    assert.doesNotMatch(places.result.textContent, /時間をおいて/)
  })

  it('戻る場所には、このアプリの中の場所だけを受け付ける', () => {
    assert.strictEqual(returnLocation('?return=/editor.html%3Fmd%3Da.md'), '/editor.html?md=a.md')
    assert.strictEqual(returnLocation('?return=https://example.com/'), '/')
    assert.strictEqual(returnLocation('?return=//example.com/'), '/')
    assert.strictEqual(returnLocation('?return=/github-link'), '/')
    assert.strictEqual(returnLocation(`?return=${encodeURIComponent('/\\example.com/')}`), '/', '\\ はブラウザが / と同じに扱う')
    assert.strictEqual(returnLocation(`?return=${encodeURIComponent('/\t/example.com/')}`), '/', 'タブや改行はブラウザが読み飛ばす')
    assert.strictEqual(returnLocation(''), '/')
  })
})

describe('つなぐ画面は、届かなかった先とその理由を示せる', () => {
  it('全部に届いたときは、何も示さない', () => {
    const places = { unreachable: place() }
    showUnreachableTargets(places, [{ target: 'remote', reachable: true, reason: null }, { target: 'templateSource', reachable: true, reason: null }])
    assert.strictEqual(places.unreachable.textContent, '')
    assert.strictEqual(places.unreachable.hidden, true)
  })

  it('テンプレートの置き場を読めないとき、つながったが置き場には届かなかったと読める', () => {
    const places = { unreachable: place() }
    showUnreachableTargets(places, [{ target: 'remote', reachable: true, reason: null }, { target: 'templateSource', reachable: false, reason: 'notFound' }])
    assert.match(places.unreachable.textContent, /GitHub にはつながりました/)
    assert.match(places.unreachable.textContent, /テンプレートの置き場には届きませんでした/)
    assert.strictEqual(places.unreachable.hidden, false)
    assert.doesNotMatch(places.unreachable.textContent, /原稿のリモート/, '届いた先のことは書かない')
  })

  it('置き場を読む許しが無いとき、つなぎ直しても解けないこと・誰に頼るかが読める', () => {
    const places = { unreachable: place() }
    showUnreachableTargets(places, [{ target: 'templateSource', reachable: false, reason: 'notFound' }])
    assert.match(places.unreachable.textContent, /つなぎ直しても解けません/)
    assert.match(places.unreachable.textContent, /テンプレートを管理している人/)
  })

  it('届かない理由ごとに、別の言葉で理由を示す（プログラムの言葉は出さない）', () => {
    const texts = ['offline', 'unauthorized', 'notFound', 'other', 'somethingNew'].map(reason => {
      const places = { unreachable: place() }
      showUnreachableTargets(places, [{ target: 'remote', reachable: false, reason }])
      return places.unreachable.textContent
    })
    assert.strictEqual(new Set(texts.slice(0, 4)).size, 4)
    assert.strictEqual(texts[4], texts[3])
    assert.ok(texts.every(text => !/notFound|offline|unauthorized|somethingNew/.test(text)))
  })

  it('開いているコンテンツルートから来たときは、テンプレートの置き場に届かないままでも、編集画面へ戻る入口を示す（開き直しは頼まない）', async () => {
    const places = allPlaces()
    const asked = []
    let first = true
    const fetch = async (url, init = {}) => {
      asked.push(`${init.method ?? 'GET'} ${url}`)
      if (url === '/github-link/start') return jsonResponse({ state: 'waiting', linkCode, opened: true })
      if (first) { first = false; return jsonResponse({ state: 'idle', opened: true }) }
      return jsonResponse({ state: 'linked', opened: true, reach: [{ target: 'templateSource', reachable: false, reason: 'notFound' }] })
    }
    await initLinkScreen({ places, location: { search: '?return=/editor.html%3Fmd%3Da.md', assign: () => {} }, fetch, wait: async () => {} })
    places.start.click()
    for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve))
    assert.match(places.unreachable.textContent, /テンプレートの置き場には届きませんでした/)
    assert.ok(!asked.includes('POST /github-link/reopen'))
    assert.strictEqual(places.back.hidden, false)
    assert.strictEqual(places.back.href, '/editor.html?md=a.md')
  })

  it('開けないあいだは、テンプレートの置き場に届かないままなら、戻る入口を示さない（戻っても、つなぐ画面に案内されるだけ）', async () => {
    const places = allPlaces()
    let first = true
    const fetch = async (url) => {
      if (url === '/github-link/start') return jsonResponse({ state: 'waiting', linkCode })
      if (first) { first = false; return jsonResponse({ state: 'idle' }) }
      return jsonResponse({ state: 'linked', reach: [{ target: 'templateSource', reachable: false, reason: 'notFound' }] })
    }
    await initLinkScreen({ places, location: { search: '', assign: () => {} }, fetch, wait: async () => {} })
    places.start.click()
    for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve))
    assert.strictEqual(places.back.hidden, true)
  })

  it('テンプレートの置き場に届かないままでは、開き直しを頼まない（開けずに失敗の画面になるのを避ける）', async () => {
    const places = allPlaces()
    const asked = []
    const fetch = async (url, init = {}) => {
      asked.push(`${init.method ?? 'GET'} ${url}`)
      if (url === '/github-link/start') return jsonResponse({ state: 'waiting', linkCode })
      return jsonResponse({ state: 'linked', reach: [{ target: 'templateSource', reachable: false, reason: 'notFound' }] })
    }
    let first = true
    const firstIdle = async (url, init) => {
      if (first && url === '/github-link/progress') { first = false; return jsonResponse({ state: 'idle' }) }
      return fetch(url, init)
    }
    await initLinkScreen({ places, location: { search: '', assign: () => {} }, fetch: firstIdle, wait: async () => {} })
    places.start.click()
    for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve))
    assert.match(places.unreachable.textContent, /テンプレートの置き場には届きませんでした/)
    assert.ok(!asked.includes('POST /github-link/reopen'))
  })
})
