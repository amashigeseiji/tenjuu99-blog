// つなぐ画面。ブラウザでそのまま読み込まれるので、ほかのモジュールを import しない
// （テストでは DOM なしで読み込み、画面の場所を模したものを渡す）。

/**
 * 画面の場所（文と表示・非表示を持つもの）。
 * @typedef {{ textContent: string, hidden: boolean, href?: string }} ScreenPlace
 */

/**
 * @typedef {import('./authorizationFlow.js').LinkCode} LinkCode
 * @typedef {import('./authorizationFlow.js').LinkOutcome} LinkOutcome
 * @typedef {import('./linkChecker.js').ReachResult} ReachResult
 */

/**
 * @vocab つなぐ画面
 * @test tests/github-link/linkScreen.test.js
 * 接続コードと、コードを入れる GitHub の画面への入口を示す。
 * @param {{ code: ScreenPlace, entry: ScreenPlace, section?: ScreenPlace }} places
 * @param {LinkCode} linkCode
 * @returns {void}
 */
export function showLinkCode(places, linkCode) {
  places.code.textContent = linkCode.code
  places.code.hidden = false
  places.entry.href = linkCode.entryUrl
  places.entry.hidden = false
  if (places.section) places.section.hidden = false
}

/** つないだ結果ごとの、作成者向けの言葉 */
const OUTCOME_TEXT = {
  linked: 'GitHub につながりました。',
  denied: 'GitHub の画面で許可されなかったため、つながりませんでした。下のボタンから、もう一度つなぐことができます。',
  expired: '時間内に許可を確かめられなかったため、つながりませんでした。下のボタンから、もう一度つなぐことができます。',
}

/**
 * @vocab つなぐ画面
 * @test tests/github-link/linkScreen.test.js
 * つないだ結果（つながった・許可されなかった・時間切れ）を示す。
 * つながらなかったときは、同じ画面からやり直す入口を出す。
 * @param {{ result: ScreenPlace, retry: ScreenPlace }} places
 * @param {LinkOutcome} outcome
 * @returns {void}
 */
export function showLinkResult(places, outcome) {
  places.result.textContent = OUTCOME_TEXT[outcome] ?? ''
  places.result.hidden = !places.result.textContent
  places.retry.hidden = outcome === 'linked'
}

/** 届く先の、作成者向けの呼び名 */
const TARGET_NAME = {
  remote: '原稿のリモート',
  templateSource: 'テンプレートの置き場',
}

/** 届く先ごとの、見つからない（読むことが許されていない）ときに頼る相手 */
const NOT_FOUND_TEXT = {
  remote: '見つからないか、読み書きが許されていません。つなぎ直しても解けません。リモートの指定と、GitHub でのあなたの権限を確かめてください。',
  templateSource: '見つからないか、読むことが許されていません。つなぎ直しても解けません。テンプレートを管理している人に、読めるようにしてもらう必要があります。',
}

/** 届かない理由ごとの、作成者向けの言葉（notFound は届く先ごとに違う） */
const REASON_TEXT = {
  offline: '通信できませんでした。ネットワークの接続を確かめてください。',
  noCredential: '認証情報が通りませんでした。もう一度つないでください。',
  unauthorized: '認証情報が通りませんでした。もう一度つないでください。',
  other: '読み取れませんでした。',
}

/**
 * @vocab つなぐ画面
 * @test tests/github-link/linkScreen.test.js
 * つながったあと、届かなかった先とその理由を示す。全部に届いたときは何も示さない。
 * @param {{ unreachable: ScreenPlace }} places
 * @param {ReachResult[]} reach 届く先ごとの結果
 * @returns {void}
 */
export function showUnreachableTargets(places, reach) {
  const lines = reach
    .filter(r => !r.reachable)
    .map(r => {
      const reason = r.reason === 'notFound' ? NOT_FOUND_TEXT[r.target] : (REASON_TEXT[r.reason] ?? REASON_TEXT.other)
      return `GitHub にはつながりましたが、${TARGET_NAME[r.target] ?? '届く先'}には届きませんでした。${reason ?? REASON_TEXT.other}`
    })
  places.unreachable.textContent = lines.join('\n')
  places.unreachable.hidden = lines.length === 0
}

/** 始められなかった・続けられなかったときの、作成者向けの言葉 */
const FAILURE_TEXT = {
  offline: 'GitHub と通信できませんでした。ネットワークの接続を確かめてから、もう一度つないでください。',
  notConfigured: 'GitHub につなぐための設定（アプリの識別子）が、このアプリにまだありません。もう一度つないでも直りません。設定を入れてから開き直す必要があります。',
  other: 'GitHub につなぐ手続きを始められませんでした。時間をおいて、もう一度つないでください。',
}

/** 戻る場所を読み解くときの、仮の基準（このアプリの中の場所かどうかを見分けるためだけに使う） */
const APP_ORIGIN = 'http://app.invalid'

/**
 * つないだあとに戻る場所を、画面の場所の指定（?return=）から決める。このアプリの中の場所だけを受け付ける。
 * ブラウザと同じ読み解き方（\\ を / と同じに扱う、タブや改行を読み飛ばす）で確かめ、読み解いた形で返す。
 * @param {string} search 画面の URL の ? 以降
 * @returns {string}
 */
export function returnLocation(search) {
  const target = new URLSearchParams(search).get('return')
  if (!target || !target.startsWith('/')) return '/'
  let parsed
  try { parsed = new URL(target, APP_ORIGIN) } catch { return '/' }
  if (parsed.origin !== APP_ORIGIN || parsed.pathname.startsWith('/github-link')) return '/'
  return `${parsed.pathname}${parsed.search}${parsed.hash}`
}

