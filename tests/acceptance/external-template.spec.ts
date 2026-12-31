import { test, expect as baseExpect, type Page } from '@playwright/test'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import * as http from 'node:http'
import { execSync, spawn, type ChildProcess } from 'node:child_process'
// @ts-ignore — JS のテストフィクスチャ（bare git リポジトリを裏に持つ偽 GitHub API）
import { createFakeGitHub } from '../publishing/fixtures/fakeGitHub.js'

// 出典: plans/external-template/user-story.md（2026-12-30）
//
// 登場するもの:
// - 作成者のコンテンツルート（authorRoot）: 原稿と画像と設定だけを持つ。テンプレートのファイルは無い。
//   git を含まない PATH でサーバーを起動する（作成者は git を使わない）。
// - 原稿のリモート（contentOrigin）: GitHub を模したローカル API の裏の bare リポジトリ。
//   「別のマシン」（otherMachine）はその clone。
// - テンプレートの置き場（lookOrigin）: 同じローカル API の、別のリポジトリ。
//   テンプレート制作者（templateMaker）はその clone で、git で更新して共有する。
// 外部には一切届かない。
const expect = baseExpect.configure({ timeout: 15_000 })
test.describe.configure({ mode: 'serial' })

const PORT = 8220
const GITHUB_PORT = 8221
const BASE = `http://localhost:${PORT}`
const TOKEN = 'acceptance-token'
const repoRoot = process.cwd()
const TEMPLATE_DIRS = ['template', 'css', 'helper']
const TEMPLATE_TIED_KEYS = ['helper', 'packages', 'hooks', 'categories']

let fixtureRoot: string
let contentOrigin: string
let lookOrigin: string
let otherMachine: string
let templateMaker: string
let authorRoot: string
let server: ChildProcess
let fakeGitHub: http.Server
let lookCalls: Array<{ method: string, path: string }>
/** テンプレートの置き場に届かない状況（null なら届く）。offline: 通信できない／unauthorized: 認証が通らない */
let lookFailure: null | 'offline' | 'unauthorized' | 'notFound' = null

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
const headOf = (origin: string) => git('rev-parse main', origin).trim()

const authorSrc = (...rel: string[]) => path.join(authorRoot, 'src-sample', ...rel)
const writeArticle = (filename: string, content: string) => {
  fs.mkdirSync(path.dirname(authorSrc('pages', filename)), { recursive: true })
  fs.writeFileSync(authorSrc('pages', filename), content)
}
/** 作成者の持ち物（原稿の範囲）にあるテンプレートのファイル。無いのが正しい */
const templateFilesInAuthorSrc = () => TEMPLATE_DIRS.filter(d => fs.existsSync(authorSrc(d)))

/** テンプレート制作者が見た目を変えて共有する（目印は <meta name="look">） */
const makerSharesLook = (version: string) => {
  git('pull -q --ff-only', templateMaker)
  const file = path.join(templateMaker, 'template', 'default.html')
  const html = fs.readFileSync(file, 'utf-8')
  fs.writeFileSync(file, /<meta name="look"/.test(html)
    ? html.replace(/<meta name="look" content="[^"]*">/, `<meta name="look" content="${version}">`)
    : html.replace('<meta charset="UTF-8">', `<meta charset="UTF-8">\n  <meta name="look" content="${version}">`))
  commitAndPush(templateMaker, `look ${version}`)
}

/** 別のマシンから記事を公開する */
const publishFromOtherMachine = (filename: string, content: string) => {
  git('pull -q --ff-only', otherMachine)
  const abs = path.join(otherMachine, 'src-sample', 'pages', filename)
  fs.mkdirSync(path.dirname(abs), { recursive: true })
  fs.writeFileSync(abs, content)
  commitAndPush(otherMachine, 'publish')
}

async function waitForServer(timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      // 開いた直後のビルドが配り終わるまで待つ（エディタの資材が配られるのは最後）
      const res = await fetch(`${BASE}/get_sidebar`)
      const editorAsset = await fetch(`${BASE}/js/editor.js`)
      if (res.ok && editorAsset.ok) return
    } catch {}
    await new Promise(r => setTimeout(r, 500))
  }
  const log = fs.readFileSync(path.join(fixtureRoot, 'server.log'), 'utf-8').slice(-3000)
  throw new Error(`作成者のサーバーが起動しませんでした:\n${log}`)
}

