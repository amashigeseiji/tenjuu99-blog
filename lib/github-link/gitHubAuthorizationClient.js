import { GitHubConnectionError } from '../publishing/gitHubConnection.js'

/**
 * GitHub 認可クライアントが話しかけるときに要る周辺の情報。
 * @typedef {object} AuthorizationClientOptions
 * @property {string} clientId GitHub に登録したアプリの識別子（秘密ではない）
 * @property {typeof fetch} [fetch] 通信の関数（テスト等での注入用）
 * @property {string} [loginBase] GitHub の許可の入口（既定は GitHub 本体）
 */

/**
 * 発行してもらった接続コードと、その許可の結果を問い合わせるための手がかり。
 * @typedef {object} IssuedLinkCode
 * @property {import('./authorizationFlow.js').LinkCode} linkCode 作成者に示す接続コード
 * @property {string} inquiryKey 許可の結果を問い合わせるときに示す鍵（作成者には見せない）
 * @property {number} intervalSeconds 問い合わせの間隔（秒）
 */

/**
 * 許可の結果。pending: まだ応じていない／slowDown: 問い合わせが早すぎる／
 * granted: 許可された（認証情報つき）／denied: 許可されなかった／expired: 時間切れ
 * @typedef {{ state: 'pending' } | { state: 'slowDown' } | { state: 'denied' } | { state: 'expired' }
 *   | { state: 'granted', credential: import('../publishing/credential.js').Credential }} GrantResult
 */

/**
 * アプリの識別子が設定されていない、という誤り。待っても・やり直しても直らないので、ほかの誤りと見分けられるようにする。
 */
export class AppIdentifierMissingError extends GitHubConnectionError {
  constructor() {
    super('api', 'GitHub につなぐためのアプリの識別子が設定されていません')
    this.name = 'AppIdentifierMissingError'
  }
}

/** GitHub の答えに期限が無いときの、接続コードの期限（秒） */
const DEFAULT_EXPIRES_IN_SECONDS = 900

/** GitHub の答えに間隔が無いときの、問い合わせの間隔（秒） */
const DEFAULT_INTERVAL_SECONDS = 5

/**
 * 正の数ならその値を、そうでなければ決まった値を返す。
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
const positiveOr = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback)

/** GitHub の許可の入口の既定 */
const DEFAULT_LOGIN_BASE = 'https://github.com'

/** 求める許し: 作成者が読み書きできるリポジトリ全部（届く先ごとには分けない） */
const SCOPE = 'repo'

/** 許可の結果の問い合わせで示す、この手続きの種類 */
const GRANT_TYPE = 'urn:ietf:params:oauth:grant-type:device_code'

/** GitHub の答えの error → 許可の結果（ここに無いものは誤り） */
const STATE_BY_ERROR = {
  authorization_pending: 'pending',
  slow_down: 'slowDown',
  access_denied: 'denied',
  expired_token: 'expired',
}

/**
 * 許可の入口に問い合わせて、答え（JSON）を受け取る。届かない事情は種別つきの誤りにする。
 * @param {string} path
 * @param {Record<string, string>} body
 * @param {AuthorizationClientOptions} options
 * @returns {Promise<Record<string, any>>}
 */
const ask = async (path, body, { clientId, fetch: fetchImpl = globalThis.fetch, loginBase = DEFAULT_LOGIN_BASE }) => {
  if (!clientId) throw new AppIdentifierMissingError()
  let response
  try {
    response = await fetchImpl(`${loginBase}${path}`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ client_id: clientId, ...body }),
    })
  } catch (cause) {
    throw new GitHubConnectionError('unreachable', `GitHub に届きません: ${cause?.message ?? cause}`, { cause })
  }
  let answer = {}
  try { answer = await response.json() } catch { /* 本文が JSON でない */ }
  if (!response.ok) {
    throw new GitHubConnectionError('api', `GitHub がエラーを返しました（${response.status}）: ${answer?.message ?? answer?.error ?? ''}`, { status: response.status })
  }
  return answer ?? {}
}

/**
 * @vocab GitHub 認可クライアント
 * @test tests/github-link/gitHubAuthorizationClient.test.js
 * 接続コードを発行してもらう。秘密の鍵は使わない（アプリの識別子だけを示す）。
 * @param {AuthorizationClientOptions} options
 * @returns {Promise<IssuedLinkCode>}
 */
export async function requestLinkCode(options) {
  const answer = await ask('/login/device/code', { scope: SCOPE }, options)
  if (!answer.device_code || !answer.user_code) {
    throw new GitHubConnectionError('api', `GitHub から接続コードを受け取れませんでした: ${answer.error ?? ''}`)
  }
  return {
    linkCode: {
      code: answer.user_code,
      entryUrl: answer.verification_uri,
      expiresInSeconds: positiveOr(answer.expires_in, DEFAULT_EXPIRES_IN_SECONDS),
    },
    inquiryKey: answer.device_code,
    intervalSeconds: positiveOr(answer.interval, DEFAULT_INTERVAL_SECONDS),
  }
}

/**
 * @vocab GitHub 認可クライアント
 * @test tests/github-link/gitHubAuthorizationClient.test.js
 * 発行してもらった接続コードの、許可の結果を問い合わせる。
 * @param {string} inquiryKey 発行のときに受け取った鍵
 * @param {AuthorizationClientOptions} options
 * @returns {Promise<GrantResult>}
 */
export async function queryGrant(inquiryKey, options) {
  const answer = await ask('/login/oauth/access_token', { device_code: inquiryKey, grant_type: GRANT_TYPE }, options)
  if (answer.access_token) return { state: 'granted', credential: { token: answer.access_token } }
  const state = STATE_BY_ERROR[answer.error]
  if (!state) {
    throw new GitHubConnectionError('api', `GitHub から許可の結果を受け取れませんでした: ${answer.error ?? ''}`)
  }
  return { state }
}
