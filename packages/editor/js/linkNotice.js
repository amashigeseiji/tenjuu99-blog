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
 * 入口を押されたら、書きかけの保存を済ませてから（beforeLeave）、押した時点で開いている場所を戻り先にして
 * つなぐ画面へ進む。保存できなかったときは進まない（編集画面に留まる）。
 * @param {object} deps
 * @param {(Parameters<typeof showLinkNotice>[0] & { addEventListener?: (type: string, fn: (event: { preventDefault: () => void }) => void) => void })|null} deps.el
 * @param {string|(() => string)} deps.returnTo つないだあとに戻る場所。関数なら、示すとき・押されたときに読む
 *   （開いたあとで表示対象を切り替えても、いまの場所に戻れる）
 * @param {() => Promise<boolean>} [deps.beforeLeave] つなぐ画面へ進む前に済ませること。false なら進まない
 * @param {(url: string) => void} [deps.navigate] つなぐ画面へ進む手段
 * @param {typeof fetch} [deps.fetch]
 * @returns {Promise<void>}
 */
export async function initLinkNotice({
  el, returnTo, beforeLeave,
  navigate = (url) => globalThis.location.assign(url),
  fetch: fetchImpl = globalThis.fetch,
}) {
  if (!el) return
  const currentReturnTo = () => (typeof returnTo === 'function' ? returnTo() : returnTo)
  el.addEventListener?.('click', async (event) => {
    event.preventDefault()
    if (beforeLeave && !(await beforeLeave())) return
    navigate(`${LINK_SCREEN_PATH}?return=${encodeURIComponent(currentReturnTo())}`)
  })
  try {
    const res = await fetchImpl('/github-link-state')
    if (res.ok) showLinkNotice(el, (await res.json()).state, currentReturnTo())
  } catch {
    // 聞けなかったときは何も示さない
  }
}
