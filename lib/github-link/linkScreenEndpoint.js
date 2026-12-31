import fs from 'node:fs'
import { GitHubConnectionError } from '../publishing/gitHubConnection.js'
import { createCredentialProvider, defaultCredentialLocation } from '../publishing/credential.js'
import { placeCredential } from '../publishing/credentialStore.js'
import { requestLinkCode, queryGrant, AppIdentifierMissingError } from './gitHubAuthorizationClient.js'
import { obtainLinkCode, witnessGrant } from './authorizationFlow.js'
import { verifyReach, reachTargetsOf } from './linkChecker.js'

/** 認証情報の置き場所での手段名（認証情報提供者が読むのと同じ区切り） */
const CREDENTIAL_MEANS = 'github'

/**
 * 認可フローの進み具合。idle: 始めていない（始められなかったときは failure つき）／
 * waiting: 許可を待っている（接続コードつき）／
 * linked・denied・expired: つないだ結果（つながったときは、届く先ごとの結果つき）
 * @typedef {object} LinkProgress
 * @property {'idle'|'waiting'|import('./authorizationFlow.js').LinkOutcome} state
 * @property {import('./authorizationFlow.js').LinkCode} [linkCode]
 * @property {import('./linkChecker.js').ReachResult[]} [reach]
 * @property {'offline'|'notConfigured'|'other'} [failure] 始められなかった・続けられなかったわけ
 *   （offline: 通信／notConfigured: アプリの識別子が設定されていない／other: それ以外）
 */

/**
 * @typedef {object} LinkScreenEndpointDeps
 * @property {() => Promise<import('./gitHubAuthorizationClient.js').IssuedLinkCode>} obtainLinkCode 認可フロー: 接続コードを得る
 * @property {(issued: import('./gitHubAuthorizationClient.js').IssuedLinkCode) => Promise<import('./authorizationFlow.js').LinkOutcome>} witnessGrant 認可フロー: 許可の結果を見届ける
 * @property {() => Promise<import('./linkChecker.js').ReachResult[]>} verifyReach つながりチェッカー: 届く先ごとに確かめる
 */

/** エンドポイントの受け持ちの入口 */
export const LINK_SCREEN_PATH = '/github-link'

/** つなぐ画面として渡すファイル（パス → 置き場所と種類） */
const SCREEN_FILES = {
  [LINK_SCREEN_PATH]: { file: new URL('./linkScreen.html', import.meta.url), contentType: 'text/html; charset=utf-8' },
  [`${LINK_SCREEN_PATH}/linkScreen.js`]: { file: new URL('./linkScreen.js', import.meta.url), contentType: 'text/javascript; charset=utf-8' },
}

/**
 * @param {number} status
 * @param {LinkProgress} progress
 * @returns {{ status: number, contentType: string, body: string }}
 */
const json = (status, progress) => ({ status, contentType: 'application/json', body: JSON.stringify(progress) })

/**
 * 誤りから、始められなかった・続けられなかったわけを答える（誤りの文は画面に渡さない）。
 * @param {unknown} error
 * @returns {'offline'|'notConfigured'|'other'}
 */
const failureOf = (error) => {
  if (error instanceof AppIdentifierMissingError) return 'notConfigured'
  return error instanceof GitHubConnectionError && error.kind === 'unreachable' ? 'offline' : 'other'
}

/**
 * @vocab つなぐ画面エンドポイント
 * @test tests/github-link/linkScreenEndpoint.test.js
 * つなぐ画面からの問い合わせに答える。認可フローを始めること、その進み具合を答えること、
 * つなぐ画面そのものを渡すことを受け持つ。進み具合は、開いているあいだ覚えている（一度に一つの接続コード）。
 * @param {LinkScreenEndpointDeps} deps
 * @returns {{ answer: (method: string, path: string) => Promise<{ status: number, contentType: string, body: string }|null> }}
 *   answer は、受け持ちでない問い合わせには null を返す
 */
