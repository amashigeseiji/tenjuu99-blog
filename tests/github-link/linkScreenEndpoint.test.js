import { describe, it } from 'node:test'
import assert from 'node:assert'
import { createLinkScreenEndpoint } from '../../lib/github-link/linkScreenEndpoint.js'
import { GitHubConnectionError } from '../../lib/publishing/gitHubConnection.js'

const issued = {
  linkCode: { code: 'WDJB-MJHT', entryUrl: 'https://github.com/login/device', expiresInSeconds: 900 },
  inquiryKey: 'device-123',
  intervalSeconds: 5,
}

/** 見届けの結果をテストから決められる認可フローと、届く先の確かめを模す */
const setup = ({ reach = [] } = {}) => {
  const witnesses = []
  let obtained = 0
  const deps = {
    obtainLinkCode: async () => { obtained++; return { ...issued, linkCode: { ...issued.linkCode, code: `CODE-${obtained}` } } },
    witnessGrant: () => new Promise((resolve) => witnesses.push(resolve)),
    verifyReach: async () => reach,
  }
  const endpoint = createLinkScreenEndpoint(deps)
  const ask = async (method, path) => {
    const answer = await endpoint.answer(method, path)
    return answer && { ...answer, json: answer.contentType.startsWith('application/json') ? JSON.parse(answer.body) : null }
  }
  /** 見届けの結果が進み具合に届くまで待つ */
  const settle = async (index, outcome) => {
    witnesses[index](outcome)
    await new Promise(resolve => setImmediate(resolve))
  }
  return { deps, ask, settle, witnesses }
}

