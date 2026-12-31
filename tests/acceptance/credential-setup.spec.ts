import { test, expect, type Page } from '@playwright/test'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import * as http from 'node:http'
import { execSync, spawn, type ChildProcess } from 'node:child_process'
// @ts-ignore — JS のテスト用フィクスチャ（型定義なし）
import { createFakeGitHub } from '../publishing/fixtures/fakeGitHub.js'

// 出典: plans/credential-setup/user-story.md（2026-12-31）
//
// 作成者のコンテンツルートは、リモートと揃ったフォルダ（.git は無い）で、認証情報のファイルは置かない。
// GitHub は、リポジトリの読み書き・本人の確認・「接続コードを入れて許可する画面」を模したローカルのサーバー。
// 作成者は、つなぐ画面の入口から模擬の GitHub の画面を開き、接続コードを入れて、許可する（または断る）。

test.describe.configure({ mode: 'serial' })

const PORT = 8230
const GITHUB_PORT = 8231
const BASE = `http://localhost:${PORT}`
const GITHUB = `http://127.0.0.1:${GITHUB_PORT}`
/** 模擬の GitHub が、許可のたびに渡す認証情報 */
const TOKEN = 'granted-by-acceptance-github'
const repoRoot = process.cwd()
const TEMPLATE_DIRS = ['template', 'css', 'helper']
const TEMPLATE_TIED_KEYS = ['helper', 'packages', 'hooks', 'categories']

let fixtureRoot: string
let contentOrigin: string
let plainOrigin: string
let lookOrigin: string
let templateMaker: string
let server: ChildProcess | null = null
let fakeGitHub: http.Server
/** 模擬の GitHub で、いま許可を待っている接続コード → 作成者の応じ方 */
const grants = new Map<string, 'pending' | 'approved' | 'denied'>()
/** テンプレートの置き場が、作成者に読むことを許しているか */
let lookReadable = true

const git = (args: string, cwd: string) => execSync(`git ${args}`, { cwd, stdio: 'pipe' }).toString()
const initClone = (origin: string, dir: string, name: string) => {
  execSync(`git init -q --bare -b main "${origin}"`, { stdio: 'pipe' })
  execSync(`git clone -q "${origin}" "${dir}"`, { stdio: 'pipe' })
  git(`config user.email ${name}@example.com`, dir)
  git(`config user.name ${name}`, dir)
  git('config commit.gpgsign false', dir)
  git('checkout -q -b main', dir)
}
const commitAndPush = (dir: string, message: string) => {
  git('add -A', dir)
  git(`commit -q -m "${message}"`, dir)
  git('push -q -u origin main', dir)
}
const filesIn = (origin: string) => git('ls-tree -r --name-only main', origin)

const credentialFile = (root: string) => path.join(root, '.blog', 'credentials.json')
const writeArticle = (root: string, filename: string, content: string) => {
  const abs = path.join(root, 'src-sample', 'pages', filename)
  fs.mkdirSync(path.dirname(abs), { recursive: true })
  fs.writeFileSync(abs, content)
}

/** テンプレート制作者が見た目を変えて共有する（目印は <meta name="look">） */
const makerSharesLook = (version: string) => {
  const file = path.join(templateMaker, 'template', 'default.html')
  const html = fs.readFileSync(file, 'utf-8')
  fs.writeFileSync(file, /<meta name="look"/.test(html)
    ? html.replace(/<meta name="look" content="[^"]*">/, `<meta name="look" content="${version}">`)
    : html.replace('<meta charset="UTF-8">', `<meta charset="UTF-8">\n  <meta name="look" content="${version}">`))
  commitAndPush(templateMaker, `look ${version}`)
}