export function createLinkScreenEndpoint(deps) {
  /** @type {LinkProgress} */
  let progress = { state: 'idle' }
  /** いま見届けている接続コードの通し番号（やり直したら、前の見届けの結果は捨てる） */
  let attempt = 0

  const start = async () => {
    const current = ++attempt
    let issued
    try {
      issued = await deps.obtainLinkCode()
    } catch (e) {
      console.log(`[github-link] 接続コードを得られませんでした: ${e?.message ?? e}`)
      progress = { state: 'idle', failure: failureOf(e) }
      return json(502, progress)
    }
    progress = { state: 'waiting', linkCode: issued.linkCode }
    Promise.resolve()
      .then(() => deps.witnessGrant(issued))
      .then(async (outcome) => {
        if (current !== attempt) return
        const reach = outcome === 'linked' ? await deps.verifyReach() : null
        if (current !== attempt) return
        progress = reach ? { state: outcome, reach } : { state: outcome }
      })
      .catch((e) => {
        if (current !== attempt) return
        console.log(`[github-link] つなぐ途中で誤りが起きました: ${e?.message ?? e}`)
        progress = { state: 'idle', failure: failureOf(e) }
      })
    return json(200, progress)
  }

  const answer = async (method, path) => {
    if (method === 'POST' && path === `${LINK_SCREEN_PATH}/start`) return await start()
    if (method !== 'GET') return null
    if (path === `${LINK_SCREEN_PATH}/progress`) return json(200, progress)
    const screenFile = SCREEN_FILES[path]
    if (screenFile) {
      return { status: 200, contentType: screenFile.contentType, body: fs.readFileSync(screenFile.file, 'utf-8') }
    }
    return null
  }

  return { answer }
}

/**
 * アプリが GitHub に登録している識別子（秘密ではない）。環境変数 BLOG_GITHUB_CLIENT_ID、
 * またはサイト固有の設定の github_link.client_id で差し替えられる（空の指定は、指定が無いものとして扱う）。
 */
const DEFAULT_CLIENT_ID = 'Ov23liTMcHzfNh4qEwHa'

/**
 * @vocab つなぐ画面エンドポイント
 * @test tests/github-link/linkScreenEndpoint.test.js
 * コンテンツルートのつなぐ画面エンドポイントを組み立てる。認可フロー・GitHub 認可クライアント・
 * 認証情報ストア・つながりチェッカーを、そのコンテンツルートの置き場所と届く先に結びつける。
 * @param {object} options
 * @param {string} options.contentRoot コンテンツルート（認証情報の置き場所の基準）
 * @param {object} options.siteConfig サイト固有の設定（届く先の識別、github_link.client_id・login_base）
 * @param {Record<string, string|undefined>} [options.env] 環境変数
 * @param {typeof fetch} [options.fetch] 通信の関数（テスト等での注入用）
 * @param {(seconds: number) => Promise<void>} [options.wait] 問い合わせの間隔の待ち方（テスト等での注入用）
 * @returns {ReturnType<typeof createLinkScreenEndpoint>}
 */
export function createContentRootLinkEndpoint({ contentRoot, siteConfig, env = process.env, fetch: fetchImpl, wait }) {
  const location = defaultCredentialLocation(contentRoot)
  const credentialProvider = createCredentialProvider({ location, means: CREDENTIAL_MEANS })
  const clientOptions = {
    clientId: env.BLOG_GITHUB_CLIENT_ID || siteConfig?.github_link?.client_id || DEFAULT_CLIENT_ID,
    ...(siteConfig?.github_link?.login_base ? { loginBase: siteConfig.github_link.login_base } : {}),
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  }
  const gate = {
    requestLinkCode: () => requestLinkCode(clientOptions),
    queryGrant: (inquiryKey) => queryGrant(inquiryKey, clientOptions),
  }
  return createLinkScreenEndpoint({
    obtainLinkCode: () => obtainLinkCode({ gate }),
    witnessGrant: (issued) => witnessGrant(issued, {
      gate,
      place: (credential) => placeCredential(location, CREDENTIAL_MEANS, credential),
      ...(wait ? { wait } : {}),
    }),
    verifyReach: () => verifyReach(reachTargetsOf(siteConfig), { credentialProvider, ...(fetchImpl ? { fetch: fetchImpl } : {}) }),
  })
}
