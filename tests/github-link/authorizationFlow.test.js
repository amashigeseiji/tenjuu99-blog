import { describe, it } from 'node:test'
import assert from 'node:assert'
import { obtainLinkCode, witnessGrant } from '../../lib/github-link/authorizationFlow.js'
import { GitHubConnectionError } from '../../lib/publishing/gitHubConnection.js'

const issued = {
  linkCode: { code: 'WDJB-MJHT', entryUrl: 'https://github.com/login/device', expiresInSeconds: 900 },
  inquiryKey: 'device-123',
  intervalSeconds: 5,
}

/** 決めた順に許可の結果を返す GitHub 認可クライアントと、置かれた認証情報・待った秒数の記録 */
const setup = (results) => {
  const queue = [...results]
  const asked = []
  const placed = []
  const waited = []
  return {
    asked, placed, waited,
    deps: {
      gate: {
        requestLinkCode: async () => issued,
        queryGrant: async (key) => { asked.push(key); return queue.shift() },
      },
      place: (credential) => placed.push(credential),
      wait: async (seconds) => { waited.push(seconds) },
    },
  }
}

describe('認可フローは、接続コードを得られる', () => {
  it('GitHub 認可クライアントに発行してもらった接続コードを、そのまま得る', async () => {
    const { deps } = setup([])
    assert.deepStrictEqual(await obtainLinkCode(deps), issued)
  })

  it('得ただけでは、認証情報は置かれない', async () => {
    const { deps, placed } = setup([])
    await obtainLinkCode(deps)
    assert.deepStrictEqual(placed, [])
  })
})

describe('認可フローは、許可の結果を見届けて、認証情報を手元に置ける', () => {
  it('作成者が応じるまで、決められた間隔で問い合わせを続ける', async () => {
    const { deps, asked, waited } = setup([{ state: 'pending' }, { state: 'pending' }, { state: 'granted', credential: { token: 'gho_abc' } }])
    await witnessGrant(issued, deps)
    assert.deepStrictEqual(asked, ['device-123', 'device-123', 'device-123'])
    assert.deepStrictEqual(waited, [5, 5, 5], '問い合わせの前に毎回、間隔を空ける')
  })

  it('許可されたら、受け取った認証情報を手元に置いて「つながった」とする', async () => {
    const { deps, placed } = setup([{ state: 'granted', credential: { token: 'gho_abc' } }])
    assert.strictEqual(await witnessGrant(issued, deps), 'linked')
    assert.deepStrictEqual(placed, [{ token: 'gho_abc' }])
  })

  it('許可されなかったら、何も置かずに「許可されなかった」とする', async () => {
    const { deps, placed } = setup([{ state: 'pending' }, { state: 'denied' }])
    assert.strictEqual(await witnessGrant(issued, deps), 'denied')
    assert.deepStrictEqual(placed, [])
  })

  it('時間切れになったら、何も置かずに「時間切れ」とする', async () => {
    const { deps, placed } = setup([{ state: 'expired' }])
    assert.strictEqual(await witnessGrant(issued, deps), 'expired')
    assert.deepStrictEqual(placed, [])
  })

  it('問い合わせが早すぎると言われたら、間隔を広げて続ける', async () => {
    const { deps, waited } = setup([{ state: 'slowDown' }, { state: 'granted', credential: { token: 'gho_abc' } }])
    assert.strictEqual(await witnessGrant(issued, deps), 'linked')
    assert.deepStrictEqual(waited, [5, 10])
  })

  it('GitHub が時間切れを告げなくても、接続コードの期限を過ぎたら「時間切れ」とする', async () => {
    const short = { ...issued, linkCode: { ...issued.linkCode, expiresInSeconds: 12 } }
    const { deps, asked } = setup(Array.from({ length: 10 }, () => ({ state: 'pending' })))
    assert.strictEqual(await witnessGrant(short, deps), 'expired')
    assert.strictEqual(asked.length, 2, '期限までの問い合わせだけを行う')
  })

  it('問い合わせの途中で通信できなくなっても、期限までは続ける', async () => {
    const { deps } = setup([])
    let calls = 0
    deps.gate.queryGrant = async () => {
      calls++
      if (calls === 1) throw new GitHubConnectionError('unreachable', 'GitHub に届きません: down')
      return { state: 'granted', credential: { token: 'gho_abc' } }
    }
    assert.strictEqual(await witnessGrant(issued, deps), 'linked')
  })

  it('通信できない以外の誤り（待っても直らないもの）では、待ち続けずに誤りを伝える', async () => {
    const { deps } = setup([])
    let calls = 0
    deps.gate.queryGrant = async () => { calls++; throw new GitHubConnectionError('api', 'incorrect_client_credentials') }
    await assert.rejects(witnessGrant(issued, deps), (e) => e instanceof GitHubConnectionError && e.kind === 'api')
    assert.strictEqual(calls, 1)
  })
})
