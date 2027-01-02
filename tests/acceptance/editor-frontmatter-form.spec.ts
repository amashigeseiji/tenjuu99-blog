import { test, expect, type Page, type Locator } from '@playwright/test'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { previewHtml } from '../editor/fixtures/previewContent.js'

// user-story.md の「書き方『項目ごと』／『テキストエリア』」は、辞書では
// 入力モードの「フォームモード／テキストエリアモード」と呼ぶ。画面のボタンは「フォーム」「テキストエリア」

// ファイルシステムを共有するためシリアル実行する
test.describe.configure({ mode: 'serial' })

const srcDir = path.join(process.cwd(), 'src-sample')
// blog.json の frontmatter_templates に、この置き場所の項目の定義（cover: 画像の型、など）が書いてある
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
    // And: フォーム全体の高さは編集領域の4割までにとどまり、本文の欄のほうが広い
    const formBox = (await form(page).boundingBox())!
    const area = (await page.locator('#formMode').boundingBox())!
    expect(formBox.height).toBeLessThanOrEqual(area.height * 0.4 + 1)
    expect(body.height).toBeGreaterThan(formBox.height)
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

  test('型の指定が無い項目の欄では、候補は出ない', async ({ page }) => {
    // Given: フォームモードで記事を開いている（title には型の指定が無い）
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

// ─── フェーズ2: 項目の型と定義、値が複数ある項目 ─────────────────────────────────
// blog.json の frontmatter_templates には、この置き場所について、項目ごとにまとめた定義
// （cover: 画像／images: 画像を何枚も並べる／tags: 文字列を並べる／language: 既定値 ja）が書いてある。
// その下の legacy/ には、項目名と既定値だけを並べた今までの書き方の設定が書いてある

/** 値が1つの項目の、名前と欄をまとめた行 */
const rowOf = (page: Page, name: string) => form(page).locator('label').filter({ has: page.getByLabel(name, { exact: true }) })
/** 値が複数ある項目の欄（項目の名前で引く） */
const listField = (page: Page, name: string) => form(page).getByRole('group', { name, exact: true })
/** 値が複数ある項目の欄に並んだ、値1つずつの行 */
const listItems = (page: Page, name: string) => listField(page, name).getByRole('listitem')
/** 値が複数ある項目の、足す欄 */
const addInput = (page: Page, name: string) => listField(page, name).getByRole('textbox')
/** 既にサイトにある画像をもう2枚置く（並びの材料） */
const extraImages = ['frontmatter-form-page-1.png', 'frontmatter-form-page-2.png']
const urlOf = (name: string) => `/image/${workDir}/${name}`
/**
 * 手元の画像を、項目の欄にドロップする。
 * @param area ドロップする欄
 * @param names 手元の画像のファイル名（ドロップする順）
 */
async function dropImages(area: Locator, names: string[]) {
  await area.evaluate((el, { names, base64 }) => {
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
    const dataTransfer = new DataTransfer()
    names.forEach(name => dataTransfer.items.add(new File([bytes], name, { type: 'image/png' })))
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
  }, { names, base64: TINY_PNG.toString('base64') })
}
const [coverUrl, page1Url, page2Url] = [imageUrl, urlOf(extraImages[0]), urlOf(extraImages[1])]

test.beforeAll(async () => {
  for (const name of extraImages) fs.writeFileSync(path.join(imageDir, name), TINY_PNG)
})

/** 新規作成タブから、記事を新しく作って開く */
async function createArticle(page: Page, filename: string) {
  const templatesLoaded = page.waitForResponse(res => res.url().includes('/get_frontmatter_templates'))
  await gotoWithRetry(page, '/editor')
  await templatesLoaded
  // サイドバーは閉じた状態で始まることがある
  if (await page.locator('main').evaluate(el => el.classList.contains('sidebar-close'))) {
    await page.locator('.sidebar-toggle').click()
  }
  await page.getByRole('tab', { name: '新規作成' }).click()
  await page.locator('#newFileName').fill(filename)
  await page.locator('#confirmNewFile').click()
  await expect(fullTextarea(page)).toHaveValue(/title:/)
}

test.describe('US-01: フロントマターを項目ごとに型に合った欄で書き、テキストエリアとも行き来する（項目の型）', () => {
  test('シナリオ 7: 項目の欄の形が、型で決まる', async ({ page }) => {
    // Given: サイトの設定で、cover に画像の型が、title に型の指定なしで既定値だけが書かれている
    // And: その設定が当たる記事を開いている
    await openWorkArticle(page, `---\ntitle: 型のある記事\ncover: ${coverUrl}\n---\n本文\n`)

    // When: フォームモードに切り替える
    await switchToForm(page)

    // Then: 画像の型の項目は、画像を入れる欄になっている（入っている画像が見える）
    const coverRow = rowOf(page, 'cover')
    await expect(field(page, 'cover')).toHaveValue(coverUrl)
    await expect(coverRow.locator('img')).toBeVisible()
    await expect(coverRow.locator('img')).toHaveAttribute('src', coverUrl)

    // And: 型の指定が無い項目は、1行の入力欄になっている
    const titleRow = rowOf(page, 'title')
    await expect(field(page, 'title')).toHaveJSProperty('tagName', 'INPUT')
    await expect(titleRow.locator('img')).toHaveCount(0)
  })

  // blog.json の frontmatter_templates の、typed/ の置き場所に、
  // published_year: 数字、stock: 真偽、published: 日付、rating: 知らない型（datee）が書いてある
  const typedArticle = `${workDir}/typed/book.md`
  const typedFile = path.join(pagesDir, 'typed', 'book.md')
  /** 型のある項目の記事を指定の内容にして開き、フォームモードにする */
  async function openTypedArticle(page: Page, content: string) {
    fs.mkdirSync(path.dirname(typedFile), { recursive: true })
    fs.writeFileSync(typedFile, content)
    await gotoWithRetry(page, `/editor?md=${typedArticle}`)
    await page.waitForSelector('#previewContent iframe')
    await expect(fullTextarea(page)).toHaveValue(content)
    await switchToForm(page)
  }

  test('数字・真偽・日付の型の項目は、数字用の欄・チェックボックス・日付用の欄になる', async ({ page }) => {
    // Given: 数字・真偽・日付の型が書かれた置き場所の記事を開き、フォームモードにしている
    await openTypedArticle(page, '---\ntitle: 型のある本\npublished_year: 2020\nstock: true\npublished: 2024-01-15\n---\n本文\n')

    // Then: 数字の型の項目は数字用の欄、真偽の型の項目はチェックボックス、日付の型の項目は日付用の欄になっている
    await expect(field(page, 'published_year')).toHaveAttribute('type', 'number')
    await expect(field(page, 'published_year')).toHaveValue('2020')
    await expect(field(page, 'stock')).toHaveAttribute('type', 'checkbox')
    await expect(field(page, 'stock')).toBeChecked()
    await expect(field(page, 'published')).toHaveAttribute('type', 'date')
    await expect(field(page, 'published')).toHaveValue('2024-01-15')

    // When: チェックを外し、数字と日付を書き換える
    await field(page, 'stock').uncheck()
    await field(page, 'published_year').fill('2021')
    await field(page, 'published').fill('2024-02-01')

    // Then: 書き換えた項目の行だけが変わっている
    await modeButton(page, 'テキストエリア').click()
    await expect(fullTextarea(page)).toHaveValue('---\ntitle: 型のある本\npublished_year: 2021\nstock: false\npublished: 2024-02-01\n---\n本文\n')
  })

  test('数字の欄に小数が入っていても、画面の送信（公開）を止めない', async ({ page }) => {
    // Given: 数字の型の項目に、小数が書いてある記事を開き、フォームモードにしている
    await openTypedArticle(page, '---\ntitle: 型のある本\npublished_year: 1.5\n---\n本文\n')

    // Then: 数字用の欄は小数を正しい入力として受け付け、画面全体も送信できる状態にある
    await expect(field(page, 'published_year')).toHaveValue('1.5')
    expect(await page.locator('#editor').evaluate((el: HTMLFormElement) => el.checkValidity())).toBe(true)
  })

  test('数字を並べる項目に足した値は、数字のまま書かれる', async ({ page }) => {
    // Given: 数字を並べる項目（years）に、数字が1つ書いてある記事を開き、フォームモードにしている
    await openTypedArticle(page, '---\ntitle: 型のある本\nyears: [2020]\n---\n本文\n')
    await expect(listItems(page, 'years')).toHaveText([/2020/])

    // When: 足す欄（数字用の欄）に数字を打って、足す
    const add = listField(page, 'years').getByRole('spinbutton')
    await add.fill('2021')
    await add.press('Enter')

    // Then: 並びに足され、ファイルには数字のまま（引用符なしで）書かれる
    await expect(listItems(page, 'years')).toHaveCount(2)
    await modeButton(page, 'テキストエリア').click()
    await expect(fullTextarea(page)).toHaveValue('---\ntitle: 型のある本\nyears: [2020, 2021]\n---\n本文\n')
  })

  test('その型として読めない値は、型の指定が無い項目と同じ欄で、書いてあるとおりに出る', async ({ page }) => {
    // Given: 日付の型の項目に、年-月-日でない書き方の日付が書いてある
    const content = '---\ntitle: 型のある本\npublished: 2024/03/18 00:00\nstock: yes\n---\n本文\n'
    await openTypedArticle(page, content)

    // Then: ふつうの1行の欄に、書いてあるとおりの文字が入っていて、文字のまま出している旨が添えてある
    await expect(field(page, 'published')).toHaveAttribute('type', 'text')
    await expect(field(page, 'published')).toHaveValue('2024/03/18 00:00')
    await expect(rowOf(page, 'published')).toContainText('date の型として読めない')
    await expect(field(page, 'stock')).toHaveAttribute('type', 'text')
    await expect(field(page, 'stock')).toHaveValue('yes')

    // And: 触らなければ、ファイル上の書き方は変わらない
    await field(page, 'title').fill('型のある本 2')
    await modeButton(page, 'テキストエリア').click()
    await expect(fullTextarea(page)).toHaveValue(content.replace('型のある本', '型のある本 2'))
  })

  test('知らない型を書くと、その項目の欄の下に知らせが出る', async ({ page }) => {
    // Given: 設定に、用意されていない型（datee）が書かれた項目がある
    await openTypedArticle(page, '---\ntitle: 型のある本\nrating: 5\n---\n本文\n')

    // Then: その項目の欄の下に、知らない型であることと、使える型が出ている
    await expect(rowOf(page, 'rating')).toContainText('知らない型 "datee"')
    await expect(rowOf(page, 'rating')).toContainText('使える型: string, image, number, boolean, date')
    // And: 欄は、文字列として出ている
    await expect(field(page, 'rating')).toHaveValue('5')
    // And: 読める書き方の項目には、何も出ない
    await expect(rowOf(page, 'title')).not.toContainText('設定:')
  })
})

test.describe('US-04: 値が複数ある項目に、値を1つずつ足し、外し、順番を入れ替える', () => {
  const threeImages = `---\ntitle: 本\nimages: ["${coverUrl}", "${page1Url}", "${page2Url}"]\n---\n{{images}}\n`

  test('シナリオ 1: 手元の画像を、画像を並べる項目に足す', async ({ page }) => {
    // Given: 本の記事を新しく作り、フォームモードで開いている（images は、画像を何枚も並べる型の項目）
    await openWorkArticle(page, '---\ntitle: 新しい本\nimages:\n---\n{{images}}\n')
    await switchToForm(page)
    await expect(listItems(page, 'images')).toHaveCount(0)

    // When: images の欄に、手元の表紙の画像をドロップする
    await dropImages(listField(page, 'images'), ['dropped-cover.png'])

    // Then: その画像がサイトに追加され、その記事の画像の置き場に入る（本文にドロップしたときと同じ場所）
    const dropped = (name: string) => new RegExp(`/image/${workDir}/work/${name}\\.\\w+`)
    await expect(listItems(page, 'images')).toHaveCount(1)
    await expect.poll(() => fs.readdirSync(path.join(imageDir, 'work')).join(' ')).toMatch(/dropped-cover\.\w+/)

    // And: images の欄に、その画像が1枚目として並び、どの画像かが見て分かる
    await expect(listItems(page, 'images').nth(0)).toContainText(dropped('dropped-cover'))
    await expect(listItems(page, 'images').nth(0).locator('img')).toHaveAttribute('src', dropped('dropped-cover'))

    // When: 続けて中面の画像を2枚ドロップする
    await dropImages(listField(page, 'images'), ['dropped-page1.png', 'dropped-page2.png'])

    // Then: images の欄に、3枚がドロップした順に並ぶ
    await expect(listItems(page, 'images')).toHaveCount(3)
    await expect(listItems(page, 'images').nth(1)).toContainText(dropped('dropped-page1'))
    await expect(listItems(page, 'images').nth(2)).toContainText(dropped('dropped-page2'))

    // When: テキストエリアモードに切り替える
    await modeButton(page, 'テキストエリア').click()

    // Then: images に、3枚の画像のパスがその順で並んでいる
    const inOrder = /dropped-cover\.\w+[\s\S]*dropped-page1\.\w+[\s\S]*dropped-page2\.\w+/
    await expect(fullTextarea(page)).toHaveValue(inOrder)
    await expect.poll(savedFile).toMatch(inOrder)

    // And: プレビューの本のページに、その順番で画像が出る
    await expect.poll(() => previewHtml(page)).toMatch(inOrder)
  })

  test('シナリオ 2: 値を外す', async ({ page }) => {
    // Given: フォームモードで、images に画像が3枚並んだ記事を開いている
    await openWorkArticle(page, threeImages)
    await switchToForm(page)
    await expect(listItems(page, 'images')).toHaveCount(3)

    // When: 2枚目を外す
    await listItems(page, 'images').nth(1).getByRole('button', { name: '外す' }).click()

    // Then: images の欄の並びが、すぐに2枚になる
    await expect(listItems(page, 'images')).toHaveCount(2)
    await expect(listItems(page, 'images').nth(1)).toContainText(page2Url)

    // And: 保存されたファイルの images には、残した2枚のパスだけが並んでいる
    await expect.poll(savedFile).toBe(threeImages.replace(`, "${page1Url}"`, ''))
  })

  test('シナリオ 3: 順番を入れ替える', async ({ page }) => {
    // Given: フォームモードで、images に画像が3枚並んだ記事を開いている
    await openWorkArticle(page, threeImages)
    await switchToForm(page)

    // When: 3枚目を先頭へ入れ替える
    await listItems(page, 'images').nth(2).getByRole('button', { name: '前へ' }).click()
    await listItems(page, 'images').nth(1).getByRole('button', { name: '前へ' }).click()

    // Then: images の欄の並びが、すぐに入れ替わる
    await expect(listItems(page, 'images').nth(0)).toContainText(page2Url)
    await expect(listItems(page, 'images').nth(1)).toContainText(coverUrl)
    await expect(listItems(page, 'images').nth(2)).toContainText(page1Url)

    // And: プレビューのページで、先頭の画像が入れ替えた画像になっている
    // （この置き場所のページは、本文に images をその順のまま出す）
    await expect.poll(async () => {
      const html = await previewHtml(page)
      const positions = [page2Url, coverUrl, page1Url].map(url => html.indexOf(url))
      return positions.every(position => position !== -1) && positions[0] < positions[1] && positions[1] < positions[2]
    }).toBe(true)
  })

  test('シナリオ 4: ファイル上の書き方が違っても、同じように並ぶ', async ({ page }) => {
    // Given: images が1行の配列で書かれた記事と、リストで書かれた記事がある
    const inline = `---\ntitle: 本\nimages: ["${coverUrl}", "${page1Url}"]\n---\n本文\n`
    const list = `---\ntitle: 本\nimages:\n  - ${coverUrl}\n  - ${page1Url}\n---\n本文\n`

    for (const content of [inline, list]) {
      // When: フォームモードで開く
      await openWorkArticle(page, content)
      await switchToForm(page)

      // Then: images の欄に画像が1枚ずつ並んでいる（どの画像かが見て分かる）
      await expect(listItems(page, 'images')).toHaveCount(2)
      await expect(listItems(page, 'images').nth(0)).toContainText(coverUrl)
      await expect(listItems(page, 'images').nth(1)).toContainText(page1Url)
      await expect(listItems(page, 'images').nth(0).locator('img')).toBeVisible()

      // When: images には触らず、題名の欄だけを書き換える
      await field(page, 'title').fill('書き換えた題名')

      // Then: 保存されたファイルでは、images の書き方が元のままである
      await expect.poll(savedFile).toBe(content.replace('title: 本', 'title: 書き換えた題名'))
    }
  })

  test('シナリオ 5: 既にある画像を、並びに足す', async ({ page }) => {
    // Given: フォームモードで、images に画像が1枚並んだ記事を開いている
    await openWorkArticle(page, `---\ntitle: 本\nimages: ["${coverUrl}"]\n---\n本文\n`)
    await switchToForm(page)
    await expect(listItems(page, 'images')).toHaveCount(1)

    // When: images の欄で、サイトに既にある画像の名前の一部を打ち、出た候補から選ぶ
    await addInput(page, 'images').focus()
    await page.keyboard.type('frontmatter-form-page-1')
    await expect(completionWindow(page).getByRole('option')).toHaveCount(1)
    await page.keyboard.press('Enter')

    // Then: その画像が2枚目として並ぶ
    await expect(listItems(page, 'images')).toHaveCount(2)
    await expect(listItems(page, 'images').nth(1)).toContainText(page1Url)
    await expect(addInput(page, 'images')).toHaveValue('')

    // And: 保存されたファイルの images には、2枚のパスが並んでいる
    await expect.poll(savedFile).toBe(`---\ntitle: 本\nimages: ["${coverUrl}", "${page1Url}"]\n---\n本文\n`)
  })
})

test.describe('US-05: 項目の型と既定値を、項目ごとに一か所にまとめて書く', () => {
  test('シナリオ 1: 項目ごとにまとめて書いた定義が、既存の記事にも新しい記事にも効く', async ({ page }) => {
    // Given: サイトの設定で、この置き場所について、images に「画像を何枚も並べる型」と既定値を、
    //        language に既定値だけを、項目の名前の下にまとめて書いてある（title は今までの書き方）
    // When: その置き場所の既存の記事をフォームモードで開く
    await openWorkArticle(page, `---\ntitle: 既にある本\nimages:\n  - ${coverUrl}\n---\n本文\n`)
    await switchToForm(page)

    // Then: images は画像を並べる欄、title は1行の入力欄になっている
    await expect(listItems(page, 'images')).toHaveCount(1)
    await expect(field(page, 'title')).toHaveJSProperty('tagName', 'INPUT')

    // When: その置き場所に新しい記事を作る
    await modeButton(page, 'テキストエリア').click()
    await createArticle(page, `${workDir}/new-book.md`)

    // Then: 新しい記事のフロントマターに、書いておいた既定値が入っている
    await expect(fullTextarea(page)).toHaveValue(/^language: ja$/m)
    await expect(fullTextarea(page)).toHaveValue(/^images: ?$/m)

    // And: images は画像を並べる欄、title は1行の入力欄になっている
    await switchToForm(page)
    await expect(listField(page, 'images')).toBeVisible()
    await expect(listItems(page, 'images')).toHaveCount(0)
    await expect(field(page, 'title')).toHaveValue('new-book')
    await expect(field(page, 'language')).toHaveValue('ja')
  })

  test('シナリオ 2: 今までの書き方の設定でも、今までどおり新しい記事を作れる', async ({ page }) => {
    // Given: サイトの設定が、項目名と既定値だけを並べた今までの書き方になっている（legacy/）
    // When: その設定が当たる置き場に新しい記事を作る
    await createArticle(page, `${workDir}/legacy/old-style.md`)

    // Then: 新しい記事のフロントマターに、今までと同じ既定値が入っている
    await expect(fullTextarea(page)).toHaveValue('---\ntitle: old-style\nprice: 0\nlanguage: ja\n---\n')

    // When: その記事をフォームモードで開く
    await switchToForm(page)

    // Then: どの項目も、1行の入力欄として並んでいる
    for (const name of ['title', 'price', 'language']) {
      await expect(field(page, name)).toHaveJSProperty('tagName', 'INPUT')
    }
    await expect(form(page).getByRole('group')).toHaveCount(0)
    await expect(form(page).locator('img')).toHaveCount(0)
  })
})

// 維持される既存の行為: act-0027（入れる場所が、画像を何枚も並べる項目の足す欄でも）
// 既存 witness: tests/acceptance/editor-writing-assist.spec.ts#US-02: 既にある画像を、パスを調べずに本文に入れる
test.describe('US-02: 既にある画像を、パスを調べずに本文に入れる（画像を何枚も並べる項目でも）', () => {
  test('足す欄で打ち始めると候補が出て、選ぶと画像が並びの最後に足される', async ({ page }) => {
    // Given: サイトに画像が既にあり、作成者がフォームモードで記事を開いている（images は画像を何枚も並べる項目）
    await openWorkArticle(page, `---\ntitle: 本\nimages:\n  - ${page1Url}\n---\n本文\n`)
    await switchToForm(page)

    // When: 足す欄に、画像の名前の一部を打つ
    await addInput(page, 'images').focus()
    await page.keyboard.type('frontmatter-form-cover')

    // Then: サイトにある画像の候補が出る
    await expect(completionWindow(page).getByRole('option', { name: new RegExp(imageName) })).toBeVisible()
    await expect(completionWindow(page).getByRole('option')).toHaveCount(1)

    // When: 候補からひとつ選ぶ
    await page.keyboard.press('Enter')

    // Then: 記法ではなく画像のパスがそのまま、並びの最後に足される
    await expect(listItems(page, 'images')).toHaveCount(2)
    await expect(listItems(page, 'images').nth(1)).toContainText(imageUrl)
    await expect(completionWindow(page)).toBeHidden()
    await expect.poll(savedFile).toBe(`---\ntitle: 本\nimages:\n  - ${page1Url}\n  - ${imageUrl}\n---\n本文\n`)

    // And: その画像は、記事から参照されている画像として読まれる（記事の公開対象に含まれる）
    await gotoWithRetry(page, `/editor?image=${encodeURIComponent(`image/${imagePath}`)}`)
    await expect(page.locator('.image-detail-references')).toContainText(workArticle)
  })
})

// act-0032（作成者は、手元の画像を、フロントマターの画像の項目に、その場でサイトに追加して入れられる）の witness。
// はじめは act-0003（本文へのドロップ）の広がりとして置いたので、表題はそのときのまま
// （表題は台帳の witness のアンカーなので、変えるときは台帳と一緒に直す）。
test.describe('US-02: 画像挿入後にプレビューでその場で確認できる（フロントマターの画像の項目の欄でも）', () => {
  test('画像の項目の欄に画像をドロップすると、サイトに追加され、プレビューでその場で確認できる', async ({ page }) => {
    // Given: 作成者がフォームモードで記事を開いている（cover は画像の型の項目）
    await openWorkArticle(page, `---\ntitle: 本\ncover: ${coverUrl}\n---\n{{cover}}\n`)
    await switchToForm(page)

    // When: 画像ファイルを、cover の欄にドロップする
    await dropImages(field(page, 'cover').locator('xpath=ancestor::label'), ['dropped-single.png'])

    // Then: 画像がサイトに追加され、記事の画像の置き場に入る。欄には、記法ではなく画像のパスがそのまま入る
    const dropped = new RegExp(`^/image/${workDir}/work/dropped-single\\.\\w+$`)
    await expect(field(page, 'cover')).toHaveValue(dropped)
    // （選び終えた値なので、補完の候補は開かない）
    await expect(completionWindow(page)).toBeHidden()
    await expect.poll(() => fs.readdirSync(path.join(imageDir, 'work')).join(' ')).toMatch(/dropped-single\.\w+/)
    await expect.poll(savedFile).toMatch(/^cover: \/image\/.*dropped-single\.\w+$/m)

    // And: プレビューでその場で確認できる
    await expect.poll(() => previewHtml(page)).toMatch(/dropped-single\.\w+/)
  })
})

// ─── US-02: 既にあるカテゴリーを、表記を確かめずに記事に付ける ─────────────

test.describe('US-02: 既にあるカテゴリーを、表記を確かめずに記事に付ける', () => {
  // blog.json: この置き場所の category はカテゴリーの型の項目で、この置き場所がひとつのカテゴリーシステムになっている
  const nextArticle = `${workDir}/category-next.md`
  const categoryField = (page: Page) => field(page, 'category')
  const option = (page: Page, name: string) => completionWindow(page).getByRole('option', { name, exact: true })

  test.beforeAll(async () => {
    // 同じ体系の別の記事に、カテゴリー Book > Art > Painting が付いている
    fs.writeFileSync(path.join(pagesDir, 'category-peer.md'), '---\ntitle: 同じ体系の別の記事\ncategory: ["Book", "Art", "Painting"]\n---\n')
  })

  test('シナリオ 1: 既にあるカテゴリーを、階層まるごと選ぶ', async ({ page }) => {
    // Given: 同じ体系の別の記事に、カテゴリー Book > Art > Painting が付いている。フォームモードで記事を開いている
    await openWorkArticle(page, '---\ntitle: 本\ncategory:\n---\n本文\n')
    await switchToForm(page)

    // When: カテゴリーの欄に `pain` と打つ
    await categoryField(page).focus()
    await page.keyboard.type('pain')

    // Then: `Book > Art > Painting` が候補として出る
    await expect(option(page, 'Book > Art > Painting')).toBeVisible()

    // When: 上下キーで選んで Enter を押す
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('Enter')

    // Then: 欄の中身が `Book > Art > Painting` に置き換わる
    await expect(categoryField(page)).toHaveValue('Book > Art > Painting')
    await expect(completionWindow(page)).toBeHidden()

    // And: 保存されたファイルには `category: ["Book", "Art", "Painting"]` の形で書かれている
    await expect.poll(savedFile).toBe('---\ntitle: 本\ncategory: ["Book", "Art", "Painting"]\n---\n本文\n')
  })

  test('シナリオ 2: 新しいカテゴリーを打って入れる', async ({ page }) => {
    // Given: フォームモードで記事を開いている
    await openWorkArticle(page, '---\ntitle: 本\ncategory:\n---\n本文\n')
    await switchToForm(page)

    // When: カテゴリーの欄に、まだ使われていない `Book > Art > Printmaking` を最後まで打つ
    await categoryField(page).focus()
    await page.keyboard.type('Book > Art > Printmaking')

    // Then: 合う候補が無くなったところで候補は消え、打った文字がそのまま欄に残る
    await expect(categoryField(page)).toHaveValue('Book > Art > Printmaking')
    await expect(completionWindow(page)).toBeHidden()

    // And: 保存されたファイルには `category: ["Book", "Art", "Printmaking"]` の形で書かれている
    await expect.poll(savedFile).toBe('---\ntitle: 本\ncategory: ["Book", "Art", "Printmaking"]\n---\n本文\n')

    // When: 同じ体系の別の記事を開き、カテゴリーの欄に `print` と打つ
    const nextContent = '---\ntitle: 次の本\ncategory:\n---\n'
    fs.writeFileSync(path.join(pagesDir, 'category-next.md'), nextContent)
    await gotoWithRetry(page, `/editor?md=${nextArticle}`)
    await expect(fullTextarea(page)).toHaveValue(nextContent)
    await switchToForm(page)
    await categoryField(page).focus()
    await page.keyboard.type('print')

    // Then: `Book > Art > Printmaking` が候補として出る
    await expect(option(page, 'Book > Art > Printmaking')).toBeVisible()
  })

  test('シナリオ 3: 候補を選んでから末尾を書き換える', async ({ page }) => {
    // Given: フォームモードで記事を開いている
    await openWorkArticle(page, '---\ntitle: 本\ncategory:\n---\n本文\n')
    await switchToForm(page)

    // When: カテゴリーの欄で `Book > Art > Painting` を候補から選び、末尾の `Painting` を `Sculpture` に書き換える
    await categoryField(page).focus()
    await page.keyboard.type('pain')
    await expect(option(page, 'Book > Art > Painting')).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(categoryField(page)).toHaveValue('Book > Art > Painting')
    for (let i = 0; i < 'Painting'.length; i++) await page.keyboard.press('Backspace')
    await page.keyboard.type('Sculpture')

    // Then: 保存されたファイルには `category: ["Book", "Art", "Sculpture"]` の形で書かれている
    await expect(categoryField(page)).toHaveValue('Book > Art > Sculpture')
    await expect.poll(savedFile).toBe('---\ntitle: 本\ncategory: ["Book", "Art", "Sculpture"]\n---\n本文\n')
  })

  test('シナリオ 4: 別の体系のカテゴリーは候補に出ない', async ({ page }) => {
    // Given: 別の体系の記事（src-sample/pages/tech/）に、カテゴリー Tech > Frontend が付いている
    const techCandidates = await (await page.request.get(`/get_category_candidates?path=${encodeURIComponent('tech/new.md')}`)).json()
    expect(techCandidates.categories).toContainEqual(['Tech', 'Frontend'])
    // And: フォームモードで、その体系に属さない記事を開いている
    await openWorkArticle(page, '---\ntitle: 本\ncategory:\n---\n本文\n')
    await switchToForm(page)

    // When: カテゴリーの欄に `front` と打つ
    await categoryField(page).focus()
    await page.keyboard.type('front')

    // Then: `Tech > Frontend` は候補に出ない
    await expect(categoryField(page)).toHaveValue('front')
    const ownCandidates = await (await page.request.get(`/get_category_candidates?path=${encodeURIComponent(workArticle)}`)).json()
    expect(ownCandidates.categories).toContainEqual(['Book', 'Art', 'Painting'])
    expect(ownCandidates.categories.flat()).not.toContain('Tech')
    await expect(option(page, 'Tech > Frontend')).toHaveCount(0)
    // （同じ体系のカテゴリーは、同じ欄で候補に出る）
    await categoryField(page).fill('')
    await page.keyboard.type('pain')
    await expect(option(page, 'Book > Art > Painting')).toBeVisible()
    await expect(option(page, 'Tech > Frontend')).toHaveCount(0)
  })

  test('シナリオ 5: 選ばずに打ち続けられる', async ({ page }) => {
    // Given: カテゴリーの欄に候補が出ている
    await openWorkArticle(page, '---\ntitle: 本\ncategory:\n---\n本文\n')
    await switchToForm(page)
    await categoryField(page).focus()
    await page.keyboard.type('pa')
    await expect(completionWindow(page)).toBeVisible()

    // When: 候補を選ばずに打ち続ける
    await page.keyboard.type('per')

    // Then: 打った文字がそのまま欄に入る
    await expect(categoryField(page)).toHaveValue('paper')
    await expect(completionWindow(page)).toBeHidden()

    // When: （候補が出ているところで）Escape を押す
    await categoryField(page).fill('')
    await page.keyboard.type('pain')
    await expect(completionWindow(page)).toBeVisible()
    await page.keyboard.press('Escape')

    // Then: 候補が消え、欄の中身は変わらない
    await expect(completionWindow(page)).toBeHidden()
    await expect(categoryField(page)).toHaveValue('pain')
  })
})

// ─── US-03: サイトにあるテンプレートを、名前を調べずに記事に指定する ─────────────

test.describe('US-03: サイトにあるテンプレートを、名前を調べずに記事に指定する', () => {
  // blog.json の frontmatter_templates の、select/ の置き場所に、
  // template: 選択の型（選択肢は default.html・csstest.html。空の選択肢は無い）、
  // layout: 選択の型（選択肢は、空・wide・narrow）が書いてある
  const selectArticle = `${workDir}/select/page.md`
  const selectFile = path.join(pagesDir, 'select', 'page.md')
  const templateField = (page: Page) => field(page, 'template')
  /** csstest.html のテンプレートにだけある見た目の目印 */
  const csstestMark = 'data-style-name="body-grey"'
  /** 選択の型の項目の記事を指定の内容にして開き、フォームモードにする */
  async function openSelectArticle(page: Page, content: string) {
    fs.mkdirSync(path.dirname(selectFile), { recursive: true })
    fs.writeFileSync(selectFile, content)
    await gotoWithRetry(page, `/editor?md=${selectArticle}`)
    await page.waitForSelector('#previewContent iframe')
    await expect(fullTextarea(page)).toHaveValue(content)
    await switchToForm(page)
  }

  test('シナリオ 1: テンプレートを選択肢から選ぶ', async ({ page }) => {
    // Given: サイトの設定で、テンプレート名の項目が、選択肢から選ぶ型になっている
    // And: フォームモードで記事を開いている
    await openSelectArticle(page, '---\ntitle: テンプレートを選ぶ記事\ntemplate: default.html\n---\n本文\n')
    await expect.poll(() => previewHtml(page)).not.toContain(csstestMark)

    // When: テンプレート名の欄を開く
    // Then: 設定に書かれたテンプレートのファイル名が、選択肢として並ぶ
    await expect(templateField(page)).toHaveJSProperty('tagName', 'SELECT')
    await expect(templateField(page).getByRole('option', { name: 'default.html' })).toBeAttached()
    await expect(templateField(page).getByRole('option', { name: 'csstest.html' })).toBeAttached()
    await expect(templateField(page)).toHaveValue('default.html')

    // When: 選択肢からひとつ選ぶ
    await templateField(page).selectOption('csstest.html')

    // Then: 欄に、選んだテンプレートのファイル名が入る
    await expect(templateField(page)).toHaveValue('csstest.html')
    await modeButton(page, 'テキストエリア').click()
    await expect(fullTextarea(page)).toHaveValue('---\ntitle: テンプレートを選ぶ記事\ntemplate: csstest.html\n---\n本文\n')

    // And: プレビューが、選んだテンプレートの見た目に変わる
    await expect.poll(() => previewHtml(page)).toContain(csstestMark)
  })

  test('シナリオ 2: 空の選択肢が無い項目は、値が無いときだけ、何も選んでいない', async ({ page }) => {
    // Given: テンプレート名の選択肢に、空の選択肢が書かれていない
    // And: テンプレート名が書かれていない記事を、フォームモードで開いている
    const content = '---\ntitle: テンプレートを書いていない記事\ntemplate:\n---\n本文\n'
    await openSelectArticle(page, content)

    // Then: テンプレート名の欄は、何も選んでいない
    await expect(templateField(page)).toHaveJSProperty('tagName', 'SELECT')
    await expect(templateField(page)).toHaveValue('')

    // And: ファイル上のテンプレート名は、書き換わっていない
    await modeButton(page, 'テキストエリア').click()
    await expect(fullTextarea(page)).toHaveValue(content)
    await switchToForm(page)

    // When: 選択肢からひとつ選ぶ
    await templateField(page).selectOption('csstest.html')

    // Then: 欄に、選んだテンプレートのファイル名が入る
    await expect(templateField(page)).toHaveValue('csstest.html')

    // And: 何も選んでいない状態には、戻せない
    await expect(templateField(page).locator('option:not([disabled])')).toHaveText(['default.html', 'csstest.html'])
    await modeButton(page, 'テキストエリア').click()
    await expect(fullTextarea(page)).toHaveValue('---\ntitle: テンプレートを書いていない記事\ntemplate: csstest.html\n---\n本文\n')
    // （値のある記事として開きなおすと、空の選択肢そのものが出ない）
    await switchToForm(page)
    await expect(templateField(page).locator('option')).toHaveText(['default.html', 'csstest.html'])
  })

  test('値が複数ある項目では、足す値を選択肢から選ぶ', async ({ page }) => {
    // Given: 選択の型で、値が複数ある項目（colors）に、値が1つ入っている記事を、フォームモードで開いている
    await openSelectArticle(page, '---\ntitle: 色を選ぶ記事\ncolors: ["red"]\n---\n本文\n')
    const addField = form(page).getByLabel('colors に足す値', { exact: true })
    await expect(addField).toHaveJSProperty('tagName', 'SELECT')

    // When: 足す欄で選択肢を選び、足す
    await addField.selectOption('blue')
    await form(page).getByRole('button', { name: '足す' }).click()

    // Then: 並びの最後に足され、足す欄は何も選んでいない形に戻る
    await expect(addField).toHaveValue('')
    await modeButton(page, 'テキストエリア').click()
    await expect(fullTextarea(page)).toHaveValue('---\ntitle: 色を選ぶ記事\ncolors: ["red", "blue"]\n---\n本文\n')
  })

  test('シナリオ 3: 選択肢に無い値が書かれている記事', async ({ page }) => {
    // Given: テンプレート名に、選択肢に無い値が書かれている記事がある
    // When: フォームモードで開く
    const content = '---\ntitle: 前のテンプレートの記事\ntemplate: index.html\n---\n本文\n'
    await openSelectArticle(page, content)

    // Then: テンプレート名の欄は選ぶ欄で、書いてある値が選ばれている
    await expect(templateField(page)).toHaveJSProperty('tagName', 'SELECT')
    await expect(templateField(page)).toHaveValue('index.html')

    // And: その値が、選択肢に無い値であることが分かる
    await expect(templateField(page).locator('option:checked')).toHaveText(/index\.html.*選択肢に無い/)
    await expect(form(page).locator('.frontmatter-field-note', { hasText: '選択肢に無い' })).toBeVisible()

    // And: ファイル上のテンプレート名は、書き換わっていない
    await modeButton(page, 'テキストエリア').click()
    await expect(fullTextarea(page)).toHaveValue(content)
    await switchToForm(page)

    // When: 設定に書かれた選択肢からひとつ選ぶ
    await templateField(page).selectOption('default.html')

    // Then: 欄に、選んだテンプレートのファイル名が入る
    await expect(templateField(page)).toHaveValue('default.html')
    await modeButton(page, 'テキストエリア').click()
    await expect(fullTextarea(page)).toHaveValue('---\ntitle: 前のテンプレートの記事\ntemplate: default.html\n---\n本文\n')
  })

  test('シナリオ 4: 空の選択肢が書かれた項目では、空を選べる', async ({ page }) => {
    // Given: 選択肢に、空の選択肢が書かれている項目（layout）がある
    // And: その項目に値が入っている記事を、フォームモードで開いている
    await openSelectArticle(page, '---\ntitle: 空を選べる記事\nlayout: wide\n---\n本文\n')
    const layoutField = field(page, 'layout')
    await expect(layoutField).toHaveValue('wide')

    // When: その項目の欄で、空の選択肢を選ぶ
    await layoutField.selectOption('')

    // Then: ファイル上のその項目は、値が空になる
    await expect(layoutField).toHaveValue('')
    await modeButton(page, 'テキストエリア').click()
    await expect(fullTextarea(page)).toHaveValue(/\nlayout: ?\n/)
  })
})