describe('つなぐ画面エンドポイントは、認可フローの開始と進み具合の問い合わせに答えられる', () => {
  it('始める前は、始めていないと答える', async () => {
    const { ask } = setup()
    const answer = await ask('GET', '/github-link/progress')
    assert.strictEqual(answer.status, 200)
    assert.deepStrictEqual(answer.json, { state: 'idle' })
  })

  it('開始を頼まれたら、接続コードを得て、許可を待っていると答える', async () => {
    const { ask } = setup()
    const answer = await ask('POST', '/github-link/start')
    assert.strictEqual(answer.status, 200)
    assert.deepStrictEqual(answer.json, { state: 'waiting', linkCode: { ...issued.linkCode, code: 'CODE-1' } })
    assert.deepStrictEqual((await ask('GET', '/github-link/progress')).json, answer.json)
  })

  it('問い合わせの鍵は、答えに含めない', async () => {
    const { ask } = setup()
    const answer = await ask('POST', '/github-link/start')
    assert.ok(!answer.body.includes('device-123'))
  })

  it('つながったら、届く先ごとの結果と一緒に答える', async () => {
    const reach = [{ target: 'remote', reachable: true, reason: null }, { target: 'templateSource', reachable: false, reason: 'notFound' }]
    const { ask, settle } = setup({ reach })
    await ask('POST', '/github-link/start')
    await settle(0, 'linked')
    assert.deepStrictEqual((await ask('GET', '/github-link/progress')).json, { state: 'linked', reach })
  })

  it('許可されなかった・時間切れのときは、その結果を答える（届く先は確かめない）', async () => {
    for (const outcome of ['denied', 'expired']) {
      const { ask, settle, deps } = setup()
      deps.verifyReach = async () => { throw new Error('確かめないはず') }
      await ask('POST', '/github-link/start')
      await settle(0, outcome)
      assert.deepStrictEqual((await ask('GET', '/github-link/progress')).json, { state: outcome })
    }
  })

  it('結果が出たあと、もう一度開始を頼める（同じ操作でやり直せる）', async () => {
    const { ask, settle } = setup()
    await ask('POST', '/github-link/start')
    await settle(0, 'denied')
    const again = await ask('POST', '/github-link/start')
    assert.strictEqual(again.json.state, 'waiting')
    assert.strictEqual(again.json.linkCode.code, 'CODE-2')
  })

  it('待っている途中でやり直したら、前の接続コードの結果は進み具合に混ぜない', async () => {
    const { ask, settle } = setup()
    await ask('POST', '/github-link/start')
    await ask('POST', '/github-link/start')
    await settle(0, 'expired')
    assert.strictEqual((await ask('GET', '/github-link/progress')).json.state, 'waiting')
    await settle(1, 'linked')
    assert.strictEqual((await ask('GET', '/github-link/progress')).json.state, 'linked')
  })

  it('接続コードを得られなかったときは、始められなかったことと、通信が理由かどうかを答える', async () => {
    const { ask, deps } = setup()
    deps.obtainLinkCode = async () => { throw new GitHubConnectionError('unreachable', 'GitHub に届きません: ENOTFOUND') }
    const offline = await ask('POST', '/github-link/start')
    assert.strictEqual(offline.status, 502)
    assert.deepStrictEqual(offline.json, { state: 'idle', failure: 'offline' })
    deps.obtainLinkCode = async () => { throw new GitHubConnectionError('api', 'device_flow_disabled') }
    const other = await ask('POST', '/github-link/start')
    assert.deepStrictEqual(other.json, { state: 'idle', failure: 'other' })
    assert.ok(!other.body.includes('device_flow_disabled'), 'プログラムの誤りの文は答えに含めない')
  })

  it('アプリの識別子が設定されていないときは、待っても直らないわけとして答える', async () => {
    const { AppIdentifierMissingError } = await import('../../lib/github-link/gitHubAuthorizationClient.js')
    const { ask, deps } = setup()
    deps.obtainLinkCode = async () => { throw new AppIdentifierMissingError() }
    assert.deepStrictEqual((await ask('POST', '/github-link/start')).json, { state: 'idle', failure: 'notConfigured' })
  })

  it('見届けの途中で誤りが起きても、待ち続けたままにしない', async () => {
    const { ask, deps } = setup()
    deps.witnessGrant = async () => { throw new Error('置けなかった') }
    await ask('POST', '/github-link/start')
    await new Promise(resolve => setImmediate(resolve))
    assert.deepStrictEqual((await ask('GET', '/github-link/progress')).json, { state: 'idle', failure: 'other' })
  })

  it('つなぐ画面そのものも渡す（止まった場面でも編集画面からでも、同じ画面）', async () => {
    const { ask } = setup()
    const page = await ask('GET', '/github-link')
    assert.strictEqual(page.status, 200)
    assert.match(page.contentType, /^text\/html/)
    assert.match(page.body, /GitHub につなぐ/)
    const script = await ask('GET', '/github-link/linkScreen.js')
    assert.match(script.contentType, /javascript/)
    assert.match(script.body, /export function showLinkCode/)
  })

  it('受け持ちでない問い合わせには答えない', async () => {
    const { ask } = setup()
    assert.strictEqual(await ask('GET', '/editor'), null)
    assert.strictEqual(await ask('GET', '/github-link/unknown'), null)
    assert.strictEqual(await ask('GET', '/github-link/start'), null)
  })
})

