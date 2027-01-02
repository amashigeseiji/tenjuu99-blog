import { test, expect, type Page } from '@playwright/test'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { previewHtml } from '../editor/fixtures/previewContent.js'

// user-story.md の「書き方『項目ごと』／『テキストエリア』」は、辞書では
// 入力モードの「フォームモード／テキストエリアモード」と呼ぶ。画面のボタンは「フォーム」「テキストエリア」

// ファイルシステムを共有するためシリアル実行する
test.describe.configure({ mode: 'serial' })

const srcDir = path.join(process.cwd(), 'src-sample')
// blog.json の frontmatter_templates に、この置き場所の項目の種類（cover: 画像）が決めてある
const workDir = 'acceptance-frontmatter-form'
const pagesDir = path.join(srcDir, 'pages', workDir)
const imageDir = path.join(srcDir, 'image', workDir)
const workArticle = `${workDir}/work.md`
const otherArticle = `${workDir}/other.md`
const workFile = path.join(pagesDir, 'work.md')
/** 既にサイトにある画像 */
const imageName = 'frontmatter-form-cover.png'
const imagePath = `${workDir}/${imageName}`
const imageUrl = `/image/${imagePath}`

// 1x1 透過 PNG（内容は問わないが、実在する画像ファイルとして置く）
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
)

test.beforeAll(async () => {
  fs.mkdirSync(pagesDir, { recursive: true })
  fs.mkdirSync(imageDir, { recursive: true })
  fs.writeFileSync(workFile, '---\ntitle: 受け入れ用の書きかけ\n---\n')
  fs.writeFileSync(path.join(pagesDir, 'other.md'), '---\ntitle: 受け入れ用の別の記事\n---\n別の本文\n')
  fs.writeFileSync(path.join(imageDir, imageName), TINY_PNG)
})

test.afterAll(async () => {
  fs.rmSync(pagesDir, { force: true, recursive: true })
  fs.rmSync(imageDir, { force: true, recursive: true })
})

// dev-server はファイル変更を検知して再起動するため、
// connection refused が返ったときはリトライする
async function gotoWithRetry(page: Page, url: string, maxAttempts = 20) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      await page.goto(url)
      return
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e)
      if (!msg.includes('ERR_CONNECTION_REFUSED') || attempt === maxAttempts - 1) throw e
      await new Promise(r => setTimeout(r, 500))
    }
  }
}

const fullTextarea = (page: Page) => page.locator('#editorTextArea')
const bodyTextarea = (page: Page) => page.locator('#bodyTextArea')
const form = (page: Page) => page.locator('#frontmatterForm')
const modeButton = (page: Page, name: 'フォーム' | 'テキストエリア') => page.getByRole('button', { name, exact: true })
/** 項目の欄（項目の名前で引く） */
const field = (page: Page, name: string) => form(page).getByLabel(name, { exact: true })
const completionWindow = (page: Page) => page.getByRole('listbox')
const savedFile = () => fs.readFileSync(workFile, 'utf8')

/**
 * 書く側の記事を指定の内容にして開く（入力モードは、開いた時点ではテキストエリアモード）。
 */
async function openWorkArticle(page: Page, content: string) {
  fs.writeFileSync(workFile, content)
  await gotoWithRetry(page, `/editor?md=${workArticle}`)
  await page.waitForSelector('#previewContent iframe')
  await expect(fullTextarea(page)).toHaveValue(content)
}

/** フォームモードに切り替え、切り替わったことを確かめる */
async function switchToForm(page: Page) {
  await modeButton(page, 'フォーム').click()
  await expect(modeButton(page, 'フォーム')).toHaveAttribute('aria-pressed', 'true')
  await expect(bodyTextarea(page)).toBeVisible()
}

// ─── US-01: フロントマターを項目ごとの欄で書き、テキストエリアとも行き来する ─────────────

