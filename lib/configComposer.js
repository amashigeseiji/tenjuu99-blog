/**
 * サイトの持ち主だけが決める項目。テンプレート一式の側に書かれていても採らない。
 * - template_source: テンプレートの指定（どの置き場を使うかはサイト固有の設定の一部）
 * - publish: 公開の手段と公開先
 * - src_dir / dist_dir: 原稿の範囲と出力先
 */
export const SITE_OWNED_KEYS = ['template_source', 'publish', 'src_dir', 'dist_dir']

/**
 * カンマ区切りで複数の値を並べる項目。両方にあるときは、置き換えずに足し合わせる。
 * - helper: ヘルパーのファイル
 * - packages: 使うパッケージ
 * - distribute_raw: そのまま配るディレクトリ
 */
export const LIST_KEYS = ['helper', 'packages', 'distribute_raw']

/**
 * 重複を除いて並べる。先に出てきた位置が残る。
 * @param {string[]} values 並べる値
 * @returns {string[]} 重複のない値
 */
function unique(values) {
  return [...new Set(values)]
}

/**
 * テンプレート一式の側の値を先、サイト固有の側の値を後にして一つに並べる。
 * 両方にある値は、サイト固有の側の位置で一度だけ残す。
 * 後に並んだものが優先される項目で、サイト固有の側が書いた並び順（優先順位）を崩さないため。
 * @param {string[]} templateSetValues テンプレート一式の側の値
 * @param {string[]} siteValues サイト固有の側の値
 * @returns {string[]} 一つに並べた値
 */
function concatSiteLast(templateSetValues, siteValues) {
  const fromSite = unique(siteValues)
  return [...unique(templateSetValues).filter(value => !fromSite.includes(value)), ...fromSite]
}

/**
 * フックのファイルの指定を値の配列にする。配列でも一つの文字列でも受ける。
 * 前後の空白と空の値は落とす（空の値が残ると、フックの実行がディレクトリを読み込もうとして失敗する）。
 * @param {string|string[]|undefined} files フックのファイルの指定
 * @returns {string[]} ファイル名の配列
 */
function hookFiles(files) {
  return [files ?? []].flat()
    .map(file => typeof file === 'string' ? file.trim() : file)
    .filter(Boolean)
}

/**
 * カンマ区切りの一覧を値の配列にする。前後の空白と空の値は落とす。
 * @param {string} list カンマ区切りの一覧
 * @returns {string[]} 値の配列
 */
function splitList(list) {
  return String(list).split(',').map(value => value.trim()).filter(Boolean)
}

/**
 * フックの設定を、フックの種類ごとにテンプレート一式の側を先にして足し合わせる。
 * フックのファイルは配列でも一つの文字列でも書けるので、足し合わせた結果は配列にそろえる。
 * 両方にあるファイルは、サイト固有の側の位置で一度だけ残る。
 * @param {Object} siteHooks サイト固有の設定のフック
 * @param {Object} templateSetHooks テンプレート一式の設定のフック
 * @returns {Object} 足し合わせたフックの設定
 */
function composeHooks(siteHooks, templateSetHooks) {
  const hookNames = unique([...Object.keys(templateSetHooks), ...Object.keys(siteHooks)])
  return Object.fromEntries(hookNames.map(hookName => [
    hookName,
    concatSiteLast(hookFiles(templateSetHooks[hookName]), hookFiles(siteHooks[hookName])),
  ]))
}

/**
 * 値がフックの設定として足し合わせられる形（配列でないオブジェクト）かどうか。
 * @param {*} value 調べる値
 * @returns {boolean} 足し合わせられる形なら true
 */
function isHooks(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * @vocab 設定合成器
 * @test tests/ssg-core/configComposer.test.js
 * サイト固有の設定とテンプレート一式に結びついた設定を一つに合わせる。
 * 同じ項目が両方にあるときはサイト固有の設定が残る（あとから重ねた側が優先）。
 * ただし複数の値を並べる項目（LIST_KEYS と hooks）は、テンプレート一式の側を先、
 * サイト固有の側を後にして足し合わせる。両方にある値はサイト固有の側の位置で一度だけ残る。
 * テンプレートが前提にしているヘルパーやパッケージを、
 * サイト固有の設定が同じ項目を書いただけで外してしまわないようにするため。
 * サイトの持ち主だけが決める項目（SITE_OWNED_KEYS）は、テンプレート一式の側からは採らない。
 * それ以外は、テンプレート制作者が足した項目も含めて通す。
 * どちらの入力も書き換えない。
 * @param {Object} siteConfig サイト固有の設定
 * @param {Object} templateSetConfig テンプレート一式に結びついた設定
 * @returns {Object} 一つに合わせた設定
 */
export function compose(siteConfig, templateSetConfig) {
  const fromSite = siteConfig ?? {}
  const fromTemplateSet = Object.fromEntries(
    Object.entries(templateSetConfig ?? {}).filter(([key]) => !SITE_OWNED_KEYS.includes(key))
  )
  const composed = { ...fromTemplateSet, ...fromSite }
  for (const key of LIST_KEYS) {
    if (key in fromTemplateSet && key in fromSite) {
      composed[key] = concatSiteLast(splitList(fromTemplateSet[key]), splitList(fromSite[key])).join(',')
    }
  }
  if (isHooks(fromTemplateSet.hooks) && isHooks(fromSite.hooks)) {
    composed.hooks = composeHooks(fromSite.hooks, fromTemplateSet.hooks)
  }
  return composed
}
