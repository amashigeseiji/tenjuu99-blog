/** 届かない理由ごとの、作成者向けの言葉 */
const REASON_TEXT = {
  offline: 'テンプレートの置き場と通信できませんでした。ネットワークの接続を確かめてください。',
  noCredential: 'テンプレートの置き場に届くための認証情報がありません。GitHub につなぐと、最新のテンプレートを取り寄せられます。',
  unauthorized: 'テンプレートの置き場に届くための認証情報が通りませんでした。GitHub につなぎ直すと、最新のテンプレートを取り寄せられます。',
  notFound: 'テンプレートの置き場が見つかりませんでした。',
  other: 'テンプレートの置き場から読み取れませんでした。',
}

/**
 * 取り寄せ状態ごとの、作成者向けの言葉（最新のときは何も示さない）。
 * 「なし」のときはコンテンツルートを開けないので、その文はエディタの画面ではなく、開けなかったことを伝える場所に出る。
 */
const STATE_TEXT = {
  previous: '最新のテンプレートを確かめられませんでした。前に取り寄せたテンプレートで表示しています。',
  none: 'テンプレートを取り寄せられないため、開けませんでした。',
}

/**
 * @vocab テンプレート状態表示
 * @test tests/editor/templateSetAvailabilityNotice.test.js
 * #テンプレートの取り寄せ状態 と #届かない理由 を、作成者の言葉にする。
 * 最新のとき・状態が無いとき（テンプレートの指定が無い）は、何も示さない（空文字）。
 * @param {{ state: 'latest'|'previous'|'none'|null, reason: string|null }} availability
 * @returns {string}
 */
export function noticeFor({ state, reason }) {
  const stateText = STATE_TEXT[state]
  if (!stateText) return ''
  return `${stateText}（${REASON_TEXT[reason] ?? REASON_TEXT.other}）`
}

/**
 * @vocab テンプレート状態表示
 * @test tests/editor/templateSetAvailabilityNotice.test.js
 * #テンプレート状態取得口 に聞いた結果を、画面の場所に示す。
 * 示すことが無いとき・聞けなかったときは、画面に何も増やさない。
 * 幅が足りず途中で切れても全文を読めるよう、同じ文を title にも置く。
 * @param {{ el: { textContent: string, title: string, hidden: boolean }|null, fetch?: typeof fetch }} deps
 * @returns {Promise<void>}
 */
export async function initTemplateSetAvailabilityNotice({ el, fetch: fetchImpl = globalThis.fetch }) {
  if (!el) return
  let text = ''
  try {
    const res = await fetchImpl('/template-set-availability')
    if (res.ok) text = noticeFor(await res.json())
  } catch {
    // 聞けなかったときは何も示さない（原稿を書く妨げにしない）
  }
  if (!text) return
  el.textContent = text
  el.title = text
  el.hidden = false
}
