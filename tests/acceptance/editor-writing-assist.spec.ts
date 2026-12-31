import { test, expect, type Page } from '@playwright/test'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { previewHtml } from '../editor/fixtures/previewContent.js'

// ファイルシステムを共有するためシリアル実行する
test.describe.configure({ mode: 'serial' })

const srcDir = path.join(process.cwd(), 'src-sample')
const workDir = 'acceptance-writing-assist'
const pagesDir = path.join(srcDir, 'pages', workDir)
const imageDir = path.join(srcDir, 'image', workDir)

/** 書く側の記事（テストごとに中身を入れ替える） */
const workArticle = `${workDir}/work.md`
/** リンク先になる記事 */
const targetTitle = '受け入れ用のリンク先'
const targetUrl = `/${workDir}/target`
/** 既にサイトにある画像 */
const imageName = 'writing-assist-photo.png'
const imageUrl = `/image/${workDir}/${imageName}`
/** 名前に空白や括弧を含む画像と、本文の記法に書かれるその宛先 */
const spacedImageName = 'my photo (1).png'
const spacedImagePath = `image/${workDir}/${spacedImageName}`
const spacedImageDestination = `/image/${workDir}/my%20photo%20%281%29.png`
/** パスに空白や括弧を含む記事と、本文の記法に書かれるその宛先 */
const spacedTargetTitle = '受け入れ用の旅の記録'
const spacedTargetDestination = `/${workDir}/day%201%20%28kyoto%29`

// 1x1 透過 PNG（内容は問わないが、実在する画像ファイルとして置く）
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
)

