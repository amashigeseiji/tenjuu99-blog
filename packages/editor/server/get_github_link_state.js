import config from '@tenjuu99/blog/lib/config.js'
import { rootDir } from '@tenjuu99/blog/lib/dir.js'
import { deriveLinkState, reachTargetsOf } from '@tenjuu99/blog/lib/github-link/linkChecker.js'
import { createCredentialProvider, defaultCredentialLocation } from '@tenjuu99/blog/lib/publishing/credential.js'
import { createJsonGetHandler } from './handlerFoundation.js'

export const path = '/github-link-state'

/**
 * @vocab つながり状態エンドポイント
 * @test tests/editor/linkStateEndpoint.test.js
 * #GitHub とのつながり の状態を、編集画面に答える形にする。
 * @param {import('@tenjuu99/blog/lib/github-link/linkChecker.js').GitHubLinkState|null|undefined} state
 *   GitHub とのつながりの状態。GitHub を使わないコンテンツルート・確かめられなかったときは null
 * @returns {{ state: 'notLinked'|'linked'|'broken'|null }}
 */
export function answer(state) {
  return { state: state ?? null }
}

export const get = createJsonGetHandler('github-link-state', async () => {
  // GitHub にある届く先が無いコンテンツルートでは、つながりを確かめない（知らせも出さない）
  const targets = reachTargetsOf(config)
  if (targets.length === 0) return { body: answer(null) }
  const state = await deriveLinkState({
    credentialProvider: createCredentialProvider({ location: defaultCredentialLocation(rootDir), means: 'github' }),
    ...(targets[0].github.api_base ? { apiBase: targets[0].github.api_base } : {}),
  })
  return { body: answer(state) }
})