/**
 * @vocab つなぐ画面
 * @test tests/github-link/linkScreen.test.js
 * つなぐ画面を動かす。つなぐ操作でつなぐ画面エンドポイントに開始を頼み、接続コードを示し、
 * 進み具合を聞き続けて結果を示す。つながって、テンプレートの置き場に届いたら、開き直しを頼む。
 * 応じてもらえたら、開くのを待って、開こうとしていた場所へ進む（止まった場面、または前に取り寄せた
 * テンプレートで開いているとき）。応じてもらえなければ、開き直しは要らないので、戻る入口を示す。
 * @param {object} deps
 * @param {{ start: any, retry: any, section: ScreenPlace, code: ScreenPlace, entry: ScreenPlace, waiting: ScreenPlace,
 *           result: ScreenPlace, unreachable: ScreenPlace, back: ScreenPlace }} deps.places 画面の場所
 * @param {{ search: string, assign: (url: string) => void }} deps.location 画面の場所の指定と、移動の手段
 * @param {typeof fetch} [deps.fetch]
 * @param {(ms: number) => Promise<void>} [deps.wait]
 * @returns {Promise<void>} 画面を開いたときの進み具合を示し終えたら解決する
 */
export async function initLinkScreen({
  places, location,
  fetch: fetchImpl = globalThis.fetch,
  wait = (ms) => new Promise(resolve => setTimeout(resolve, ms)),
}) {
  const returnTo = returnLocation(location.search)
  /** いま進めている試みの通し番号（やり直したら、前の試みの聞き続けをやめる） */
  let attempt = 0

  const showFailure = (failure) => {
    places.section.hidden = true
    places.waiting.hidden = true
    places.result.textContent = FAILURE_TEXT[failure] ?? FAILURE_TEXT.other
    places.result.hidden = false
    places.retry.hidden = false
  }

  /** コンテンツルートが開くのを待って、開こうとしていた場所へ進む */
  const proceedAfterReopen = async () => {
    places.waiting.textContent = 'コンテンツルートを開いています…'
    places.waiting.hidden = false
    for (let i = 0; i < 300; i++) {
      await wait(1000)
      try {
        if ((await fetchImpl('/github-link/progress')).ok) break
      } catch { /* まだ開いていない */ }
    }
    location.assign(returnTo)
  }

  /** 開いているコンテンツルートの編集画面へ戻る入口を示す */
  const showBack = () => {
    places.back.href = returnTo
    places.back.hidden = false
  }

  const afterLinked = async (reach, opened) => {
    // テンプレートの置き場に届かないままでは開き直しても開けないので、開き直しは頼まず、この画面に理由を出したままにする。
    // 開いているコンテンツルートから来たときは、いまの編集画面へ戻れる（開けないあいだは、戻ってもこの画面に案内されるだけ）
    if (reach.some(r => r.target === 'templateSource' && !r.reachable)) {
      if (opened) showBack()
      return
    }
    let reopening = false
    try {
      const res = await fetchImpl('/github-link/reopen', { method: 'POST' })
      reopening = res.status === 202
    } catch { /* 開き直しを頼めなかった */ }
    if (reopening) return await proceedAfterReopen()
    showBack()
  }

  /** 進み具合を示す。結果が出ていれば true（聞き続けなくてよい） */
  const show = async (progress) => {
    if (progress.state === 'waiting') {
      showLinkCode(places, progress.linkCode)
      places.waiting.textContent = 'GitHub の画面で許可されるのを待っています…'
      places.waiting.hidden = false
      return false
    }
    places.section.hidden = true
    places.waiting.hidden = true
    if (progress.state === 'idle') {
      if (progress.failure) showFailure(progress.failure)
      return true
    }
    showLinkResult(places, progress.state)
    showUnreachableTargets(places, progress.reach ?? [])
    if (progress.state === 'linked') await afterLinked(progress.reach ?? [], progress.opened === true)
    return true
  }

  const follow = async (current) => {
    while (current === attempt) {
      await wait(2000)
      if (current !== attempt) return
      let progress
      try {
        const res = await fetchImpl('/github-link/progress')
        if (!res.ok) continue
        progress = await res.json()
      } catch {
        continue
      }
      if (await show(progress)) return
    }
  }

  const begin = async () => {
    const current = ++attempt
    places.start.hidden = true
    places.retry.hidden = true
    places.result.hidden = true
    places.unreachable.hidden = true
    places.back.hidden = true
    let progress
    try {
      progress = await (await fetchImpl('/github-link/start', { method: 'POST' })).json()
    } catch {
      return showFailure('offline')
    }
    if (current !== attempt) return
    if (await show(progress)) return
    await follow(current)
  }

  places.start.addEventListener('click', begin)
  places.retry.addEventListener('click', begin)

  // 画面を開き直したときに、待っている途中なら続きから示す。
  // 開けないあいだは、出ていた結果も示す（もうつながっていたら、つなぐ操作なしで開き直しを頼んで先へ進む）。
  // 開いているコンテンツルートでは、前につないだ結果が残っていても示さない（古い結果を今の結果として見せない）。
  // どちらの場合も、つなぐ操作は出したままにする（あとからつなぎ直せる）
  try {
    const res = await fetchImpl('/github-link/progress')
    const progress = res.ok ? await res.json() : null
    if (progress?.state === 'waiting') {
      const current = ++attempt
      places.start.hidden = true
      await show(progress)
      follow(current)
    } else if (progress && !progress.opened && (progress.state !== 'idle' || progress.failure)) {
      await show(progress)
    }
  } catch { /* 聞けなかったときは、つなぐ操作を出したままにする */ }
}
