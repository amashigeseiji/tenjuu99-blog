import { shouldStop } from '../templateSetFetcher.js'

/**
 * コンテンツルートを開くときの起動モード。
 * editor: 編集画面を開く／linkOnly: つなぐ画面だけを出す／stop: 開かずに止まる
 * @typedef {'editor'|'linkOnly'|'stop'} StartupMode
 */

/** つなげば解ける見込みのある、届かない理由 */
const REASONS_SOLVED_BY_LINKING = ['noCredential', 'unauthorized']

/**
 * @vocab 起動モード判定器
 * @test tests/github-link/startupModeResolver.test.js
 * テンプレートの取り寄せ状態から、起動モードを決める。開けないとき、理由が認証情報なら
 * つなぐ画面だけを出す。それ以外の理由（通信できない・置き場が見つからない等）なら、今までどおり止まる。
 * @param {import('../templateSetFetcher.js').TemplateSetAvailability|null} availability
 *   開いたときの取り寄せ状態。テンプレートの指定が無いコンテンツルートでは null
 * @returns {StartupMode}
 */
export function resolveStartupMode(availability) {
  if (!shouldStop('open', availability)) return 'editor'
  return REASONS_SOLVED_BY_LINKING.includes(availability.reason) ? 'linkOnly' : 'stop'
}
