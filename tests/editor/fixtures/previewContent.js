/**
 * 受け入れテスト用: 編集画面のプレビューにいま表示されている文書を HTML 文字列で返す。
 * プレビューは iframe を読み込みなおさず中の文書を書き換えて更新されるので、
 * iframe の属性ではなく中の文書そのものを読む。まだ表示されていなければ空文字列。
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<string>}
 */
export const previewHtml = (page) => page.evaluate(() => {
  const iframe = document.querySelector('#previewContent iframe')
  return iframe?.contentDocument?.documentElement?.outerHTML ?? ''
})
