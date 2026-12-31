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

  it('カンマ区切りの一覧の項目が両方にあるときは、テンプレート一式の側を先にして足し合わせる', () => {
    const composed = compose(
      { helper: 'mine.js', packages: 'category', distribute_raw: 'pdf' },
      { helper: 'index.js', packages: 'turbolinks', distribute_raw: 'image,font' },
    )
    assert.strictEqual(composed.helper, 'index.js,mine.js')
    assert.strictEqual(composed.packages, 'turbolinks,category')
    assert.strictEqual(composed.distribute_raw, 'image,font,pdf')
  })

  it('一覧を足し合わせるとき、両方にある値は一度だけ、サイト固有の側の位置で残り、空の値や前後の空白は落ちる', () => {
    const composed = compose(
      { helper: ' index.js , mine.js', packages: '' },
      { helper: 'index.js,tool.js,', packages: 'turbolinks' },
    )
    assert.strictEqual(composed.helper, 'tool.js,index.js,mine.js')
    assert.strictEqual(composed.packages, 'turbolinks')
  })

  it('サイト固有の側が書いた並び順は、テンプレート一式の側の並び順に崩されない', () => {
    const composed = compose({ packages: 'a', helper: 'b.js,a.js' }, { packages: 'a,b', helper: 'a.js,b.js,c.js' })
    assert.strictEqual(composed.packages, 'b,a', '後に並んだパッケージが優先なので、サイト固有の側が挙げた a が b より後に残る')
    assert.strictEqual(composed.helper, 'c.js,b.js,a.js')
  })

  it('一覧の項目が片方にしか無いときは、その値がそのまま残る', () => {
    assert.strictEqual(compose({ helper: 'mine.js' }, {}).helper, 'mine.js')
    assert.strictEqual(compose({}, { packages: 'turbolinks' }).packages, 'turbolinks')
    assert.strictEqual(compose({}, {}).distribute_raw, undefined)
  })

  it('フックが両方にあるときは、フックの種類ごとにテンプレート一式の側を先にして足し合わせる', () => {
    const composed = compose(
      { hooks: { afterIndexing: ['mine.js', 'category.js'], beforeRender: 'site.js', afterBuild: 'report.js' } },
      { hooks: { afterIndexing: 'category.js', afterBuild: ['notify.js'] } },
    )
    assert.deepStrictEqual(composed.hooks, {
      afterIndexing: ['mine.js', 'category.js'],
      afterBuild: ['notify.js', 'report.js'],
      beforeRender: ['site.js'],
    })
  })

  it('フックを足し合わせるとき、空のファイル名や前後の空白は落ちる', () => {
    const composed = compose(
      { hooks: { afterIndexing: '', afterBuild: [' report.js ', ''] } },
      { hooks: { afterIndexing: 'category.js', afterBuild: [] } },
    )
    assert.deepStrictEqual(composed.hooks, { afterIndexing: ['category.js'], afterBuild: ['report.js'] })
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
