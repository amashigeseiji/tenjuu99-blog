/** つながりの状態ごとの、作成者向けの言葉（つながっているときは何も示さない） */
const STATE_TEXT = {
  notLinked: 'GitHub につながっていません。公開やテンプレートの取り寄せには、つなぐ必要があります。→ GitHub につなぐ',
  broken: 'GitHub とのつながりが通らなくなりました。もう一度つなぐ必要があります。→ GitHub につなぐ',
}

/** つなぐ画面の入口 */
const LINK_SCREEN_PATH = '/github-link'

/**
 * @vocab つながり通知
 * @test tests/editor/linkNotice.test.js
 * #GitHub とのつながり が「つながっていない」「通らなくなった」のとき、そのことを、 #つなぐ画面 への入口として示す。
 * つながっているとき・状態が無いときは、何も示さない。
 * 幅が足りず途中で切れても全文を読めるよう、同じ文を title にも置く。
 * @param {{ textContent: string, title: string, href: string, hidden: boolean }|null} el 知らせを示す画面の場所（入口を兼ねる）
 * @param {'notLinked'|'linked'|'broken'|null} state GitHub とのつながりの状態
 * @param {string} returnTo つないだあとに戻る場所
 * @returns {void}
 */
export function showLinkNotice(el, state, returnTo) {
  if (!el) return
  const text = STATE_TEXT[state] ?? ''
  el.textContent = text
  el.title = text
  el.hidden = !text
  if (text) el.href = `${LINK_SCREEN_PATH}?return=${encodeURIComponent(returnTo)}`
}

/**
 * @vocab つながり通知
 * @test tests/editor/linkNotice.test.js
 * #つながり状態エンドポイント に聞いた状態を、画面の場所に示す。
 * 聞けなかったときは、画面に何も増やさない（原稿を書く妨げにしない）。
 * @param {{ el: Parameters<typeof showLinkNotice>[0], returnTo: string, fetch?: typeof fetch }} deps
 * @returns {Promise<void>}
 */
export async function initLinkNotice({ el, returnTo, fetch: fetchImpl = globalThis.fetch }) {
  if (!el) return
  try {
    const res = await fetchImpl('/github-link-state')
    if (res.ok) showLinkNotice(el, (await res.json()).state, returnTo)
  } catch {
    // 聞けなかったときは何も示さない
  }
}
