import { templateSetAvailability } from '@tenjuu99/blog/lib/config.js'
import { createJsonGetHandler } from './handlerFoundation.js'

export const path = '/template-set-availability'

/**
 * @vocab テンプレート状態取得口
 * @test tests/editor/templateSetAvailabilityEndpoint.test.js
 * #テンプレートの取り寄せ状態 と #届かない理由 を、エディタの画面に答える形にする。
 * 答えるのはコンテンツルートを開いたときの状態で、開いているあいだは変わらない。
 * プログラムの誤りの文は含めない（画面の言葉は #テンプレート状態表示 が与える）。
 * @param {import('@tenjuu99/blog/lib/templateSetFetcher.js').TemplateSetAvailability|null} availability
 *   開いたときの取り寄せ状態。テンプレートの指定が無いコンテンツルートでは null
 * @returns {{ state: 'latest'|'previous'|'none'|null, reason: string|null }}
 */
export function answer(availability) {
  return { state: availability?.state ?? null, reason: availability?.reason ?? null }
}

export const get = createJsonGetHandler('template-set-availability', async () => ({
  body: answer(templateSetAvailability),
}))