/** 作成者がコンテンツルートを開く（サーバーが起動する） */
async function openContentRoot() {
  const binDir = path.join(fixtureRoot, 'bin-without-git')
  if (!fs.existsSync(binDir)) {
    fs.mkdirSync(binDir)
    fs.symlinkSync(process.execPath, path.join(binDir, 'node'))
  }
  const logFd = fs.openSync(path.join(fixtureRoot, 'server.log'), 'a')
  server = spawn(process.execPath, [path.join(repoRoot, 'bin', 'server')], {
    cwd: authorRoot,
    env: { HOME: process.env.HOME ?? '', PATH: binDir, PORT: String(PORT) },
    stdio: ['ignore', logFd, logFd],
  })
  await waitForServer()
}
/** 作成者がコンテンツルートを閉じる */
async function closeContentRoot() {
  if (!server) return
  const exited = new Promise<void>(resolve => server.once('exit', () => resolve()))
  server.kill('SIGINT')
  await exited
}

async function openArticle(page: Page, filename: string) {
  await page.goto(`${BASE}/editor?md=${filename}`)
  await page.waitForSelector('#previewContent iframe')
}
/** 記事を書いて手を止め、自動更新されたプレビューの中身を返す */
async function writeAndReadPreview(page: Page, text: string) {
  const previewResponse = page.waitForResponse(
    res => res.url().includes('/preview') && res.request().method() === 'POST'
  )
  await page.locator('#editorTextArea').fill(text)
  await previewResponse
  await expect(page.locator('#previewContent iframe')).toHaveAttribute('srcdoc', new RegExp(text.replace(/[#\s]/g, '').slice(0, 20)))
  return (await page.locator('#previewContent iframe').getAttribute('srcdoc')) ?? ''
}
async function pull(page: Page) {
  await page.goto(`${BASE}/editor`)
  await page.locator('#pullBtn').click()
  const feedback = page.locator('#operationFeedback')
  await expect(feedback).not.toHaveText('取り込んでいます...')
  await expect(feedback).not.toHaveText('')
  return feedback
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sidebar-is-open', 'true'))
})

test.beforeAll(async () => {
  test.setTimeout(120000)
  fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'external-template-'))
  contentOrigin = path.join(fixtureRoot, 'content.git')
  lookOrigin = path.join(fixtureRoot, 'look.git')
  otherMachine = path.join(fixtureRoot, 'other-machine')
  templateMaker = path.join(fixtureRoot, 'template-maker')
  authorRoot = path.join(fixtureRoot, 'author')

  const blogConfig = JSON.parse(fs.readFileSync(path.join(repoRoot, 'blog.json'), 'utf-8'))

  // テンプレートの置き場: テンプレート・CSS・ヘルパー関数と、それらに結びついた設定
  initClone(lookOrigin, templateMaker, 'template-maker')
  for (const dir of TEMPLATE_DIRS) {
    fs.cpSync(path.join(repoRoot, 'src-sample', dir), path.join(templateMaker, dir), { recursive: true })
  }
  const lookConfig = Object.fromEntries(TEMPLATE_TIED_KEYS.filter(k => k in blogConfig).map(k => [k, blogConfig[k]]))
  fs.writeFileSync(path.join(templateMaker, 'blog.json'), JSON.stringify(lookConfig, null, 2) + '\n')
  commitAndPush(templateMaker, 'initial')
  makerSharesLook('v1')

  // 原稿のリモートと別のマシン: 原稿・画像・サイト固有の設定だけ（テンプレートのファイルは無い）
  initClone(contentOrigin, otherMachine, 'other-machine')
  fs.cpSync(path.join(repoRoot, 'src-sample'), path.join(otherMachine, 'src-sample'), {
    recursive: true,
    filter: (src) => !TEMPLATE_DIRS.some(d => src === path.join(repoRoot, 'src-sample', d)),
  })
  const siteConfig = Object.fromEntries(Object.entries(blogConfig).filter(([k]) => !TEMPLATE_TIED_KEYS.includes(k)))
  siteConfig.url_base = BASE
  const apiBase = `http://127.0.0.1:${GITHUB_PORT}`
  siteConfig.publish = { means: 'github', github: { owner: 'acceptance', repo: 'blog', branch: 'main', api_base: apiBase } }
  siteConfig.template_source = { github: { owner: 'acceptance', repo: 'look', branch: 'main', api_base: apiBase } }
  fs.writeFileSync(path.join(otherMachine, 'blog.json'), JSON.stringify(siteConfig, null, 2) + '\n')
  fs.writeFileSync(path.join(otherMachine, '.gitignore'), 'node_modules\n.cache\ndist\n.blog\n')
  commitAndPush(otherMachine, 'initial')

  // 作成者のコンテンツルート: リモートと揃ったフォルダ（.git は無い）＋手元だけの認証情報
  fs.cpSync(otherMachine, authorRoot, { recursive: true, filter: (src) => !src.includes(`${path.sep}.git${path.sep}`) && !src.endsWith(`${path.sep}.git`) })
  fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(authorRoot, 'node_modules'))
  fs.mkdirSync(path.join(authorRoot, '.blog'))
  fs.writeFileSync(path.join(authorRoot, '.blog', 'credentials.json'), JSON.stringify({ github: { token: TOKEN } }))

  // GitHub を模したローカル API（原稿のリモートとテンプレートの置き場の二つのリポジトリ）
  const content = createFakeGitHub({ bareDir: contentOrigin, owner: 'acceptance', repo: 'blog', token: TOKEN })
  const look = createFakeGitHub({ bareDir: lookOrigin, owner: 'acceptance', repo: 'look', token: TOKEN })
  lookCalls = look.calls
  fakeGitHub = http.createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const body = chunks.length ? Buffer.concat(chunks).toString() : undefined
    const target = (req.url ?? '').startsWith('/repos/acceptance/look/') ? look : content
    if (target === look && lookFailure === 'offline') { req.socket.destroy(); return }
    if (target === look && lookFailure === 'unauthorized') {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ message: 'Bad credentials' }))
      return
    }
    if (target === look && lookFailure === 'notFound') {
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ message: 'Not Found' }))
      return
    }
    const response = await target.fetch(`http://127.0.0.1:${GITHUB_PORT}${req.url}`, { method: req.method, headers: req.headers as any, body })
    res.writeHead(response.status, { 'content-type': 'application/json' })
    res.end(await response.text())
  })
  await new Promise<void>(resolve => fakeGitHub.listen(GITHUB_PORT, resolve))

  await openContentRoot()
})

