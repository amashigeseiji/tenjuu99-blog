import { createGitHubConnection } from '../publishing/gitHubConnection.js'
import { unreachableReason } from '../templateSourceReader.js'

/**
 * @vocab GitHub とのつながり
 * notLinked: つながっていない／linked: つながっている／broken: 通らなくなった
 * @typedef {'notLinked'|'linked'|'broken'} GitHubLinkState
 */

/**
 * 届く先。remote: 原稿のリモート／templateSource: テンプレートの置き場
 * @typedef {object} ReachTarget
 * @property {'remote'|'templateSource'} target
 * @property {{ owner: string, repo: string, branch?: string, api_base?: string }} github 届く先の識別
 */

/**
 * 届く先ごとの、届くかどうか。
 * @typedef {object} ReachResult
 * @property {'remote'|'templateSource'} target
 * @property {boolean} reachable
 * @property {import('../templateSourceReader.js').UnreachableReason|null} reason 届かない理由（届くときは null）
 */

/**
 * @typedef {object} CheckOptions
 * @property {import('../publishing/credential.js').CredentialProvider} credentialProvider
 * @property {typeof fetch} [fetch] 通信の関数（テスト等での注入用）
 * @property {string} [apiBase] GitHub の入口（既定は GitHub 本体）
 */

/** GitHub の入口の既定 */
const DEFAULT_API_BASE = 'https://api.github.com'

/**
 * @vocab つながりチェッカー
 * @test tests/github-link/linkChecker.test.js
 * GitHub とのつながりの状態を導く。認証情報の有無と、それが本人として通るかだけで決まる
 * （届く先に届くかどうかは verifyReach が確かめる）。読むだけで、GitHub の側を書き換えない。
 * @param {CheckOptions} options
 * @returns {Promise<GitHubLinkState|null>} つながりの状態。確かめられなかった（通信できない等）ときは null
 */
export async function deriveLinkState({ credentialProvider, fetch: fetchImpl = globalThis.fetch, apiBase = DEFAULT_API_BASE }) {
  const credential = await credentialProvider()
  if (!credential?.token) return 'notLinked'
  let response
  try {
    response = await fetchImpl(`${apiBase}/user`, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${credential.token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
      },
    })
  } catch {
    return null
  }
  if (response.ok) return 'linked'
  if (response.status === 401) return 'broken'
  return null
}

/**
 * @vocab つながりチェッカー
 * @test tests/github-link/linkChecker.test.js
 * 届く先ごとに、届くかどうかを届かない理由つきで確かめる。届く先のいまの版を読めるかで確かめる
 * （読む通信しか送らない）。
 * @param {ReachTarget[]} targets 確かめる届く先
 * @param {Omit<CheckOptions, 'apiBase'>} options
 * @returns {Promise<ReachResult[]>}
 */
export async function verifyReach(targets, { credentialProvider, fetch: fetchImpl }) {
  const results = []
  for (const { target, github } of targets) {
    const connection = createGitHubConnection({
      owner: github.owner,
      repo: github.repo,
      branch: github.branch ?? 'main',
      ...(github.api_base ? { apiBase: github.api_base } : {}),
      credentialProvider,
      ...(fetchImpl ? { fetch: fetchImpl } : {}),
    })
    try {
      await connection.readCurrentVersionId()
      results.push({ target, reachable: true, reason: null })
    } catch (e) {
      results.push({ target, reachable: false, reason: unreachableReason(e) ?? 'other' })
    }
  }
  return results
}

/**
 * @vocab つながりチェッカー
 * @test tests/github-link/linkChecker.test.js
 * コンテンツルートの設定から、GitHub にある届く先を挙げる。原稿のリモート（公開手段が GitHub のとき）と、
 * テンプレートの置き場（置き場が GitHub のとき）。どちらも GitHub に無ければ空（GitHub を使わないコンテンツルート）。
 * @param {{ publish?: { means?: string, github?: ReachTarget['github'] }, template_source?: { github?: ReachTarget['github'] } }} siteConfig
 *   サイト固有の設定（blog.json）
 * @returns {ReachTarget[]}
 */
export function reachTargetsOf(siteConfig) {
  const targets = []
  const remote = siteConfig?.publish?.means === 'github' ? siteConfig.publish.github : null
  if (remote?.owner && remote?.repo) targets.push({ target: 'remote', github: remote })
  const templateSource = siteConfig?.template_source?.github
  if (templateSource?.owner && templateSource?.repo) targets.push({ target: 'templateSource', github: templateSource })
  return targets
}