test.describe('US-01: フロントマターを項目ごとの欄で書き、テキストエリアとも行き来する', () => {
  test('シナリオ 1: 項目ごとの欄で書き換える', async ({ page }) => {
    // Given: フロントマターのある記事を開いている
    const content = '---\ntitle: もとの題名\ncustom_note:   設定に無い項目\ncover: "/image/somewhere.png"\n---\n本文の1行目\n'
    await openWorkArticle(page, content)

    // When: 書き方を「項目ごと」に切り替える
    await switchToForm(page)

    // Then: 上にフロントマターの項目が欄として並び、下に本文だけのテキストエリアがある
    await expect(field(page, 'title')).toHaveValue('もとの題名')
    await expect(bodyTextarea(page)).toHaveValue('本文の1行目\n')
    await expect(fullTextarea(page)).toBeHidden()
    // And: サイトの設定に無い項目も、欄として並んでいる
    await expect(field(page, 'custom_note')).toHaveValue('設定に無い項目')

    // When: 題名の欄を書き換える
    await field(page, 'title').fill('新しい題名')

    // Then: 保存されたファイルでは、題名の行だけが変わっている
    // And: 触っていない項目は、ファイル上の書き方が変わっていない
    await expect.poll(savedFile).toBe(content.replace('title: もとの題名', 'title: 新しい題名'))
  })

  test('シナリオ 2: 行き来しても書きかけが失われない', async ({ page }) => {
    // Given: 書き方「項目ごと」で、題名の欄と本文を書き換えたところである
    await openWorkArticle(page, '---\ntitle: もとの題名\nprice: 0\n---\nもとの本文\n')
    await switchToForm(page)
    await field(page, 'title').fill('書きかけの題名')
    await bodyTextarea(page).fill('書きかけの本文\n')

    // When: 書き方を「テキストエリア」に切り替える
    await modeButton(page, 'テキストエリア').click()

    // Then: `---` から本文までが 1 つのテキストエリアに出て、書き換えた題名と本文が入っている
    await expect(fullTextarea(page)).toBeVisible()
    await expect(fullTextarea(page)).toHaveValue('---\ntitle: 書きかけの題名\nprice: 0\n---\n書きかけの本文\n')
    await expect(bodyTextarea(page)).toBeHidden()

    // When: テキストエリアでフロントマターの値を書き換え、書き方を「項目ごと」に切り替える
    await fullTextarea(page).fill('---\ntitle: 書きかけの題名\nprice: 1200\n---\n書きかけの本文\n')
    await switchToForm(page)

    // Then: 書き換えた値が、その項目の欄に入っている
    await expect(field(page, 'price')).toHaveValue('1200')
    await expect(field(page, 'title')).toHaveValue('書きかけの題名')
  })

  test('シナリオ 3: 最後に使った書き方で開く', async ({ page }) => {
    // Given: 書き方「項目ごと」で記事を書いていた
    await openWorkArticle(page, '---\ntitle: もとの題名\n---\n本文\n')
    await switchToForm(page)

    // When: エディタを開きなおす
    await page.reload()

    // Then: 書き方「項目ごと」で開く
    await expect(modeButton(page, 'フォーム')).toHaveAttribute('aria-pressed', 'true')
    await expect(field(page, 'title')).toHaveValue('もとの題名')
    await expect(fullTextarea(page)).toBeHidden()

    // When: 別の記事を開く
    await gotoWithRetry(page, `/editor?md=${otherArticle}`)

    // Then: その記事も書き方「項目ごと」で開く
    await expect(field(page, 'title')).toHaveValue('受け入れ用の別の記事')
    await expect(bodyTextarea(page)).toHaveValue('別の本文\n')
    await expect(modeButton(page, 'フォーム')).toHaveAttribute('aria-pressed', 'true')
  })

  test('フォームモードのまま、サイドバーから別の記事に切り替えても、前の記事の内容が混ざらない', async ({ page }) => {
    // Given: サイドバーを開いた状態で使っている
    await page.addInitScript(() => localStorage.setItem('sidebar-is-open', 'true'))
    // And: フォームモードで記事を開き、題名の欄を書き換えて保存されたところである
    const otherFile = path.join(pagesDir, 'other.md')
    fs.writeFileSync(otherFile, '---\ntitle: 受け入れ用の別の記事\n---\n別の本文\n')
    await openWorkArticle(page, '---\ntitle: もとの題名\n---\n本文\n')
    await switchToForm(page)
    await field(page, 'title').fill('書き換えた題名')
    const workContent = '---\ntitle: 書き換えた題名\n---\n本文\n'
    await expect.poll(savedFile).toBe(workContent)

    // When: サイドバーから別の記事を開き（画面は読み込みなおされない）、その記事の本文を書き換える
    await page.locator('.sidebar-files a', { hasText: 'other.md' }).click()
    await expect(field(page, 'title')).toHaveValue('受け入れ用の別の記事')
    await bodyTextarea(page).fill('別の本文に書き足した\n')

    // Then: 別の記事には、その記事の題名と、書き換えた本文だけが保存される
    await expect.poll(() => fs.readFileSync(otherFile, 'utf8')).toBe('---\ntitle: 受け入れ用の別の記事\n---\n別の本文に書き足した\n')
    // And: 前の記事の内容は変わっていない
    expect(savedFile()).toBe(workContent)
  })

  test('シナリオ 4: 項目ごとの欄に出せないフロントマター', async ({ page }) => {
    // Given: フロントマターの `---` を閉じ忘れた記事を、書き方「テキストエリア」で開いている
    const content = '---\ntitle: 閉じ忘れた記事\n本文のつもりの行\n'
    await openWorkArticle(page, content)

    // When: 書き方を「項目ごと」に切り替える
    await modeButton(page, 'フォーム').click()

    // Then: 書き方は「テキストエリア」のままで、項目ごとには表示できない旨が出る
    await expect(page.locator('#inputModeNotice')).toContainText('フォームモードにできません')
    await expect(modeButton(page, 'テキストエリア')).toHaveAttribute('aria-pressed', 'true')
    await expect(fullTextarea(page)).toBeVisible()
    await expect(bodyTextarea(page)).toBeHidden()
    // And: テキストエリアの内容は変わっていない
    await expect(fullTextarea(page)).toHaveValue(content)
  })

  test('シナリオ 5: 項目ごとの欄では扱いにくい値が失われない', async ({ page }) => {
    // Given: フロントマターに、配列・オブジェクト・複数行の値をもつ項目がある記事を開いている
    const content = [
      '---',
      'title: もとの題名',
      'category: ["Book", "Art", "Painting"]',
      'meta: {"isbn": "978-4", "stock": true}',
      'tags:',
      '  - 絵画',
      '  - 印象派',
      'description: "1行目',
      '2行目"',
      'authors: [',
      '  "A",',
      '  "B"',
      ']',
      '---',
      '本文',
      '',
    ].join('\n')
    await openWorkArticle(page, content)

    // When: 書き方を「項目ごと」に切り替え、別の項目の欄を書き換える
    await switchToForm(page)
    await field(page, 'title').fill('新しい題名')

    // Then: 保存されたファイルでは、配列・オブジェクト・複数行の値が、書いてあったとおりに残っている
    await expect.poll(savedFile).toBe(content.replace('title: もとの題名', 'title: 新しい題名'))
  })

  test('複数行の値や項目が多くても、画面の上下のバーが隠れず、欄のほうがスクロールする', async ({ page }) => {
    // Given: 複数行の値をもつ項目と、たくさんの項目がある記事を開いている
    const list = (name: string) => [`${name}:`, ...Array.from({ length: 12 }, (_, i) => `  - 項目 ${i + 1}`)]
    const content = ['---', 'title: 長いフロントマター', ...list('tags'), ...list('authors'), ...list('notes'),
      ...Array.from({ length: 20 }, (_, i) => `field_${i}: 値 ${i}`), '---', '本文', ''].join('\n')
    await openWorkArticle(page, content)
    const barsBefore = {
      options: await page.locator('.editor-options').boundingBox(),
      footer: await page.locator('.footer').boundingBox(),
    }

    // When: フォームモードに切り替える
    await switchToForm(page)

    // Then: 上のバーと下のバーは、テキストエリアモードのときと同じ位置・大きさのままである
    expect(await page.locator('.editor-options').boundingBox()).toEqual(barsBefore.options)
    expect(await page.locator('.footer').boundingBox()).toEqual(barsBefore.footer)
    // And: 本文の欄は画面の中に見えている
    const viewport = page.viewportSize()!
    const body = (await bodyTextarea(page).boundingBox())!
    expect(body.height).toBeGreaterThan(80)
    expect(body.y + body.height).toBeLessThanOrEqual(viewport.height)
    // And: 収まらない項目の欄は、欄の並びの中でスクロールして見られる
    expect(await form(page).evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  })

  test('シナリオ 6: どちらの書き方でも、保存・プレビュー・公開が今までと同じに働く', async ({ page }) => {
    // Given: 書き方「項目ごと」で記事を開いている
    await openWorkArticle(page, '---\ntitle: もとの題名\n---\nもとの本文\n')
    await switchToForm(page)

    // When: 項目の欄、または本文を書き換えて手を止める
    await field(page, 'title').fill('フォームで書いた題名')
    await bodyTextarea(page).fill('フォームモードで書いた本文\n')

    // Then: 書いた内容がローカルに保存され、プレビューが更新される
    const expected = '---\ntitle: フォームで書いた題名\n---\nフォームモードで書いた本文\n'
    await expect.poll(savedFile).toBe(expected)
    await expect.poll(() => previewHtml(page)).toContain('フォームモードで書いた本文')

    // When: 公開する
    // （公開先への反映そのものは公開の受け入れテストが確かめる。ここでは、公開に渡される内容を見る）
    let published: { filePath?: string, fileContent?: string } = {}
    await page.route('**/publish', async (route) => {
      published = route.request().postDataJSON()
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true }) })
    })
    await page.locator('#editor').evaluate((el: HTMLFormElement) => el.requestSubmit())

    // Then: 書き方「テキストエリア」で公開したときと同じ内容で公開される
    await expect.poll(() => published.fileContent).toBe(expected)
    expect(published.filePath).toBe(workArticle)
  })
})