/** 作成者のコンテンツルートを用意する: リモートと揃ったフォルダ（.git も、認証情報も、取り寄せたテンプレートも無い） */
const prepareAuthorRoot = (name: string, origin: string) => {
  const clone = path.join(fixtureRoot, `${name}-clone`)
  const root = path.join(fixtureRoot, name)
  execSync(`git clone -q "${origin}" "${clone}"`, { stdio: 'pipe' })
  fs.cpSync(clone, root, { recursive: true, filter: (src) => !src.includes(`${path.sep}.git${path.sep}`) && !src.endsWith(`${path.sep}.git`) })
  fs.rmSync(clone, { recursive: true, force: true })
  fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(root, 'node_modules'))
  return root
}

const serverLog = () => path.join(fixtureRoot, 'server.log')
async function waitUntil(label: string, check: () => Promise<boolean>, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try { if (await check()) return } catch {}
    await new Promise(r => setTimeout(r, 300))
  }
  throw new Error(`${label}:\n${fs.readFileSync(serverLog(), 'utf-8').slice(-3000)}`)
}
/** 編集画面を使えるところまで開いているか（開いた直後のビルドが配り終わるまで待つ） */
const editorIsOpen = async () => (await fetch(`${BASE}/get_sidebar`)).ok && (await fetch(`${BASE}/js/editor.js`)).ok

/** 作成者がコンテンツルートを開く（サーバーが起動する）。開けないときは、つなぐ画面だけが出る */
async function openContentRoot(root: string, expected: 'editor' | 'linkScreenOnly') {
  const binDir = path.join(fixtureRoot, 'bin-without-git')
  if (!fs.existsSync(binDir)) {
    fs.mkdirSync(binDir)
    fs.symlinkSync(process.execPath, path.join(binDir, 'node'))
  }
  const logFd = fs.openSync(serverLog(), 'a')
  server = spawn(process.execPath, [path.join(repoRoot, 'bin', 'server')], {
    cwd: root,
    env: { HOME: process.env.HOME ?? '', PATH: binDir, PORT: String(PORT) },
    stdio: ['ignore', logFd, logFd],
  })
  if (expected === 'editor') {
    await waitUntil('作成者のサーバーが起動しませんでした', editorIsOpen)
  } else {
    await waitUntil('つなぐ画面が出ませんでした', async () => (await fetch(`${BASE}/github-link`)).ok)
  }
}
/** 作成者がコンテンツルートを閉じる */
async function closeContentRoot() {
  if (!server) return
  const closing = server
  server = null
  if (closing.exitCode !== null) return
  const exited = new Promise<void>(resolve => closing.once('exit', () => resolve()))
  closing.kill('SIGINT')
  await exited
}

/**
 * 作成者が「GitHub につなぐ」操作をし、開いた GitHub の画面で接続コードを入れて応じる。
 * @param decision GitHub の画面での応じ方（許可する／許可しない）
 */
async function linkToGitHub(page: Page, decision: '許可する' | '許可しない') {
  await page.getByRole('button', { name: /GitHub につなぐ|もう一度つなぐ/ }).click()
  const code = page.locator('#linkCode')
  await expect(code).toBeVisible()
  const [gitHubPage] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('link', { name: 'GitHub の画面を開く' }).click(),
  ])
  await gitHubPage.getByLabel('コード').fill((await code.textContent()) ?? '')
  await gitHubPage.getByRole('button', { name: decision }).click()
  await expect(gitHubPage.getByText('受け付けました')).toBeVisible()
  await gitHubPage.close()
}

async function openArticle(page: Page, filename: string) {
  await page.goto(`${BASE}/editor?md=${filename}`)
  await page.waitForSelector('#previewContent iframe')
}
async function publish(page: Page) {
  await page.locator('#publishBtn').click()
  await expect(page.locator('#operationFeedback')).toHaveText('公開しました')
  await expect(page.locator('#publicationStatus')).toHaveAttribute('data-status', 'published')
}
const previewOf = async (page: Page) => (await page.locator('#previewContent iframe').getAttribute('srcdoc')) ?? ''

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sidebar-is-open', 'true'))
})

