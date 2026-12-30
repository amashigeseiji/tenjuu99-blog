import { describe, it } from 'node:test'
import assert from 'node:assert'
import { compose } from '../../lib/configComposer.js'

describe('設定合成器は、サイト固有の設定とテンプレート一式の設定を、一つの設定に合わせられる', () => {
  it('サイト固有の項目とテンプレートに結びついた項目が、一つの設定に並ぶ', () => {
    const composed = compose(
      { site_name: 'my site', url_base: 'https://example.test' },
      { helper: 'tool.js', hooks: { afterIndexing: ['category.js'] }, packages: 'category' },
    )
    assert.deepStrictEqual(composed, {
      site_name: 'my site',
      url_base: 'https://example.test',
      helper: 'tool.js',
      hooks: { afterIndexing: ['category.js'] },
      packages: 'category',
    })
  })

  it('同じ項目が両方にあるときは、サイト固有の設定が残る', () => {
    const composed = compose({ site_name: 'my site' }, { site_name: 'template sample', helper: 'tool.js' })
    assert.strictEqual(composed.site_name, 'my site')
    assert.strictEqual(composed.helper, 'tool.js')
  })

  it('テンプレート一式の側に書かれたテンプレートの指定は採らない', () => {
    const composed = compose({ template_source: { path: '../look' } }, { template_source: { path: '/elsewhere' } })
    assert.deepStrictEqual(composed.template_source, { path: '../look' })
    assert.strictEqual(compose({}, { template_source: { path: '/elsewhere' } }).template_source, undefined)
  })

  it('サイトの持ち主だけが決める項目は、テンプレート一式の側に書かれていても採らない', () => {
    const fromSet = {
      publish: { means: 'github', github: { owner: 'maker', repo: 'elsewhere' } },
      src_dir: 'maker-src',
      dist_dir: 'maker-dist',
      helper: 'tool.js',
      accent_color: 'blue',
    }
    const composed = compose({ site_name: 'my site' }, fromSet)
    assert.strictEqual(composed.publish, undefined)
    assert.strictEqual(composed.src_dir, undefined)
    assert.strictEqual(composed.dist_dir, undefined)
    assert.strictEqual(composed.helper, 'tool.js')
    assert.strictEqual(composed.accent_color, 'blue', 'テンプレート制作者が足した項目は通る')

    const sitePublish = { means: 'git' }
    assert.deepStrictEqual(compose({ publish: sitePublish, src_dir: 'src' }, fromSet).publish, sitePublish)
    assert.strictEqual(compose({ publish: sitePublish, src_dir: 'src' }, fromSet).src_dir, 'src')
  })

  it('合わせても、もとの二つの設定は変わらない', () => {
    const site = { site_name: 'my site' }
    const set = { helper: 'tool.js' }
    compose(site, set)
    assert.deepStrictEqual(site, { site_name: 'my site' })
    assert.deepStrictEqual(set, { helper: 'tool.js' })
  })
})