describe('つなぐ画面エンドポイントは、開始が重なっても、新しい試みの進み具合を古い試みで上書きしない', () => {
  /** 接続コードの発行が終わる時機をテストから決められるエンドポイント */
  const setupSlowIssue = () => {
    const issues = []
    const endpoint = createLinkScreenEndpoint({
      obtainLinkCode: () => new Promise((resolve, reject) => issues.push({ resolve, reject })),
      witnessGrant: async () => 'linked',
      verifyReach: async () => [],
    })
    const progress = async () => JSON.parse((await endpoint.answer('GET', '/github-link/progress')).body)
    const tick = () => new Promise(resolve => setImmediate(resolve))
    return { endpoint, issues, progress, tick }
  }
  const codeOf = (code) => ({ ...issued, linkCode: { ...issued.linkCode, code } })

  it('古い開始の発行が、新しい試みがつながったあとに終わっても、進み具合は「つながった」のまま', async () => {
    const { endpoint, issues, progress, tick } = setupSlowIssue()
    const older = endpoint.answer('POST', '/github-link/start')
    const newer = endpoint.answer('POST', '/github-link/start')
    issues[1].resolve(codeOf('NEW'))
    await newer
    await tick()
    assert.strictEqual((await progress()).state, 'linked')
    issues[0].resolve(codeOf('OLD'))
    await older
    await tick()
    assert.strictEqual((await progress()).state, 'linked')
  })

  it('古い開始の発行が失敗しても、新しい試みの進み具合を「始められなかった」に変えない', async () => {
    const { endpoint, issues, progress, tick } = setupSlowIssue()
    const older = endpoint.answer('POST', '/github-link/start')
    const newer = endpoint.answer('POST', '/github-link/start')
    issues[1].resolve(codeOf('NEW'))
    await newer
    await tick()
    issues[0].reject(new Error('古い発行の失敗'))
    await older
    assert.deepStrictEqual(await progress(), { state: 'linked', reach: [] })
  })
})

describe('つなぐ画面エンドポイントは、コンテンツルートが開いているかを、進み具合と一緒に答えられる', () => {
  const depsOf = (extra) => ({ obtainLinkCode: async () => issued, witnessGrant: () => new Promise(() => {}), verifyReach: async () => [], ...extra })

  it('開いているコンテンツルートでは、開いていると答える（つなぐ画面が、編集画面へ戻れるかを知る）', async () => {
    const endpoint = createLinkScreenEndpoint(depsOf({ contentRootOpened: true }))
    assert.deepStrictEqual(JSON.parse((await endpoint.answer('GET', '/github-link/progress')).body), { state: 'idle', opened: true })
    assert.strictEqual(JSON.parse((await endpoint.answer('POST', '/github-link/start')).body).opened, true)
  })

  it('開けないあいだ（つなぐ画面だけを出しているとき）は、開いているとは答えない', async () => {
    const endpoint = createLinkScreenEndpoint(depsOf({}))
    assert.deepStrictEqual(JSON.parse((await endpoint.answer('GET', '/github-link/progress')).body), { state: 'idle' })
  })
})

