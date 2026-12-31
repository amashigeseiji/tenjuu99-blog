import { setTimeout as sleep } from 'node:timers/promises'
import { GitHubConnectionError } from '../publishing/gitHubConnection.js'

/**
 * @vocab 接続コード
 * @typedef {object} LinkCode
 * @property {string} code 作成者が GitHub の画面に入れる短い文字列
 * @property {string} entryUrl コードを入れる GitHub の画面の場所
 * @property {number} expiresInSeconds 使えなくなるまでの時間（秒）
 */

/**
 * つないだ結果。linked: つながった／denied: 許可されなかった／expired: 時間切れ
 * @typedef {'linked'|'denied'|'expired'} LinkOutcome
 */

/**
 * 認可フローが頼る相手。
 * @typedef {object} AuthorizationFlowDeps
 * @property {{ requestLinkCode: () => Promise<import('./gitHubAuthorizationClient.js').IssuedLinkCode>,
 *              queryGrant: (inquiryKey: string) => Promise<import('./gitHubAuthorizationClient.js').GrantResult> }} gate GitHub 認可クライアント
 * @property {(credential: import('../publishing/credential.js').Credential) => void} place 認証情報を手元に置く（認証情報ストア）
 * @property {(seconds: number) => Promise<void>} [wait] 次の問い合わせまで待つ（テスト等での注入用）
 */

/** 問い合わせが早すぎると言われたときに、間隔に足す秒数 */
const SLOW_DOWN_SECONDS = 5

/**
 * @vocab 認可フロー
 * @test tests/github-link/authorizationFlow.test.js
 * 接続コードを得る。得ただけでは何も置かれない（作成者が GitHub の画面で応じるのを待つ段階）。
 * @param {Pick<AuthorizationFlowDeps, 'gate'>} deps
 * @returns {Promise<import('./gitHubAuthorizationClient.js').IssuedLinkCode>}
 */
export async function obtainLinkCode({ gate }) {
  return await gate.requestLinkCode()
}

/**
 * @vocab 認可フロー
 * @test tests/github-link/authorizationFlow.test.js
 * 作成者が GitHub の画面で応じるのを見届ける。許可されたら認証情報を手元に置く。
 * 接続コードの期限までに結果が出なければ、時間切れとする。途中で通信できなくても、期限までは続ける。
 * 通信できない以外の誤り（待っても直らないもの）は、待ち続けずにそのまま投げる。
 * @param {import('./gitHubAuthorizationClient.js').IssuedLinkCode} issued 得た接続コード
 * @param {AuthorizationFlowDeps} deps
 * @returns {Promise<LinkOutcome>}
 */
export async function witnessGrant(issued, { gate, place, wait = (seconds) => sleep(seconds * 1000) }) {
  let interval = issued.intervalSeconds
  let elapsed = 0
  while (elapsed + interval <= issued.linkCode.expiresInSeconds) {
    await wait(interval)
    elapsed += interval
    let result
    try {
      result = await gate.queryGrant(issued.inquiryKey)
    } catch (e) {
      if (e instanceof GitHubConnectionError && e.kind === 'unreachable') continue
      throw e
    }
    if (result.state === 'granted') {
      place(result.credential)
      return 'linked'
    }
    if (result.state === 'denied' || result.state === 'expired') return result.state
    if (result.state === 'slowDown') interval += SLOW_DOWN_SECONDS
  }
  return 'expired'
}
