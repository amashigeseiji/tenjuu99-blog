import { describe, it } from 'node:test'
import assert from 'node:assert'
import { requestLinkCode, queryGrant, AppIdentifierMissingError } from '../../lib/github-link/gitHubAuthorizationClient.js'
import { GitHubConnectionError } from '../../lib/publishing/gitHubConnection.js'

/** GitHub の許可の入口を模す。受けた問い合わせを覚え、決めた答えを返す */
const fakeLogin = (answer, { status = 200 } = {}) => {
  const calls = []
  const fetch = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: JSON.parse(init.body) })
    return { ok: status >= 200 && status < 300, status, json: async () => answer }
  }
  return { fetch, calls }
}

describe('GitHub 認可クライアントは、接続コードを発行してもらえる', () => {
  it('GitHub の答えに期限・問い合わせの間隔が無いときは、決まった値で補う', async () => {
    const { fetch } = fakeLogin({ device_code: 'd', user_code: 'u', verification_uri: 'v' })
    const issued = await requestLinkCode({ clientId: 'app-id', fetch })
    assert.strictEqual(issued.linkCode.expiresInSeconds, 900)
    assert.strictEqual(issued.intervalSeconds, 5)
    const odd = fakeLogin({ device_code: 'd', user_code: 'u', verification_uri: 'v', expires_in: 'soon', interval: 0 })
    const issuedOdd = await requestLinkCode({ clientId: 'app-id', fetch: odd.fetch })
    assert.strictEqual(issuedOdd.linkCode.expiresInSeconds, 900)
    assert.strictEqual(issuedOdd.intervalSeconds, 5)
  })

  it('アプリの識別子を示して、接続コードと、コードを入れる画面の場所を受け取る', async () => {
    const { fetch, calls } = fakeLogin({
      device_code: 'device-123', user_code: 'WDJB-MJHT',
      verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5,
    })
    const issued = await requestLinkCode({ clientId: 'app-id', fetch })

    assert.deepStrictEqual(issued, {
      linkCode: { code: 'WDJB-MJHT', entryUrl: 'https://github.com/login/device', expiresInSeconds: 900 },
      inquiryKey: 'device-123',
      intervalSeconds: 5,
    })
    assert.strictEqual(calls.length, 1)
    assert.strictEqual(calls[0].url, 'https://github.com/login/device/code')
    assert.strictEqual(calls[0].method, 'POST')
    assert.strictEqual(calls[0].body.client_id, 'app-id')
  })

  it('作成者が読み書きできるリポジトリに届く許しを求める', async () => {
    const { fetch, calls } = fakeLogin({ device_code: 'd', user_code: 'u', verification_uri: 'v', expires_in: 1, interval: 1 })
    await requestLinkCode({ clientId: 'app-id', fetch })
    assert.strictEqual(calls[0].body.scope, 'repo')
  })

  it('秘密の鍵を送らない', async () => {
    const { fetch, calls } = fakeLogin({ device_code: 'd', user_code: 'u', verification_uri: 'v', expires_in: 1, interval: 1 })
    await requestLinkCode({ clientId: 'app-id', fetch })
    assert.ok(!('client_secret' in calls[0].body))
  })

  it('許可の入口は差し替えられる', async () => {
    const { fetch, calls } = fakeLogin({ device_code: 'd', user_code: 'u', verification_uri: 'v', expires_in: 1, interval: 1 })
    await requestLinkCode({ clientId: 'app-id', fetch, loginBase: 'http://127.0.0.1:9999' })
    assert.strictEqual(calls[0].url, 'http://127.0.0.1:9999/login/device/code')
  })

  it('通信できなかったときは、届かないことが種別で分かる誤りにする', async () => {
    const fetch = async () => { throw new Error('ENOTFOUND') }
    await assert.rejects(requestLinkCode({ clientId: 'app-id', fetch }), (e) => e instanceof GitHubConnectionError && e.kind === 'unreachable')
  })

  it('発行してもらえなかったときは、誤りにする', async () => {
    const { fetch } = fakeLogin({ error: 'device_flow_disabled' })
    await assert.rejects(requestLinkCode({ clientId: 'app-id', fetch }), (e) => e instanceof GitHubConnectionError && e.kind === 'api')
    const notFound = fakeLogin({ message: 'Not Found' }, { status: 404 })
    await assert.rejects(requestLinkCode({ clientId: 'app-id', fetch: notFound.fetch }), (e) => e instanceof GitHubConnectionError && e.kind === 'api')
  })

  it('アプリの識別子が無いときは、通信せずに誤りにする', async () => {
    const { fetch, calls } = fakeLogin({})
    await assert.rejects(requestLinkCode({ clientId: '', fetch }), (e) => e instanceof GitHubConnectionError && e.kind === 'api')
    await assert.rejects(requestLinkCode({ clientId: '', fetch }), (e) => e instanceof AppIdentifierMissingError, '設定が無いことを、ほかの誤りと見分けられる')
    assert.strictEqual(calls.length, 0)
  })
})

describe('GitHub 認可クライアントは、許可の結果を問い合わせられる', () => {
  it('発行のときの鍵を示して問い合わせる', async () => {
    const { fetch, calls } = fakeLogin({ error: 'authorization_pending' })
    await queryGrant('device-123', { clientId: 'app-id', fetch })
    assert.strictEqual(calls[0].url, 'https://github.com/login/oauth/access_token')
    assert.strictEqual(calls[0].body.client_id, 'app-id')
    assert.strictEqual(calls[0].body.device_code, 'device-123')
    assert.ok(!('client_secret' in calls[0].body))
  })

  it('許可されたら、認証情報を受け取る', async () => {
    const { fetch } = fakeLogin({ access_token: 'gho_abc', token_type: 'bearer', scope: 'repo' })
    assert.deepStrictEqual(
      await queryGrant('device-123', { clientId: 'app-id', fetch }),
      { state: 'granted', credential: { token: 'gho_abc' } },
    )
  })

  it('まだ応じていない・問い合わせが早すぎる・許可されなかった・時間切れを区別する', async () => {
    const states = {
      authorization_pending: 'pending',
      slow_down: 'slowDown',
      access_denied: 'denied',
      expired_token: 'expired',
    }
    for (const [error, state] of Object.entries(states)) {
      const { fetch } = fakeLogin({ error })
      assert.deepStrictEqual(await queryGrant('device-123', { clientId: 'app-id', fetch }), { state })
    }
  })

  it('通信できなかった・知らない答えだったときは、誤りにする', async () => {
    await assert.rejects(
      queryGrant('device-123', { clientId: 'app-id', fetch: async () => { throw new Error('down') } }),
      (e) => e instanceof GitHubConnectionError && e.kind === 'unreachable',
    )
    const { fetch } = fakeLogin({ error: 'incorrect_device_code' })
    await assert.rejects(queryGrant('device-123', { clientId: 'app-id', fetch }), (e) => e instanceof GitHubConnectionError && e.kind === 'api')
  })
})