test.beforeAll(async () => {
  test.setTimeout(120000)
  fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'credential-setup-'))
  contentOrigin = path.join(fixtureRoot, 'content.git')
  plainOrigin = path.join(fixtureRoot, 'plain.git')
  lookOrigin = path.join(fixtureRoot, 'look.git')
  templateMaker = path.join(fixtureRoot, 'template-maker')
  const blogConfig = JSON.parse(fs.readFileSync(path.join(repoRoot, 'blog.json'), 'utf-8'))
  const githubLink = { client_id: 'acceptance-app', login_base: GITHUB }
  const gitignore = 'node_modules\n.cache\ndist\n.blog\n'

  // テンプレートの置き場: テンプレート・CSS・ヘルパー関数と、それらに結びついた設定
  initClone(lookOrigin, templateMaker, 'template-maker')
  for (const dir of TEMPLATE_DIRS) {
    fs.cpSync(path.join(repoRoot, 'src-sample', dir), path.join(templateMaker, dir), { recursive: true })
  }
  const lookConfig = Object.fromEntries(TEMPLATE_TIED_KEYS.filter(k => k in blogConfig).map(k => [k, blogConfig[k]]))
  fs.writeFileSync(path.join(templateMaker, 'blog.json'), JSON.stringify(lookConfig, null, 2) + '\n')
  commitAndPush(templateMaker, 'initial')
  makerSharesLook('v1')

  // 原稿のリモート（テンプレートの置き場を使う）: 原稿・画像・サイト固有の設定だけ
  const contentSeed = path.join(fixtureRoot, 'content-seed')
  initClone(contentOrigin, contentSeed, 'seed')
  fs.cpSync(path.join(repoRoot, 'src-sample'), path.join(contentSeed, 'src-sample'), {
    recursive: true,
    filter: (src) => !TEMPLATE_DIRS.some(d => src === path.join(repoRoot, 'src-sample', d)),
  })
  const siteConfig = Object.fromEntries(Object.entries(blogConfig).filter(([k]) => !TEMPLATE_TIED_KEYS.includes(k)))
  fs.writeFileSync(path.join(contentSeed, 'blog.json'), JSON.stringify({
    ...siteConfig,
    url_base: BASE,
    publish: { means: 'github', github: { owner: 'acceptance', repo: 'blog', branch: 'main', api_base: GITHUB } },
    template_source: { github: { owner: 'acceptance', repo: 'look', branch: 'main', api_base: GITHUB } },
    github_link: githubLink,
  }, null, 2) + '\n')
  fs.writeFileSync(path.join(contentSeed, '.gitignore'), gitignore)
  commitAndPush(contentSeed, 'initial')

  // 原稿のリモート（テンプレートの指定が無い）: テンプレートも原稿と同じ場所にある
  const plainSeed = path.join(fixtureRoot, 'plain-seed')
  initClone(plainOrigin, plainSeed, 'seed')
  fs.cpSync(path.join(repoRoot, 'src-sample'), path.join(plainSeed, 'src-sample'), { recursive: true })
  fs.writeFileSync(path.join(plainSeed, 'blog.json'), JSON.stringify({
    ...blogConfig,
    url_base: BASE,
    publish: { means: 'github', github: { owner: 'acceptance', repo: 'plain', branch: 'main', api_base: GITHUB } },
    github_link: githubLink,
  }, null, 2) + '\n')
  fs.writeFileSync(path.join(plainSeed, '.gitignore'), gitignore)
  commitAndPush(plainSeed, 'initial')

  // GitHub を模したローカルのサーバー
  const repos = {
    blog: createFakeGitHub({ bareDir: contentOrigin, owner: 'acceptance', repo: 'blog', token: TOKEN }),
    plain: createFakeGitHub({ bareDir: plainOrigin, owner: 'acceptance', repo: 'plain', token: TOKEN }),
    look: createFakeGitHub({ bareDir: lookOrigin, owner: 'acceptance', repo: 'look', token: TOKEN }),
  }
  const send = (res: http.ServerResponse, status: number, body: unknown, contentType = 'application/json') => {
    res.writeHead(status, { 'content-type': contentType })
    res.end(typeof body === 'string' ? body : JSON.stringify(body))
  }
  let issued = 0
  fakeGitHub = http.createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const body = chunks.length ? Buffer.concat(chunks).toString() : undefined
    const url = new URL(req.url ?? '/', GITHUB)

    // 接続コードの発行と、許可の結果の問い合わせ
    if (url.pathname === '/login/device/code') {
      const code = `ACPT-${String(++issued).padStart(4, '0')}`
      grants.set(code, 'pending')
      return send(res, 200, { device_code: `device-${code}`, user_code: code, verification_uri: `${GITHUB}/login/device`, expires_in: 120, interval: 1 })
    }
    if (url.pathname === '/login/oauth/access_token') {
      const code = String(JSON.parse(body ?? '{}').device_code ?? '').replace(/^device-/, '')
      const state = grants.get(code)
      if (state === 'approved') return send(res, 200, { access_token: TOKEN, token_type: 'bearer', scope: 'repo' })
      if (state === 'denied') return send(res, 200, { error: 'access_denied' })
      return send(res, 200, { error: state === 'pending' ? 'authorization_pending' : 'expired_token' })
    }
    // 作成者が接続コードを入れて応じる画面
    if (url.pathname === '/login/device' && req.method === 'GET') {
      return send(res, 200, `<!DOCTYPE html><html lang="ja"><meta charset="UTF-8"><title>GitHub（模擬）</title>
        <form method="post" action="/login/device">
          <label>コード <input name="code"></label>
          <button name="decision" value="approved">許可する</button>
          <button name="decision" value="denied">許可しない</button>
        </form></html>`, 'text/html; charset=utf-8')
    }
    if (url.pathname === '/login/device' && req.method === 'POST') {
      const form = new URLSearchParams(body ?? '')
      const code = form.get('code') ?? ''
      if (!grants.has(code)) return send(res, 200, '<!DOCTYPE html><meta charset="UTF-8"><p>コードが違います</p>', 'text/html; charset=utf-8')
      grants.set(code, form.get('decision') === 'approved' ? 'approved' : 'denied')
      return send(res, 200, '<!DOCTYPE html><meta charset="UTF-8"><p>受け付けました</p>', 'text/html; charset=utf-8')
    }
    // 本人の確認
    if (url.pathname === '/user') {
      return req.headers.authorization === `Bearer ${TOKEN}`
        ? send(res, 200, { login: 'author' })
        : send(res, 401, { message: 'Bad credentials' })
    }
    // リポジトリの読み書き
    const repoName = /^\/repos\/acceptance\/([^/]+)\//.exec(url.pathname)?.[1] as keyof typeof repos | undefined
    const target = repoName ? repos[repoName] : undefined
    // 読むことを許されていないリポジトリは、GitHub では「見つからない」と答えられる
    if (!target || (repoName === 'look' && !lookReadable && req.headers.authorization === `Bearer ${TOKEN}`)) {
      return send(res, 404, { message: 'Not Found' })
    }
    const response = await target.fetch(`${GITHUB}${req.url}`, { method: req.method, headers: req.headers as any, body })
    send(res, response.status, await response.text())
  })
  await new Promise<void>(resolve => fakeGitHub.listen(GITHUB_PORT, resolve))
})