describe('つなぐ画面エンドポイントは、開き直しが要るときだけ、開き直しの頼みに応じられる', () => {
  /** 開き直しの要否と、見届けの結果と、開き直した回数をテストから決められるエンドポイント */
  const setupReopen = (needed) => {
    let reopened = 0
    const witnesses = []
    const endpoint = createLinkScreenEndpoint({
      obtainLinkCode: async () => issued,
      witnessGrant: () => new Promise((resolve) => witnesses.push(resolve)),
      verifyReach: async () => [],
      reopener: { needed: () => needed, run: () => { reopened++ } },
    })
    /** つなぐ操作をして、見届けの結果が進み具合に届くまで待つ */
    const link = async (outcome) => {
      await endpoint.answer('POST', '/github-link/start')
      await new Promise(resolve => setImmediate(resolve))
      witnesses.at(-1)(outcome)
      await new Promise(resolve => setImmediate(resolve))
    }
    return { endpoint, link, reopened: () => reopened }
  }
  const askReopen = async (endpoint) => {
    const answer = await endpoint.answer('POST', '/github-link/reopen')
    return { answer, json: JSON.parse(answer.body) }
  }

  it('つながっていて、開き直しが要るときは、応じると答え、答えを送り終えてから開き直す', async () => {
    const { endpoint, link, reopened } = setupReopen(true)
    await link('linked')
    const { answer, json } = await askReopen(endpoint)
    assert.strictEqual(answer.status, 202)
    assert.deepStrictEqual(json, { reopening: true })
    assert.strictEqual(reopened(), 0)
    answer.afterSent()
    assert.strictEqual(reopened(), 1)
  })

  it('続けて頼まれても、開き直すのは一度だけ', async () => {
    const { endpoint, link, reopened } = setupReopen(true)
    await link('linked')
    const first = await askReopen(endpoint)
    const second = await askReopen(endpoint)
    assert.strictEqual(second.answer.status, 202)
    first.answer.afterSent?.()
    second.answer.afterSent?.()
    assert.strictEqual(reopened(), 1)
  })

  it('開き直しが要らないときは、つながっていても、応じないと答え、開き直さない', async () => {
    const { endpoint, link, reopened } = setupReopen(false)
    await link('linked')
    const { answer, json } = await askReopen(endpoint)
    assert.strictEqual(answer.status, 200)
    assert.deepStrictEqual(json, { reopening: false })
    answer.afterSent?.()
    assert.strictEqual(reopened(), 0)
  })

  it('まだつながっていないときは、開き直しが要る状態でも応じない（つなぐ前・待っているあいだ・許可されなかったあと）', async () => {
    const { endpoint, link, reopened } = setupReopen(true)
    const expectRefused = async () => {
      const { answer, json } = await askReopen(endpoint)
      assert.strictEqual(answer.status, 200)
      assert.deepStrictEqual(json, { reopening: false })
      answer.afterSent?.()
      assert.strictEqual(reopened(), 0)
    }
    await expectRefused()
    await endpoint.answer('POST', '/github-link/start')
    await expectRefused()
    await link('denied')
    await expectRefused()
  })

  it('開き直す手段を持たないエンドポイントは、開き直しの頼みを受け持たない', async () => {
    const { ask } = setup()
    assert.strictEqual(await ask('POST', '/github-link/reopen'), null)
  })

  it('コンテンツルートに結びつけて組み立てるとき、開き直す手段を渡されたら受け持ち、渡されなければ受け持たない', async () => {
    const { createContentRootLinkEndpoint } = await import('../../lib/github-link/linkScreenEndpoint.js')
    const options = { contentRoot: '/nowhere', siteConfig: {}, env: {}, fetch: async () => { throw new Error('通信しない') } }
    const withReopener = createContentRootLinkEndpoint({ ...options, reopener: { needed: () => true, run: () => {} } })
    assert.strictEqual((await withReopener.answer('POST', '/github-link/reopen')).status, 200)
    assert.strictEqual(await createContentRootLinkEndpoint(options).answer('POST', '/github-link/reopen'), null)
  })
})

