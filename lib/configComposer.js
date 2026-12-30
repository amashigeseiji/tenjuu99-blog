/**
 * サイトの持ち主だけが決める項目。テンプレート一式の側に書かれていても採らない。
 * - template_source: テンプレートの指定（どの置き場を使うかはサイト固有の設定の一部）
 * - publish: 公開の手段と公開先
 * - src_dir / dist_dir: 原稿の範囲と出力先
 */
export const SITE_OWNED_KEYS = ['template_source', 'publish', 'src_dir', 'dist_dir']

/**
 * @vocab 設定合成器
 * @test tests/ssg-core/configComposer.test.js
 * サイト固有の設定とテンプレート一式に結びついた設定を一つに合わせる。
 * 同じ項目が両方にあるときはサイト固有の設定が残る（あとから重ねた側が優先）。
 * サイトの持ち主だけが決める項目（SITE_OWNED_KEYS）は、テンプレート一式の側からは採らない。
 * それ以外は、テンプレート制作者が足した項目も含めて通す。
 * どちらの入力も書き換えない。
 * @param {Object} siteConfig サイト固有の設定
 * @param {Object} templateSetConfig テンプレート一式に結びついた設定
 * @returns {Object} 一つに合わせた設定
 */
export function compose(siteConfig, templateSetConfig) {
  const fromTemplateSet = Object.fromEntries(
    Object.entries(templateSetConfig ?? {}).filter(([key]) => !SITE_OWNED_KEYS.includes(key))
  )
  return { ...fromTemplateSet, ...(siteConfig ?? {}) }
}