test.afterAll(async () => {
  await closeContentRoot()
  await new Promise<void>(resolve => fakeGitHub ? fakeGitHub.close(() => resolve()) : resolve())
  if (fixtureRoot && !process.env.KEEP_FIXTURE) fs.rmSync(fixtureRoot, { recursive: true, force: true })
})

test.describe('US-01: 別の人が管理するテンプレートを、原稿と混ぜずに使う', () => {
  test('シナリオ 1: テンプレートのファイルが無いフォルダで、テンプレートつきのプレビューを見る', async ({ page }) => {
    // Given: テンプレートの指定が済んだコンテンツルートがあり、フォルダにあるのは原稿と画像と設定だけ
    expect(templateFilesInAuthorSrc()).toEqual([])
    const filename = 'external-template-s1.md'
    writeArticle(filename, '# 下書き\n')

    // When: コンテンツルートを開き（beforeAll）、記事を開いて書く
    await openArticle(page, filename)
    const preview = await writeAndReadPreview(page, '## テンプレートつきで見えるはずの見出し')

    // Then: プレビューが、テンプレート制作者の用意した見た目で表示される
    expect(preview).toContain('<meta name="look" content="v1">')
    expect(preview).toContain('テンプレートつきで見えるはずの見出し')
    // And: フォルダの中にテンプレートのファイルは増えていない
    expect(templateFilesInAuthorSrc()).toEqual([])
  })

  test('シナリオ 2: テンプレートが更新されたあとも、公開と取り込みにテンプレートが現れない', async ({ page }) => {
    // Given: 作成者が記事を書いていて、その間にテンプレート制作者がテンプレートを更新して共有した
    const filename = 'external-template-s2.md'
    writeArticle(filename, '# 公開する記事\n本文\n')
    makerSharesLook('v2')
    publishFromOtherMachine('external-template-s2-other.md', '# 別のマシンの記事\n本文\n')

    // When: 作成者が記事を公開し、取り込みを行う
    await openArticle(page, filename)
    await expect(page.locator('#publicationStatus')).toHaveAttribute('data-status', 'new')
    await page.locator('#publishBtn').click()
    await expect(page.locator('#operationFeedback')).toHaveText('公開しました')
    await expect(page.locator('#publicationStatus')).toHaveAttribute('data-status', 'published')
    const feedback = await pull(page)

    // Then: 公開も取り込みも今までどおり終わる
    await expect(feedback).toContainText('1件を取り込みました')
    expect(filesIn(contentOrigin)).toContain(`src-sample/pages/${filename}`)
    expect(fs.existsSync(authorSrc('pages', 'external-template-s2-other.md'))).toBe(true)
    // And: 取り込みの結果にも、分岐の見送りにも、テンプレートのファイルは現れない
    const text = (await feedback.textContent()) ?? ''
    expect(text).not.toContain('見送り')
    expect(text).not.toMatch(/template|css|helper|default\.html/)
    expect(templateFilesInAuthorSrc()).toEqual([])
    expect(filesIn(contentOrigin)).not.toMatch(/^src-sample\/(template|css|helper)\//m)
  })

  test('シナリオ 3: 更新されたテンプレートがプレビューに反映される', async ({ page }) => {
    // Given: テンプレート制作者がテンプレートの見た目を変えて共有した（シナリオ 2 の v2）。
    //        開いている最中の更新は、まだ届いていない
    const filename = 'external-template-s1.md'
    await openArticle(page, filename)
    expect(await writeAndReadPreview(page, '## 開いている最中')).toContain('<meta name="look" content="v1">')

    // When: コンテンツルートを開き直して、記事を開く
    await closeContentRoot()
    await openContentRoot()
    await openArticle(page, filename)
    const preview = await writeAndReadPreview(page, '## 開き直したあと')

    // Then: プレビューが、更新後の見た目で表示される
    expect(preview).toContain('<meta name="look" content="v2">')
    expect(templateFilesInAuthorSrc()).toEqual([])
  })

  test('シナリオ 4: 作成者の操作でテンプレート制作者の持ち物が変わらない', async ({ page }) => {
    // Given: テンプレートの置き場の、一巡の前の内容
    const before = { head: headOf(lookOrigin), files: filesIn(lookOrigin) }
    const filename = 'external-template-s4.md'
    writeArticle(filename, '# 一巡する記事\n本文\n')

    // When: 作成者が、書く・保存する・公開する・非公開にする・取り込む、の一巡を行う
    await openArticle(page, filename)
    await writeAndReadPreview(page, '# 一巡する記事を書き直した')
    await page.locator('#publishBtn').click()
    await expect(page.locator('#operationFeedback')).toHaveText('公開しました')
    await page.locator('#unpublishBtn').click()
    await expect(page.locator('#operationFeedback')).toHaveText('非公開にしました')
    await pull(page)

    // Then: テンプレートの置き場の内容は、一巡の前と変わらない
    //       （テンプレートに結びついた設定も置き場の中にあるので、同じく変わらない）
    expect(headOf(lookOrigin)).toBe(before.head)
    expect(filesIn(lookOrigin)).toBe(before.files)
    // And: 作成者の側から置き場へ送られたのは、読む通信だけ
    expect(lookCalls.length).toBeGreaterThan(0)
    expect(lookCalls.filter(c => c.method !== 'GET')).toEqual([])
  })

  test('シナリオ 5: テンプレートに届かないとき、理由が分かる', async ({ page }) => {
    test.setTimeout(180000)
    const notice = page.locator('#templateSetAvailabilityNotice')
    try {
      // ── 通信できない（前に開いたことがあり、前に取り寄せた一式が手元にある）──
      // Given: テンプレートの指定が済んだコンテンツルートがあり、テンプレートの置き場と通信できない
      const filename = 'external-template-s5.md'
      writeArticle(filename, '# 届かないときの記事\n')
      await closeContentRoot()
      lookFailure = 'offline'

      // When: コンテンツルートを開き、記事を開く
      await openContentRoot()
      await openArticle(page, filename)

      // Then: テンプレートが最新でないことと、その理由が、作成者の言葉で示される
      await expect(notice).toBeVisible()
      await expect(notice).toContainText('最新のテンプレートを確かめられませんでした')
      await expect(notice).toContainText('通信できませんでした')
      await expect(notice).not.toContainText(/Error|GitHub|fetch failed/)
      // And: 原稿は失われず、書き続けられる（前に取り寄せた見た目でプレビューも出る）
      const preview = await writeAndReadPreview(page, '## 通信できなくても書ける見出し')
      expect(preview).toContain('<meta name="look"')
      await expect.poll(() => fs.readFileSync(authorSrc('pages', filename), 'utf-8')).toContain('通信できなくても書ける見出し')

    } finally {
      // 届く状態に戻して開き直す（後続のシナリオのため）
      await page.goto('about:blank')
      await closeContentRoot()
      lookFailure = null
      await openContentRoot()
    }

    // 届くようになってから開き直すと、表示は消えて最新の見た目になる
    await openArticle(page, 'external-template-s5.md')
    await expect(notice).toBeHidden()
    const preview = await writeAndReadPreview(page, '## 届くようになった見出し')
    expect(preview).toContain('<meta name="look" content="v2">')
  })

  test('シナリオ 5（初めて開くとき）: 前に取り寄せた一式が無ければ開かず、理由が分かる', async () => {
    test.setTimeout(120000)
    const templateSetDir = path.join(authorRoot, '.blog', 'template-set')
    const filename = 'external-template-s5.md'
    const before = fs.readFileSync(authorSrc('pages', filename), 'utf-8')
    try {
      // Given: テンプレートの置き場が見つからず、前に取り寄せた一式も無い（初めて開くのと同じ）
      //        （認証情報が理由のときは、止まらずに GitHub につなぐ画面が出る。そちらは credential-setup.spec.ts が確かめる）
      await closeContentRoot()
      fs.rmSync(templateSetDir, { recursive: true, force: true })
      fs.rmSync(`${templateSetDir}.version.json`, { force: true })
      lookFailure = 'notFound'

      // When: コンテンツルートを開く
      const opened = spawn(process.execPath, [path.join(repoRoot, 'bin', 'server')], {
        cwd: authorRoot,
        env: { HOME: process.env.HOME ?? '', PATH: path.join(fixtureRoot, 'bin-without-git'), PORT: String(PORT) },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let output = ''
      opened.stdout.on('data', d => { output += d })
      opened.stderr.on('data', d => { output += d })
      const exitCode = await new Promise<number | null>(resolve => opened.once('exit', code => resolve(code)))

      // Then: テンプレートを使えないことと、その理由が、作成者の言葉で示される
      //       （開かずに止まり、最後に出る文がその理由になる。アプリの起動失敗の画面はこの文を見せる）
      expect(exitCode).not.toBe(0)
      const lastLine = output.trim().split('\n').pop() ?? ''
      expect(lastLine).toContain('テンプレートを取り寄せられないため、開けませんでした')
      expect(lastLine).toContain('テンプレートの置き場が見つかりませんでした')
      expect(lastLine).not.toMatch(/Error|Not Found|404/)
      // And: 原稿は失われていない
      expect(fs.readFileSync(authorSrc('pages', filename), 'utf-8')).toBe(before)
      expect(templateFilesInAuthorSrc()).toEqual([])
    } finally {
      // 届く状態に戻して開き直す（後続のシナリオのため）
      lookFailure = null
      await openContentRoot()
    }
  })

  test('シナリオ 6: テンプレートを別に管理しない運用は、これまでどおり動く', async ({ page, request }) => {
    // Given: テンプレートが原稿と同じ置き場にある、これまでどおりのコンテンツルート
    //        （playwright.config の webServer が開いている、テンプレートの指定の無いコンテンツルート）
    const config = JSON.parse(fs.readFileSync(path.join(repoRoot, 'blog.json'), 'utf-8'))
    expect(config.template_source).toBeUndefined()
    expect(fs.existsSync(path.join(repoRoot, '.blog', 'template-set'))).toBe(false)

    // 書いた内容は自動保存されるので、サンプルの原稿は終わったら元に戻す
    const sample = path.join(repoRoot, config.src_dir, 'pages', 'post', '1.md')
    const original = fs.readFileSync(sample)
    try {
    // When: 開いて、書く・プレビューする
    await page.goto('/editor?md=post/1.md')
    await page.waitForSelector('#previewContent iframe')
    const previewResponse = page.waitForResponse(
      res => res.url().includes('/preview') && res.request().method() === 'POST'
    )
    await page.locator('#editorTextArea').fill('## これまでどおりの見出し')
    await previewResponse

    // Then: これまでと同じ見た目（原稿と同じ場所のテンプレート）で表示される
    const srcdoc = (await page.locator('#previewContent iframe').getAttribute('srcdoc')) ?? ''
    expect(srcdoc).toContain('これまでどおりの見出し')
    expect(srcdoc).toContain('<meta name="viewport"')
    expect(srcdoc).not.toContain('<meta name="look"')
    const top = await request.get('/')
    expect(top.ok()).toBe(true)
    } finally {
      // 自動保存の書き込みが終わるのを待ってから戻す
      await page.goto('about:blank')
      await page.waitForTimeout(1500)
      fs.writeFileSync(sample, original)
    }
    // 公開・取り込みを含む「同じ結果」は、既存の受け入れテスト（指定の無いコンテンツルートで回るもの）が担う
  })
})

// 維持される既存の行為（成立条件の拡張）。既存 witness のシナリオを、
// テンプレートを別の置き場で管理しているコンテンツルートで回す。

// act-0002 — 既存 witness: tests/acceptance/editor-realtime-preview.spec.ts#US-01
test.describe('US-01: テキスト入力中にプレビューをボタン操作なしで確認できる（手元の持ち物にテンプレートが無いとき）', () => {
  test('シナリオ 1: テキスト入力後にプレビューが自動更新される', async ({ page }) => {
    // Given: 手元の持ち物にテンプレートが無いコンテンツルートで、ファイルがエディタで開かれている
    expect(templateFilesInAuthorSrc()).toEqual([])
    await openArticle(page, 'post/1.md')

    // When: テキストエリアにテキストを入力して、しばらく入力を止める
    const uniqueMarker = `acceptance-heading-${Date.now()}`
    const previewResponsePromise = page.waitForResponse(
      res => res.url().includes('/preview') && res.request().method() === 'POST'
    )
    await page.locator('#editorTextArea').fill(`## ${uniqueMarker}`)
    await previewResponsePromise

    // Then: プレビューペインが更新され、入力内容が反映される（previewボタンは押していない）
    const srcdoc = await page.locator('#previewContent iframe').getAttribute('srcdoc')
    expect(srcdoc).toContain(uniqueMarker)
  })
})

// act-0008 — 既存 witness: tests/acceptance/publish-abstraction.spec.ts#US-01
test.describe('US-01: 手段を意識せずに記事を公開できる（テンプレートを別の置き場で管理しているとき）', () => {
  test('シナリオ 1: 未公開の記事を公開する', async ({ page }) => {
    // Given: テンプレートを別の置き場で管理しているコンテンツルートに、未公開の記事がある
    const filename = 'external-template-act0008.md'
    writeArticle(filename, '# 公開する記事\n本文\n')
    await openArticle(page, filename)
    await expect(page.locator('#publicationStatus')).toHaveAttribute('data-status', 'new')

    // When: 公開の操作をする
    await page.locator('#publishBtn').click()

    // Then: 記事がリモートに反映され、公開済みになる
    await expect(page.locator('#operationFeedback')).toHaveText('公開しました')
    await expect(page.locator('#publicationStatus')).toHaveAttribute('data-status', 'published')
    expect(filesIn(contentOrigin)).toContain(`src-sample/pages/${filename}`)
  })
})

// act-0021 — 既存 witness: tests/acceptance/sync-operations.spec.ts#US-03
test.describe('US-03: リモートの内容を手元に取り込める（テンプレートを別の置き場で管理しているとき）', () => {
  test('シナリオ 1: 別のマシンで公開した記事を取り込む', async ({ page }) => {
    // Given: リモートに、手元には存在しない公開済みの記事がある。テンプレート制作者も更新を共有している
    const filename = 'external-template-act0021.md'
    publishFromOtherMachine(filename, '# 別のマシンの記事\n本文\n')
    makerSharesLook('v3')
    expect(fs.existsSync(authorSrc('pages', filename))).toBe(false)

    // When: 取り込みを行う
    const feedback = await pull(page)

    // Then: その記事が手元に現れ、開いて執筆を続けられる
    await expect(feedback).toContainText('1件を取り込みました')
    expect(fs.existsSync(authorSrc('pages', filename))).toBe(true)
    await page.goto(`${BASE}/editor?md=${filename}`)
    await expect(page.locator('#editorTextArea')).toHaveValue(/別のマシンの記事/)
    // And: その記事の状態は公開済みとして表示される
    await expect(page.locator('#publicationStatus')).toHaveAttribute('data-status', 'published')
    // And: テンプレートの変更は、取り込みの対象にも分岐の原因にもならない
    expect((await feedback.textContent()) ?? '').not.toContain('見送り')
    expect(templateFilesInAuthorSrc()).toEqual([])
  })
})