describe('つなぐ画面エンドポイントは、コンテンツルートに結びつけて組み立てられる', () => {
  it('開始から、つながって認証情報が手元に置かれ、届く先を確かめるまでが、ひと続きで通る', async () => {
    const { default: fs } = await import('node:fs')
    const { default: os } = await import('node:os')
    const { default: nodePath } = await import('node:path')
    const { createContentRootLinkEndpoint } = await import('../../lib/github-link/linkScreenEndpoint.js')
    const { readCredential, defaultCredentialLocation } = await import('../../lib/publishing/credential.js')
    const contentRoot = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'content-root-link-'))
    try {
      const calls = []
      const fetch = async (url, init = {}) => {
        calls.push({ url, body: init.body ? JSON.parse(init.body) : null, authorization: init.headers?.authorization })
        const ok = (body) => ({ ok: true, status: 200, statusText: '', json: async () => body })
        if (url.endsWith('/login/device/code')) return ok({ device_code: 'device-123', user_code: 'WDJB-MJHT', verification_uri: 'http://login.test/login/device', expires_in: 900, interval: 5 })
        if (url.endsWith('/login/oauth/access_token')) return ok({ access_token: 'gho_abc' })
        if (url.endsWith('/repos/author/blog/git/ref/heads/main')) return ok({ object: { sha: 'abc' } })
        return { ok: false, status: 404, statusText: 'Not Found', json: async () => ({ message: 'Not Found' }) }
      }
      const endpoint = createContentRootLinkEndpoint({
        contentRoot,
        siteConfig: {
          publish: { means: 'github', github: { owner: 'author', repo: 'blog', api_base: 'http://api.test' } },
          template_source: { github: { owner: 'maker', repo: 'look', api_base: 'http://api.test' } },
          github_link: { client_id: 'app-id', login_base: 'http://login.test' },
        },
        env: {},
        fetch,
        wait: async () => {},
      })

      const started = JSON.parse((await endpoint.answer('POST', '/github-link/start')).body)
      assert.strictEqual(started.linkCode.code, 'WDJB-MJHT')
      for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve))

      assert.deepStrictEqual(JSON.parse((await endpoint.answer('GET', '/github-link/progress')).body), {
        state: 'linked',
        reach: [
          { target: 'remote', reachable: true, reason: null },
          { target: 'templateSource', reachable: false, reason: 'notFound' },
        ],
      })
      assert.deepStrictEqual(readCredential(defaultCredentialLocation(contentRoot), 'github'), { token: 'gho_abc' })
      assert.strictEqual(calls[0].url, 'http://login.test/login/device/code')
      assert.strictEqual(calls[0].body.client_id, 'app-id')
      assert.strictEqual(calls.at(-1).authorization, 'Bearer gho_abc', '置いたばかりの認証情報で、届く先を確かめる')
    } finally {
      fs.rmSync(contentRoot, { recursive: true, force: true })
    }
  })

  it('アプリの識別子は、環境変数で差し替えられる', async () => {
    const { createContentRootLinkEndpoint } = await import('../../lib/github-link/linkScreenEndpoint.js')
    const bodies = []
    const fetch = async (url, init) => { bodies.push(JSON.parse(init.body)); return { ok: true, status: 200, json: async () => ({ device_code: 'd', user_code: 'u', verification_uri: 'v', expires_in: 900, interval: 5 }) } }
    const endpoint = createContentRootLinkEndpoint({
      contentRoot: '/nowhere', siteConfig: { github_link: { client_id: 'from-config' } },
      env: { BLOG_GITHUB_CLIENT_ID: 'from-env' }, fetch, wait: () => new Promise(() => {}),
    })
    await endpoint.answer('POST', '/github-link/start')
    assert.strictEqual(bodies[0].client_id, 'from-env')
  })

  it('差し替えの指定が無いときは、アプリに入っている既定の識別子を使う', async () => {
    const { createContentRootLinkEndpoint } = await import('../../lib/github-link/linkScreenEndpoint.js')
    const bodies = []
    const fetch = async (url, init) => { bodies.push(JSON.parse(init.body)); return { ok: true, status: 200, json: async () => ({ device_code: 'd', user_code: 'u', verification_uri: 'v', expires_in: 900, interval: 5 }) } }
    const endpoint = createContentRootLinkEndpoint({ contentRoot: '/nowhere', siteConfig: {}, env: {}, fetch, wait: () => new Promise(() => {}) })
    const started = await endpoint.answer('POST', '/github-link/start')
    assert.strictEqual(started.status, 200)
    assert.ok(bodies[0].client_id, '既定の識別子が入っている')
  })

  it('環境変数が空のときは、サイト固有の設定の識別子を使う', async () => {
    const { createContentRootLinkEndpoint } = await import('../../lib/github-link/linkScreenEndpoint.js')
    const bodies = []
    const fetch = async (url, init) => { bodies.push(JSON.parse(init.body)); return { ok: true, status: 200, json: async () => ({ device_code: 'd', user_code: 'u', verification_uri: 'v', expires_in: 900, interval: 5 }) } }
    const endpoint = createContentRootLinkEndpoint({
      contentRoot: '/nowhere', siteConfig: { github_link: { client_id: 'from-config' } },
      env: { BLOG_GITHUB_CLIENT_ID: '' }, fetch, wait: () => new Promise(() => {}),
    })
    await endpoint.answer('POST', '/github-link/start')
    assert.strictEqual(bodies[0].client_id, 'from-config')
  })
})