test.beforeAll(async () => {
  fs.mkdirSync(pagesDir, { recursive: true })
  fs.mkdirSync(imageDir, { recursive: true })
  fs.writeFileSync(path.join(pagesDir, 'work.md'), '---\ntitle: 受け入れ用の書きかけ\n---\n')
  fs.writeFileSync(path.join(pagesDir, 'target.md'), `---\ntitle: ${targetTitle}\n---\nリンク先の本文\n`)
  fs.writeFileSync(path.join(imageDir, imageName), TINY_PNG)
  fs.writeFileSync(path.join(pagesDir, 'day 1 (kyoto).md'), `---\ntitle: ${spacedTargetTitle}\n---\n旅の本文\n`)
  fs.writeFileSync(path.join(imageDir, spacedImageName), TINY_PNG)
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

/**
 * 書く側の記事を開き、本文を指定の内容にして、末尾にカーソルを置く。
 * @returns 本文のテキストエリア
 */
async function openWorkArticle(page: Page, body = '') {
  await gotoWithRetry(page, `/editor?md=${workArticle}`)
  await page.waitForSelector('#previewContent iframe')
  const textarea = page.locator('#editorTextArea')
  // 記事の中身が読み込まれるまで待つ（前のシナリオの自動保存で中身は変わるので、雛形でないことだけを見る）
  await expect(textarea).not.toHaveValue(/新規に記事を作成しましょう/)
  await textarea.fill(body)
  await textarea.focus()
  await page.keyboard.press('ControlOrMeta+End')
  return textarea
}

const completionWindow = (page: Page) => page.getByRole('listbox')
const undo = (page: Page) => page.keyboard.press('ControlOrMeta+z')

// ─── US-01: 記法を打つとテキストエリアが続きを用意する ───────────────────────────────

test.describe('US-01: 記法を打つとテキストエリアが続きを用意する', () => {
  test('シナリオ 1: 箇条書きの行で改行すると、次の行に行頭記号が出ている', async ({ page }) => {
    // Given: 作成者が記事を開いており、テキストエリアに箇条書きの行を1つ書いている
    const textarea = await openWorkArticle(page)
    await page.keyboard.type('- りんご')

    // When: その行の末尾で改行する
    await page.keyboard.press('Enter')

    // Then: 次の行に同じ行頭記号がもう出ており、続けて項目を書ける
    await expect(textarea).toHaveValue('- りんご\n- ')
    await page.keyboard.type('みかん')
    await expect(textarea).toHaveValue('- りんご\n- みかん')

    // And: プレビューには、書いた行が箇条書きとして並ぶ
    await expect.poll(() => previewHtml(page)).toMatch(/<li>りんご<\/li>\s*<li>みかん<\/li>/)
  })

  test('シナリオ 2: 何も書かずに改行すると、リストから抜ける', async ({ page }) => {
    // Given: テキストエリアが用意した行頭記号だけの行にカーソルがある
    const textarea = await openWorkArticle(page)
    await page.keyboard.type('- りんご')
    await page.keyboard.press('Enter')
    await expect(textarea).toHaveValue('- りんご\n- ')

    // When: 何も書かずにもう一度改行する
    await page.keyboard.press('Enter')

    // Then: 行頭記号が消え、普通の行に戻る
    await expect(textarea).toHaveValue('- りんご\n')

    // And: プレビューには、書いた項目だけが箇条書きとして並び、空の項目は現れない
    await expect.poll(() => previewHtml(page)).toContain('<li>りんご</li>')
    // （テンプレート側にも li があるので数では見ず、中身の無い項目が無いことを見る）
    expect(await previewHtml(page)).not.toMatch(/<li>\s*<\/li>/)
  })

  test('シナリオ 3: 記法でない行では、改行は改行のまま', async ({ page }) => {
    // Given: テキストエリアに、記法を含まない普通の文の行を書いている
    const textarea = await openWorkArticle(page)
    await page.keyboard.type('普通の文です')

    // When: その行の末尾で改行する
    await page.keyboard.press('Enter')

    // Then: 次の行は空で、何も書き足されていない
    await expect(textarea).toHaveValue('普通の文です\n')
  })

  test('シナリオ 4: テキストエリアが書き足したものを、元に戻せる', async ({ page }) => {
    // Given: 箇条書きの行で改行し、テキストエリアが次の行に行頭記号を用意した
    const textarea = await openWorkArticle(page)
    await page.keyboard.type('- りんご')
    await page.keyboard.press('Enter')
    await expect(textarea).toHaveValue('- りんご\n- ')

    // When: 取り消しの操作をする
    await undo(page)

    // Then: 用意された行頭記号が消え、改行する前の状態に戻る
    await expect(textarea).toHaveValue('- りんご')
  })
})

// ─── US-02: 既にある画像を、パスを調べずに本文に入れる ───────────────────────────────

test.describe('US-02: 既にある画像を、パスを調べずに本文に入れる', () => {
  test('シナリオ 1: 画像の記法を打ち始めると候補が出て、選ぶと画像が入る', async ({ page }) => {
    // Given: サイトに画像が既にあり、作成者が記事を開いている
    const textarea = await openWorkArticle(page)

    // When: 本文で画像の記法を打ち始める
    await page.keyboard.type('![')

    // Then: サイトにある画像の候補が出る
    await expect(completionWindow(page)).toBeVisible()
    await expect(completionWindow(page).getByRole('option').first()).toBeVisible()

    // When: 候補からひとつ選ぶ（数文字打って絞り込み、決める）
    // 置き場所の名前（acceptance-writing-assist）にも合わないよう、ファイル名まで打って1件に絞る
    await page.keyboard.type('writing-assist-photo')
    const option = completionWindow(page).getByRole('option', { name: new RegExp(imageName) })
    await expect(option).toBeVisible()
    await expect(completionWindow(page).getByRole('option')).toHaveCount(1)
    await page.keyboard.press('Enter')

    // Then: 画像の記法が完成する
    await expect(textarea).toHaveValue(`![](${imageUrl})`)
    await expect(completionWindow(page)).toBeHidden()

    // And: パスを一度も手で打たずに、プレビューにその画像が表示される
    await expect.poll(() => previewHtml(page)).toContain(`src="${imageUrl}"`)
  })

  test('シナリオ 2: 候補を選ばずに、そのまま書き続けられる', async ({ page }) => {
    // Given: 本文で画像の記法を打ち始め、候補が出ている
    const textarea = await openWorkArticle(page)
    await page.keyboard.type('![')
    await expect(completionWindow(page)).toBeVisible()

    // When: 候補を選ばずに、続きを自分で打つ
    await page.keyboard.type('自分で書く説明](/image/somewhere-else.png) の続き')

    // Then: 打った文字がそのまま本文に入り、候補は書く邪魔をしない
    await expect(textarea).toHaveValue('![自分で書く説明](/image/somewhere-else.png) の続き')
    await expect(completionWindow(page)).toBeHidden()
  })

  test('シナリオ 3: 選んだ画像を、元に戻せる', async ({ page }) => {
    // Given: 候補から画像を選び、画像の記法が完成した
    const textarea = await openWorkArticle(page)
    await page.keyboard.type('![writing-assist-photo')
    await expect(completionWindow(page).getByRole('option')).toHaveCount(1)
    await page.keyboard.press('Enter')
    await expect(textarea).toHaveValue(`![](${imageUrl})`)

    // When: 取り消しの操作をする
    await undo(page)

    // Then: 完成した記法が消え、選ぶ前の状態に戻る
    await expect(textarea).toHaveValue('![writing-assist-photo')
  })

  test('シナリオ 4: 名前に空白や括弧を含む画像も、選ぶと入り、プレビューに表示される', async ({ page }) => {
    // Given: サイトに、名前に空白や括弧を含む画像が既にあり、作成者が記事を開いている
    const textarea = await openWorkArticle(page)

    // When: 本文で画像の記法を打ち始め、候補からその画像を選ぶ
    await page.keyboard.type('![my photo')
    await expect(completionWindow(page).getByRole('option')).toHaveCount(1)
    await page.keyboard.press('Enter')

    // Then: 画像の記法が完成する
    await expect(textarea).toHaveValue(`![](${spacedImageDestination})`)

    // And: パスを一度も手で打たずに、プレビューにその画像が1つの画像として表示される
    await expect.poll(() => previewHtml(page)).toContain(`<img src="${spacedImageDestination}"`)
    const response = await page.request.get(spacedImageDestination)
    expect(response.ok()).toBe(true)
  })

  test('シナリオ 5: 補完で入れたその画像は、画像ライブラリで、この記事から参照されていると読める', async ({ page }) => {
    // Given: 名前に空白や括弧を含む画像を補完で本文に入れ、記事が保存されている
    await openWorkArticle(page)
    await page.keyboard.type('![my photo')
    await expect(completionWindow(page).getByRole('option')).toHaveCount(1)
    await page.keyboard.press('Enter')
    await expect
      .poll(() => fs.readFileSync(path.join(pagesDir, 'work.md'), 'utf8'))
      .toContain(`![](${spacedImageDestination})`)

    // When: 画像ライブラリでその画像を開く
    await gotoWithRetry(page, `/editor?image=${encodeURIComponent(spacedImagePath)}`)

    // Then: 参照している記事として、書いた記事が挙がっている
    await expect(page.locator('.image-detail-references')).toContainText(workArticle)
  })
})

// ─── US-03: 別の記事へのリンクを、パスを調べずに本文に張る ─────────────────────────────

test.describe('US-03: 別の記事へのリンクを、パスを調べずに本文に張る', () => {
  test('シナリオ 1: リンクの記法を打ち始めると記事の候補が出て、選ぶとリンクが張られる', async ({ page }) => {
    // Given: サイトに別の記事があり、作成者が記事を開いている
    const textarea = await openWorkArticle(page)

    // When: 本文でリンクの記法を打ち始める
    await page.keyboard.type('[')

    // Then: 記事の候補が題名で出る
    await expect(completionWindow(page)).toBeVisible()
    await page.keyboard.type('受け入れ用のリンク')
    const option = completionWindow(page).getByRole('option', { name: new RegExp(targetTitle) })
    await expect(option).toBeVisible()

    // When: 候補からひとつ選ぶ
    await option.click()

    // Then: リンクが完成する
    await expect(textarea).toHaveValue(`[${targetTitle}](${targetUrl})`)
    await expect(textarea).toBeFocused()

    // And: パスを一度も手で打たずに、プレビューのリンクが目的の記事を指している
    await expect.poll(() => previewHtml(page)).toMatch(new RegExp(`<a href="${targetUrl}"[^>]*>${targetTitle}</a>`))
  })

  test('シナリオ 2: 候補を選ばずに、サイトの外へのリンクを自分で書ける', async ({ page }) => {
    // Given: 本文でリンクの記法を打ち始め、記事の候補が出ている
    const textarea = await openWorkArticle(page)
    await page.keyboard.type('[')
    await expect(completionWindow(page)).toBeVisible()

    // When: 候補を選ばずに、サイトの外のアドレスを自分で打つ
    await page.keyboard.type('外のサイト](https://example.com/) を参照')

    // Then: 打ったアドレスがそのままリンク先になり、候補は書く邪魔をしない
    await expect(textarea).toHaveValue('[外のサイト](https://example.com/) を参照')
    await expect(completionWindow(page)).toBeHidden()
    await expect.poll(() => previewHtml(page)).toMatch(/<a href="https:\/\/example\.com\/"[^>]*>外のサイト<\/a>/)
  })

  test('シナリオ 3: 選んだリンクを、元に戻せる', async ({ page }) => {
    // Given: 候補から記事を選び、リンクが完成した
    const textarea = await openWorkArticle(page)
    await page.keyboard.type('[受け入れ用のリンク')
    await expect(completionWindow(page).getByRole('option', { name: new RegExp(targetTitle) })).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(textarea).toHaveValue(`[${targetTitle}](${targetUrl})`)

    // When: 取り消しの操作をする
    await undo(page)

    // Then: 完成したリンクが消え、選ぶ前の状態に戻る
    await expect(textarea).toHaveValue('[受け入れ用のリンク')
  })

  test('シナリオ 4: パスに空白を含む記事も、選ぶとリンクが張られ、プレビューのリンクが目的の記事を指す', async ({ page }) => {
    // Given: サイトに、パスに空白や括弧を含む記事があり、作成者が記事を開いている
    const textarea = await openWorkArticle(page)

    // When: 本文でリンクの記法を打ち始め、候補からその記事を選ぶ
    await page.keyboard.type('[旅の記録')
    await expect(completionWindow(page).getByRole('option', { name: new RegExp(spacedTargetTitle) })).toBeVisible()
    await page.keyboard.press('Enter')

    // Then: リンクが完成する
    await expect(textarea).toHaveValue(`[${spacedTargetTitle}](${spacedTargetDestination})`)

    // And: パスを一度も手で打たずに、プレビューのリンクが目的の記事を指している
    await expect.poll(() => previewHtml(page)).toContain(`<a href="${spacedTargetDestination}"`)
  })
})