// ─── 維持される既存の行為: act-0027 ─────────────────────────────────────────────
// 既存 witness: tests/acceptance/editor-writing-assist.spec.ts#US-02: 既にある画像を、パスを調べずに本文に入れる
// 同じシナリオを、入れる場所がフロントマターの画像の項目の欄、という条件で回す

test.describe('US-02: 既にある画像を、パスを調べずに本文に入れる（フロントマターの画像の項目の欄でも）', () => {
  test('シナリオ 1: 画像の項目の欄で打ち始めると候補が出て、選ぶと画像のパスが入る', async ({ page }) => {
    // Given: サイトに画像が既にあり、作成者がフォームモードで記事を開いている（cover は画像の項目）
    await openWorkArticle(page, '---\ntitle: 表紙つきの記事\ncover:\n---\n本文\n')
    await switchToForm(page)

    // When: 画像の項目の欄に、画像の名前の一部を打つ
    await field(page, 'cover').focus()
    await page.keyboard.type('frontmatter-form-cover')

    // Then: サイトにある画像の候補が出る
    const option = completionWindow(page).getByRole('option', { name: new RegExp(imageName) })
    await expect(option).toBeVisible()
    await expect(completionWindow(page).getByRole('option')).toHaveCount(1)

    // When: 候補からひとつ選ぶ
    await page.keyboard.press('Enter')

    // Then: 欄に、記法ではなく画像のパスがそのまま入る
    await expect(field(page, 'cover')).toHaveValue(imageUrl)
    await expect(completionWindow(page)).toBeHidden()
    await expect.poll(savedFile).toBe(`---\ntitle: 表紙つきの記事\ncover: ${imageUrl}\n---\n本文\n`)

    // And: その画像は、記事から参照されている画像として読まれる（記事の公開対象に含まれる）
    await gotoWithRetry(page, `/editor?image=${encodeURIComponent(`image/${imagePath}`)}`)
    await expect(page.locator('.image-detail-references')).toContainText(workArticle)
  })

  test('シナリオ 2: 候補を選ばずに、そのまま書き続けられる', async ({ page }) => {
    // Given: 画像の項目の欄で打ち始め、候補が出ている
    await openWorkArticle(page, '---\ntitle: 表紙つきの記事\ncover:\n---\n本文\n')
    await switchToForm(page)
    await field(page, 'cover').focus()
    await page.keyboard.type('frontmatter-form')
    await expect(completionWindow(page)).toBeVisible()

    // When: 候補を選ばずに、続きを自分で打つ
    await page.keyboard.type('-自分で打つパス.png')

    // Then: 打った文字がそのまま欄に入り、候補は書く邪魔をしない
    await expect(field(page, 'cover')).toHaveValue('frontmatter-form-自分で打つパス.png')
    await expect(completionWindow(page)).toBeHidden()
  })

  test('種類の決められていない項目の欄では、候補は出ない', async ({ page }) => {
    // Given: フォームモードで記事を開いている（title には種類が決められていない）
    await openWorkArticle(page, '---\ntitle:\ncover:\n---\n本文\n')
    await switchToForm(page)

    // When: 題名の欄に、画像の名前の一部を打つ
    await field(page, 'title').focus()
    await page.keyboard.type('frontmatter-form-cover')

    // Then: 候補は出ず、打った文字がそのまま入る
    await expect(field(page, 'title')).toHaveValue('frontmatter-form-cover')
    await expect(completionWindow(page)).toBeHidden()
  })
})
