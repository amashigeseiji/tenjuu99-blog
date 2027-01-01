import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import nodePath from 'node:path'
import { read, overlay, LOCAL_OVERRIDE_FILE } from '../../lib/siteConfigReader.js'
import { compose } from '../../lib/configComposer.js'

describe('サイト固有の設定は、共有される設定に手元の上書きを重ねて読める', () => {
  /** @type {string} */
  let contentRoot

  /**
   * コンテンツルートに共有される設定（blog.json）を書く。
   * @param {Object|string} content 設定（文字列ならそのまま書く）
   */
  const writeShared = content => {
    writeFileSync(
      nodePath.join(contentRoot, 'blog.json'),
      typeof content === 'string' ? content : JSON.stringify(content),
    )
  }

  /**
   * コンテンツルートに手元の上書きを書く。
   * @param {Object|string} content 上書き（文字列ならそのまま書く）
   */
  const writeLocal = content => {
    const file = nodePath.join(contentRoot, LOCAL_OVERRIDE_FILE)
    mkdirSync(nodePath.dirname(file), { recursive: true })
    writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content))
  }

  beforeEach(() => {
    contentRoot = mkdtempSync(nodePath.join(tmpdir(), 'site-config-'))
  })

  afterEach(() => {
    rmSync(contentRoot, { recursive: true, force: true })
  })

  it('手元の上書きは .blog/local.json に置く', () => {
    assert.strictEqual(LOCAL_OVERRIDE_FILE, nodePath.join('.blog', 'local.json'))
  })

  it('手元の上書きが無ければ、共有される設定がそのままサイト固有の設定になる', () => {
    writeShared({ site_name: 'my site', packages: 'category' })
    const { siteConfig, overriddenKeys } = read(contentRoot)
    assert.deepStrictEqual(siteConfig, { site_name: 'my site', packages: 'category' })
    assert.deepStrictEqual(overriddenKeys, [])
  })

  it('手元の上書きに書いた項目は共有される設定の同じ項目を置き換え、書いていない項目はそのまま残る', () => {
    writeShared({ site_name: 'my site', url_base: 'https://example.test', packages: 'category' })
    writeLocal({ url_base: 'http://localhost:8000', editor_enable: true })
    const { siteConfig, overriddenKeys } = read(contentRoot)
    assert.deepStrictEqual(siteConfig, {
      site_name: 'my site',
      url_base: 'http://localhost:8000',
      packages: 'category',
      editor_enable: true,
    })
    assert.deepStrictEqual(overriddenKeys, ['url_base', 'editor_enable'])
  })

  it('テンプレートの指定は混ざらずに丸ごと置き換わる（github の指定に path を重ねても、置き場は一つ）', () => {
    writeShared({ template_source: { github: { owner: 'someone', repo: 'template' } } })
    writeLocal({ template_source: { path: '../template' } })
    const { siteConfig } = read(contentRoot)
    assert.deepStrictEqual(siteConfig.template_source, { path: '../template' })
  })

  it('一覧の項目も、共有される設定の値を足し合わせずに置き換える', () => {
    writeShared({ packages: 'category,turbolink', hooks: { afterIndexing: 'a.js' } })
    writeLocal({ packages: 'turbolink', hooks: { afterIndexing: 'b.js' } })
    const { siteConfig } = read(contentRoot)
    assert.strictEqual(siteConfig.packages, 'turbolink')
    assert.deepStrictEqual(siteConfig.hooks, { afterIndexing: 'b.js' })
  })

  it('重ねた結果をテンプレート一式の設定と合わせると、テンプレート一式の側の一覧の値は残る', () => {
    writeShared({ packages: 'category' })
    writeLocal({ packages: 'turbolink' })
    const { siteConfig } = read(contentRoot)
    assert.strictEqual(compose(siteConfig, { packages: 'breadcrumbs' }).packages, 'breadcrumbs,turbolink')
  })

  it('共有される設定が無くても、手元の上書きだけで読める', () => {
    writeLocal({ site_name: 'local only' })
    const { siteConfig, overriddenKeys } = read(contentRoot)
    assert.deepStrictEqual(siteConfig, { site_name: 'local only' })
    assert.deepStrictEqual(overriddenKeys, ['site_name'])
  })

  it('共有される設定が読めないときは、従来どおり空の設定として進む', () => {
    writeShared('{ broken')
    const { siteConfig } = read(contentRoot, { log: () => {} })
    assert.deepStrictEqual(siteConfig, {})
  })

  it('手元の上書きが JSON として読めないときは誤りになる（上書きなしとしては扱わない）', () => {
    writeShared({ site_name: 'my site' })
    writeLocal('{ broken')
    assert.throws(() => read(contentRoot), /\.blog\/local\.json/)
  })

  it('手元の上書きがオブジェクトでないときは誤りになる', () => {
    writeShared({ site_name: 'my site' })
    writeLocal('["template_source"]')
    assert.throws(() => read(contentRoot), /\.blog\/local\.json/)
  })

  it('.blog がディレクトリでないときは誤りになる（上書きなしとしては扱わない）', () => {
    writeShared({ site_name: 'my site' })
    writeFileSync(nodePath.join(contentRoot, '.blog'), 'not a directory')
    assert.throws(() => read(contentRoot), /\.blog\/local\.json/)
  })

  it('手元の上書きがファイルでないときは誤りになる', () => {
    writeShared({ site_name: 'my site' })
    mkdirSync(nodePath.join(contentRoot, LOCAL_OVERRIDE_FILE), { recursive: true })
    assert.throws(() => read(contentRoot), /\.blog\/local\.json/)
  })

  it('手元の上書きを読む権限が無いときは誤りになる', { skip: process.getuid?.() === 0 || process.platform === 'win32' }, () => {
    writeShared({ site_name: 'my site' })
    writeLocal({ site_name: 'local' })
    chmodSync(nodePath.join(contentRoot, LOCAL_OVERRIDE_FILE), 0o000)
    assert.throws(() => read(contentRoot), /\.blog\/local\.json/)
  })

  it('重ね合わせは、どちらの入力も書き換えない', () => {
    const shared = { site_name: 'my site' }
    const local = { site_name: 'local' }
    assert.deepStrictEqual(overlay(shared, local), { site_name: 'local' })
    assert.deepStrictEqual(shared, { site_name: 'my site' })
    assert.deepStrictEqual(local, { site_name: 'local' })
  })
})