test.afterEach(async () => {
  await closeContentRoot()
  lookReadable = true
})

test.afterAll(async () => {
  await closeContentRoot()
  await new Promise<void>(resolve => fakeGitHub ? fakeGitHub.close(() => resolve()) : resolve())
  if (fixtureRoot && !process.env.KEEP_FIXTURE) fs.rmSync(fixtureRoot, { recursive: true, force: true })
})

test.describe('US-01: トークンを知らずに、アプリの中の操作だけで GitHub に届く状態にする', () => {
  /** シナリオ 1 でつないで開いたコンテンツルート（シナリオ 2・4・7 が続きに使う） */
  let linkedRoot: string

  test('シナリオ 1: 開けなかったコンテンツルートを、GitHub につないで開く', async ({ page }) => {
    test.setTimeout(120000)
    // Given: テンプレートの置き場が GitHub にあるコンテンツルートがあり、前に取り寄せた一式も認証情報も手元に無い
    linkedRoot = prepareAuthorRoot('author', contentOrigin)
    expect(fs.existsSync(path.join(linkedRoot, '.blog'))).toBe(false)
    const filename = 'credential-setup-s1.md'
    writeArticle(linkedRoot, filename, '# つないで開いた記事\n本文\n')
    const filesBefore = fs.readdirSync(linkedRoot).sort()

    // When: 作成者がそのコンテンツルートをアプリで開く
    await openContentRoot(linkedRoot, 'linkScreenOnly')
    await page.goto(`${BASE}/editor?md=${filename}`)

    // Then: 「GitHub に届けない」という知らせと一緒に、GitHub につなぐ操作が出る
    await expect(page.getByText('GitHub に届けません')).toBeVisible()
    await expect(page.getByRole('button', { name: 'GitHub につなぐ' })).toBeVisible()

    // When: 作成者がその操作をし、GitHub の画面で本人として許可して戻る
    await linkToGitHub(page, '許可する')

    // Then: アプリが、テンプレートつきでコンテンツルートを開く
    await page.waitForSelector('#previewContent iframe', { timeout: 90000 })
    await expect(page.locator('#currentFileName')).toContainText(filename)
    await expect.poll(() => previewOf(page)).toContain('<meta name="look" content="v1">')
    expect(await previewOf(page)).toContain('つないで開いた記事')
    await expect(page.locator('#linkNotice')).toBeHidden()
    await expect(page.locator('#templateSetAvailabilityNotice')).toBeHidden()

    // And: ここまでの間に、作成者はファイルを一つも手で触っていない（増えたのはアプリが置いたものだけ）
    const added = fs.readdirSync(linkedRoot).filter(name => !filesBefore.includes(name)).sort()
    expect(added).toEqual(['.blog', '.cache', 'dist'])
    expect(fs.existsSync(credentialFile(linkedRoot))).toBe(true)
  })

  test('シナリオ 2: 一度つなげば、そのまま公開できる', async ({ page }) => {
    // Given: シナリオ 1 で GitHub につないで開いたコンテンツルートがあり、原稿のリモートも GitHub にある
    const filename = 'credential-setup-s2.md'
    writeArticle(linkedRoot, filename, '# 公開する記事\n本文\n')
    await openContentRoot(linkedRoot, 'editor')

    // When: 作成者が記事を書いて公開する
    await openArticle(page, filename)
    await expect(page.locator('#publicationStatus')).toHaveAttribute('data-status', 'new')
    // And: 公開のために、もう一度つなぐ操作を求められない
    await expect(page.locator('#linkNotice')).toBeHidden()
    await publish(page)

    // Then: 公開の結果は、認証情報を手で置いていたときと同じである（記事がリモートに届いている）
    expect(filesIn(contentOrigin)).toContain(`src-sample/pages/${filename}`)
    await expect(page).toHaveURL(new RegExp(`/editor\\?md=${filename}`))
  })

  test('シナリオ 7: 用意された認証情報は手元だけに置かれる', async () => {
    // Given: 作成者がアプリの中の操作で GitHub につないだ（シナリオ 1）
    // When: 作成者が記事を公開する（シナリオ 2）
    expect(fs.readFileSync(credentialFile(linkedRoot), 'utf-8')).toContain(TOKEN)

    // Then: 認証情報は、リモートにも、共有される設定にも含まれていない
    expect(filesIn(contentOrigin)).not.toContain('.blog')
    expect(execSync(`git grep -c "${TOKEN}" main || true`, { cwd: contentOrigin }).toString().trim()).toBe('')
    expect(fs.readFileSync(path.join(linkedRoot, 'blog.json'), 'utf-8')).not.toContain(TOKEN)

    // And: 公開されたサイトにも現れない
    const dist = path.join(linkedRoot, 'dist')
    const distFiles = (fs.readdirSync(dist, { recursive: true }) as string[])
      .map(rel => path.join(dist, rel))
      .filter(file => fs.statSync(file).isFile())
    expect(distFiles.length).toBeGreaterThan(0)
    expect(distFiles.filter(file => fs.readFileSync(file).includes(TOKEN))).toEqual([])
    expect(distFiles.filter(file => file.includes('.blog'))).toEqual([])
  })

  test('シナリオ 4: 前に取り寄せたテンプレートで開いているときに、つなぎ直す', async ({ page }) => {
    test.setTimeout(120000)
    // Given: 前に取り寄せたテンプレート一式が手元にあり、認証情報が通らなくなっている
    expect(fs.existsSync(path.join(linkedRoot, '.blog', 'template-set'))).toBe(true)
    fs.writeFileSync(credentialFile(linkedRoot), JSON.stringify({ github: { token: 'revoked-token' } }))
    makerSharesLook('v2')
    const filename = 'credential-setup-s2.md'

    // When: 作成者がそのコンテンツルートをアプリで開く
    await openContentRoot(linkedRoot, 'editor')
    await openArticle(page, filename)

    // Then: 前のテンプレートで開き、最新のテンプレートを確かめられなかった知らせが出る
    expect(await previewOf(page)).toContain('<meta name="look" content="v1">')
    await expect(page.locator('#templateSetAvailabilityNotice')).toContainText('最新のテンプレートを確かめられませんでした')
    // And: その場から、GitHub につなぐ操作へ進める
    const notice = page.getByRole('link').filter({ hasText: 'GitHub とのつながりが通らなくなりました' })
    await expect(notice).toBeVisible()
    await notice.click()
    await expect(page.getByRole('heading', { name: 'GitHub につなぐ' })).toBeVisible()

    // When: 作成者がその操作をし、GitHub の画面で本人として許可して戻り、開き直す
    await linkToGitHub(page, '許可する')
    await expect(page.getByText('GitHub につながりました')).toBeVisible({ timeout: 30000 })
    await page.getByRole('link', { name: '編集画面に戻る' }).click()
    await expect(page).toHaveURL(new RegExp(`/editor\\?md=${filename}`))
    await closeContentRoot()
    await openContentRoot(linkedRoot, 'editor')
    await openArticle(page, filename)

    // Then: 最新のテンプレートで表示され、知らせは出ない
    await expect.poll(() => previewOf(page)).toContain('<meta name="look" content="v2">')
    await expect(page.locator('#templateSetAvailabilityNotice')).toBeHidden()
    await expect(page.locator('#linkNotice')).toBeHidden()
  })

  test('シナリオ 3: 開いているコンテンツルートで、公開できない場面からつなぐ', async ({ page }) => {
    test.setTimeout(120000)
    // Given: テンプレートの指定が無く、原稿のリモートが GitHub にあるコンテンツルートを開いていて、認証情報が手元に無い
    const root = prepareAuthorRoot('author-plain', plainOrigin)
    const filename = 'credential-setup-s3.md'
    writeArticle(root, filename, '# つないでから公開する記事\n本文\n')
    await openContentRoot(root, 'editor')

    // When: 作成者が、公開できない理由の知らせを見る
    await openArticle(page, filename)
    await expect(page.locator('#publicationStatus')).toHaveAttribute('data-status', 'unknown')
    await expect(page.locator('#publishBtn')).toBeDisabled()
    const notice = page.getByRole('link').filter({ hasText: 'GitHub につながっていません' })
    await expect(notice).toBeVisible()

    // Then: その場から、GitHub につなぐ操作へ進める
    await notice.click()
    await expect(page.getByRole('heading', { name: 'GitHub につなぐ' })).toBeVisible()

    // When: 作成者がその操作をし、GitHub の画面で本人として許可して戻る
    await linkToGitHub(page, '許可する')
    await expect(page.getByText('GitHub につながりました')).toBeVisible({ timeout: 30000 })
    await page.getByRole('link', { name: '編集画面に戻る' }).click()
    await page.waitForSelector('#previewContent iframe')

    // Then: 公開・取り込みが行えるようになる
    await expect(page.locator('#linkNotice')).toBeHidden()
    await expect(page.locator('#publicationStatus')).toHaveAttribute('data-status', 'new')
    await publish(page)
    expect(filesIn(plainOrigin)).toContain(`src-sample/pages/${filename}`)
    await expect(page.locator('#pullBtn')).toBeEnabled()
    await page.locator('#pullBtn').click()
    const feedback = page.locator('#operationFeedback')
    await expect(feedback).not.toHaveText('取り込んでいます...')
    await expect(feedback).not.toHaveText('公開しました')
    await expect(feedback).not.toContainText(/失敗|エラー|できません/)
  })

  test('シナリオ 5: GitHub の画面で許可しなかった', async ({ page }) => {
    test.setTimeout(120000)
    // Given: 認証情報が手元に無く、GitHub につなぐ操作が出ている
    const root = prepareAuthorRoot('author-denied', contentOrigin)
    await openContentRoot(root, 'linkScreenOnly')
    await page.goto(`${BASE}/editor`)
    await expect(page.getByRole('button', { name: 'GitHub につなぐ' })).toBeVisible()

    // When: 作成者がその操作をし、GitHub の画面で許可せずに戻る
    await linkToGitHub(page, '許可しない')

    // Then: つながらなかったことが、作成者に分かる
    await expect(page.getByText(/許可されなかったため、つながりませんでした/)).toBeVisible({ timeout: 30000 })
    expect(fs.existsSync(credentialFile(root))).toBe(false)

    // And: もう一度、同じ操作からやり直せる
    await expect(page.getByRole('button', { name: 'もう一度つなぐ' })).toBeVisible()
    await linkToGitHub(page, '許可する')
    await expect(page.locator('#editorTextArea')).toBeVisible({ timeout: 90000 })
    expect(fs.existsSync(credentialFile(root))).toBe(true)
  })

  test('シナリオ 6: つないだが、テンプレートの置き場を読む許しが無い', async ({ page }) => {
    test.setTimeout(120000)
    // Given: テンプレートの置き場が、作成者に読むことを許していない。認証情報が手元に無い
    lookReadable = false
    const root = prepareAuthorRoot('author-unreadable', contentOrigin)
    await openContentRoot(root, 'linkScreenOnly')
    await page.goto(`${BASE}/editor`)

    // When: 作成者が GitHub につなぐ操作をし、GitHub の画面で本人として許可して戻る
    await linkToGitHub(page, '許可する')

    // Then: GitHub にはつながったが、テンプレートの置き場を読めなかったことが、作成者に分かる
    const unreachable = page.getByText(/GitHub にはつながりましたが、テンプレートの置き場には届きませんでした/)
    await expect(unreachable).toBeVisible({ timeout: 30000 })
    // And: つなぐ操作をやり直しても解けないこと（テンプレート制作者の側で許しが要ること）が読み取れる
    await expect(unreachable).toContainText('つなぎ直しても解けません')
    await expect(unreachable).toContainText('テンプレートを管理している人に、読めるようにしてもらう必要があります')
    // （失敗の画面にはならず、つなぐ画面のまま理由が読める）
    await page.waitForTimeout(3000)
    await expect(page.getByRole('heading', { name: 'GitHub につなぐ' })).toBeVisible()
    expect(server?.exitCode).toBeNull()
  })
})
