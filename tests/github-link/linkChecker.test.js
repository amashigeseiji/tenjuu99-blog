import { describe, it } from 'node:test'
import assert from 'node:assert'
import { deriveLinkState, verifyReach, reachTargetsOf } from '../../lib/github-link/linkChecker.js'

const withCredential = async () => ({ token: 'gho_abc' })
const withoutCredential = async () => null

/** GitHub を模す。パスごとの答え（status と本文）を返し、受けた問い合わせを覚える */
const fakeGitHub = (routes) => {
  const calls = []
  const fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', authorization: init.headers?.authorization })
    const route = Object.entries(routes).find(([suffix]) => url.endsWith(suffix))
    const { status = 200, body = {} } = route ? route[1] : { status: 404, body: { message: 'Not Found' } }
    return { ok: status >= 200 && status < 300, status, statusText: '', json: async () => body }
  }
  return { fetch, calls }
}

describe('つながりチェッカーは、GitHub とのつながりの状態を導ける', () => {
  it('認証情報が無いときは「つながっていない」（GitHub には聞かない）', async () => {
    const { fetch, calls } = fakeGitHub({})
    assert.strictEqual(await deriveLinkState({ credentialProvider: withoutCredential, fetch }), 'notLinked')
    assert.strictEqual(calls.length, 0)
  })

  it('認証情報が通るときは「つながっている」', async () => {
    const { fetch, calls } = fakeGitHub({ '/user': { body: { login: 'author' } } })
    assert.strictEqual(await deriveLinkState({ credentialProvider: withCredential, fetch }), 'linked')
    assert.strictEqual(calls[0].url, 'https://api.github.com/user')
    assert.strictEqual(calls[0].authorization, 'Bearer gho_abc')
  })

  it('認証情報はあるが通らないときは「通らなくなった」', async () => {
    const { fetch } = fakeGitHub({ '/user': { status: 401, body: { message: 'Bad credentials' } } })
    assert.strictEqual(await deriveLinkState({ credentialProvider: withCredential, fetch }), 'broken')
  })

  it('通信できない・GitHub の都合で確かめられないときは、状態を決めつけない', async () => {
    const offline = async () => { throw new Error('ENOTFOUND') }
    assert.strictEqual(await deriveLinkState({ credentialProvider: withCredential, fetch: offline }), null)
    const { fetch } = fakeGitHub({ '/user': { status: 503, body: {} } })
    assert.strictEqual(await deriveLinkState({ credentialProvider: withCredential, fetch }), null)
    const limited = fakeGitHub({ '/user': { status: 403, body: { message: 'API rate limit exceeded' } } })
    assert.strictEqual(await deriveLinkState({ credentialProvider: withCredential, fetch: limited.fetch }), null)
  })

  it('読むだけで、GitHub の側を書き換えない', async () => {
    const { fetch, calls } = fakeGitHub({ '/user': { body: {} } })
    await deriveLinkState({ credentialProvider: withCredential, fetch })
    assert.deepStrictEqual(calls.map(c => c.method), ['GET'])
  })

  it('GitHub の入口は差し替えられる', async () => {
    const { fetch, calls } = fakeGitHub({ '/user': { body: {} } })
    await deriveLinkState({ credentialProvider: withCredential, fetch, apiBase: 'http://127.0.0.1:9999' })
    assert.strictEqual(calls[0].url, 'http://127.0.0.1:9999/user')
  })
})

describe('つながりチェッカーは、届く先ごとに、届くかどうかを理由つきで確かめられる', () => {
  const remote = { target: 'remote', github: { owner: 'author', repo: 'blog', branch: 'main' } }
  const templateSource = { target: 'templateSource', github: { owner: 'maker', repo: 'look', branch: 'main' } }
  const ref = { body: { object: { sha: 'abc' } } }

  it('両方に届くとき、届く先ごとに「届く」と答える', async () => {
    const { fetch } = fakeGitHub({
      '/repos/author/blog/git/ref/heads/main': ref,
      '/repos/maker/look/git/ref/heads/main': ref,
    })
    assert.deepStrictEqual(await verifyReach([remote, templateSource], { credentialProvider: withCredential, fetch }), [
      { target: 'remote', reachable: true, reason: null },
      { target: 'templateSource', reachable: true, reason: null },
    ])
  })

  it('片方だけ届かないとき、届かない先と理由が分かる（つながったが置き場は読めない）', async () => {
    const { fetch } = fakeGitHub({ '/repos/author/blog/git/ref/heads/main': ref })
    assert.deepStrictEqual(await verifyReach([remote, templateSource], { credentialProvider: withCredential, fetch }), [
      { target: 'remote', reachable: true, reason: null },
      { target: 'templateSource', reachable: false, reason: 'notFound' },
    ])
  })

  it('届かない理由は、届かない理由の種類で答える', async () => {
    const reasonFor = async (options) => (await verifyReach([templateSource], options))[0].reason
    assert.strictEqual(await reasonFor({ credentialProvider: withoutCredential, fetch: fakeGitHub({}).fetch }), 'noCredential')
    assert.strictEqual(await reasonFor({
      credentialProvider: withCredential,
      fetch: fakeGitHub({ '/repos/maker/look/git/ref/heads/main': { status: 401, body: { message: 'Bad credentials' } } }).fetch,
    }), 'unauthorized')
    assert.strictEqual(await reasonFor({ credentialProvider: withCredential, fetch: async () => { throw new Error('down') } }), 'offline')
  })

  it('届く先が無いコンテンツルートでは、何も確かめない', async () => {
    const { fetch, calls } = fakeGitHub({})
    assert.deepStrictEqual(await verifyReach([], { credentialProvider: withCredential, fetch }), [])
    assert.strictEqual(calls.length, 0)
  })

  it('読む通信しか送らない', async () => {
    const { fetch, calls } = fakeGitHub({ '/repos/author/blog/git/ref/heads/main': ref })
    await verifyReach([remote], { credentialProvider: withCredential, fetch })
    assert.ok(calls.every(c => c.method === 'GET'))
  })

  it('コンテンツルートの設定から、GitHub にある届く先を挙げる', () => {
    const github = { owner: 'author', repo: 'blog', branch: 'main' }
    const look = { owner: 'maker', repo: 'look' }
    assert.deepStrictEqual(reachTargetsOf({ publish: { means: 'github', github }, template_source: { github: look } }), [
      { target: 'remote', github },
      { target: 'templateSource', github: look },
    ])
    assert.deepStrictEqual(reachTargetsOf({ publish: { means: 'github', github } }), [{ target: 'remote', github }])
    assert.deepStrictEqual(reachTargetsOf({ template_source: { github: look } }), [{ target: 'templateSource', github: look }])
  })

  it('GitHub を使わないコンテンツルート（git 手段・手元の置き場・指定なし）では、届く先は無い', () => {
    assert.deepStrictEqual(reachTargetsOf({}), [])
    assert.deepStrictEqual(reachTargetsOf({ publish: { means: 'git' }, template_source: { path: '../look' } }), [])
    assert.deepStrictEqual(reachTargetsOf({ publish: { github: { owner: 'a', repo: 'b' } } }), [], '手段の既定は git')
  })

  it('届く先ごとの GitHub の入口を使う', async () => {
    const { fetch, calls } = fakeGitHub({ '/repos/author/blog/git/ref/heads/main': ref })
    await verifyReach([{ target: 'remote', github: { ...remote.github, api_base: 'http://127.0.0.1:9999' } }], { credentialProvider: withCredential, fetch })
    assert.strictEqual(calls[0].url, 'http://127.0.0.1:9999/repos/author/blog/git/ref/heads/main')
  })
})
