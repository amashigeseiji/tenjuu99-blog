/**
 * コンテンツルートが、どの置き場のテンプレート一式を使うかの指定。
 * 置き場は GitHub のリポジトリか、手元のファイルシステム上の場所のどちらか。
 * @vocab テンプレートの指定
 * @typedef {{ means: 'github', github: { owner: string, repo: string, branch?: string, api_base?: string } }
 *   | { means: 'local', path: string }} TemplateDesignation
 */

/**
 * @vocab テンプレート指定読み取り器
 * @test tests/ssg-core/templateDesignationReader.test.js
 * サイト固有の設定の `template_source` からテンプレートの指定を読み取る。
 * 指定が無ければ null（これまでどおり、原稿と同じ場所のテンプレートを使う）。
 * 指定はあるが置き場を特定できないときは、黙って「指定なし」にせず誤りにする。
 * @param {Object} siteConfig サイト固有の設定
 * 設定の `template`（ページの既定のテンプレート名）とは別の項目。
 * @returns {TemplateDesignation|null} テンプレートの指定。指定が無ければ null
 */
export function read(siteConfig) {
  const template = siteConfig?.template_source
  if (template === undefined || template === null) return null
  if (typeof template === 'object' && template.github && template.path) {
    throw new Error('テンプレートの指定（template_source）に置き場が二つ書かれています。github か path のどちらか一つにしてください')
  }
  if (typeof template === 'object' && template.github) {
    const { owner, repo, branch, api_base } = template.github
    if (!owner || !repo) {
      throw new Error('テンプレートの指定（template_source.github）には owner と repo が必要です')
    }
    return {
      means: 'github',
      github: { owner, repo, ...(branch ? { branch } : {}), ...(api_base ? { api_base } : {}) },
    }
  }
  if (typeof template === 'object' && typeof template.path === 'string' && template.path !== '') {
    return { means: 'local', path: template.path }
  }
  throw new Error('テンプレートの指定（template_source）から置き場を特定できません。template_source.github（owner・repo）か template_source.path を書いてください')
}
