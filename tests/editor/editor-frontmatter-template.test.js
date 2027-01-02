import { describe, it } from 'node:test'
import assert from 'node:assert'
import { matchTemplate, buildFrontmatterString, loadFrontmatterTemplate } from '../../packages/editor/js/frontmatter_template.js'
import { getTemplates } from '../../packages/editor/server/get_frontmatter_templates.js'
import { createTemplateResolver } from '../../packages/editor/js/templateResolver.js'

// ルートテスト: ツリーが完成するまで green にしない
describe('フロントマターテンプレートローダー は ディレクトリに対応するフロントマターテンプレートをエディタに挿入できる', () => {
  const templates = [
    {
      path_prefix: 'book/',
      fields: { title: '', price: '0', author: '', publisher: '', isbn: '', language: 'ja', in_stock: 'true' }
    }
  ]

  it('book/ ディレクトリの新規ファイルにはフロントマターテンプレートが挿入される', () => {
    const frontmatter = loadFrontmatterTemplate('book/my-book.md', templates)
    assert.ok(frontmatter.includes('price: 0'))
    assert.ok(frontmatter.includes('author: '))
    assert.ok(frontmatter.includes('title: my-book'))
    assert.match(frontmatter, /^---\n/)
    assert.match(frontmatter, /\n---\n?$/)
  })

  it('テンプレートがないディレクトリでは null を返す', () => {
    assert.strictEqual(loadFrontmatterTemplate('post/hello.md', templates), null)
  })

  it('ドットを含むファイル名でも title に正しいベース名が使われる', () => {
    const frontmatter = loadFrontmatterTemplate('book/my.note.v1.md', templates)
    assert.ok(frontmatter.includes('title: my.note.v1'))
  })
})

// ─── テンプレートマッチャー ────────────────────────────────────────

describe('テンプレートマッチャー は ファイルパスにマッチするテンプレート設定を選択できる', () => {
  const bookTemplate = { path_prefix: 'book/', fields: { title: '', price: '0', author: '' } }
  const bookArtTemplate = { path_prefix: 'book/art/', fields: { title: '', medium: '' } }
  const postTemplate = { path_prefix: 'post/', fields: { title: '', tags: '' } }

  describe('ディレクトリプレフィックスが一致する設定を返せる', () => {
    it('book/my-book.md は book/ テンプレートにマッチする', () => {
      const result = matchTemplate('book/my-book.md', [bookTemplate, postTemplate])
      assert.strictEqual(result, bookTemplate)
    })

    it('post/hello.md は post/ テンプレートにマッチする', () => {
      const result = matchTemplate('post/hello.md', [bookTemplate, postTemplate])
      assert.strictEqual(result, postTemplate)
    })
  })

  describe('複数の設定がある場合、より長いプレフィックスを優先できる', () => {
    it('book/art/painting.md は book/art/ テンプレートを book/ より優先する', () => {
      const result = matchTemplate('book/art/painting.md', [bookTemplate, bookArtTemplate])
      assert.strictEqual(result, bookArtTemplate)
    })

    it('book/history.md は book/ テンプレートにマッチする（book/art/ はマッチしない）', () => {
      const result = matchTemplate('book/history.md', [bookTemplate, bookArtTemplate])
      assert.strictEqual(result, bookTemplate)
    })
  })

  describe('マッチする設定がない場合 null を返せる', () => {
    it('tech/article.md はどのテンプレートにもマッチしないとき null を返す', () => {
      const result = matchTemplate('tech/article.md', [bookTemplate, postTemplate])
      assert.strictEqual(result, null)
    })

    it('空のテンプレートリストでは null を返す', () => {
      const result = matchTemplate('book/my-book.md', [])
      assert.strictEqual(result, null)
    })

    it('空のファイルパスでは null を返す', () => {
      const result = matchTemplate('', [bookTemplate])
      assert.strictEqual(result, null)
    })
  })
})

// ─── テンプレートインジェクター ───────────────────────────────────

describe('テンプレートインジェクター は フロントマターテンプレートをフロントマター文字列に変換できる', () => {
  const template = {
    path_prefix: 'book/',
    fields: { title: '', price: '0', author: '', publisher: '', isbn: '', language: 'ja', in_stock: 'true' }
  }

  describe('キーとデフォルト値のペアを `key: value` 形式に変換できる', () => {
    it('各フィールドが key: value 形式の行として現れる', () => {
      const result = buildFrontmatterString(template, 'my-book')
      assert.ok(result.includes('price: 0'), 'price フィールドが含まれる')
      assert.ok(result.includes('author: '), 'author フィールドが含まれる')
      assert.ok(result.includes('language: ja'), 'language フィールドのデフォルト値が使われる')
      assert.ok(result.includes('in_stock: true'), 'in_stock フィールドのデフォルト値が使われる')
    })
  })

  describe('title はファイル名から自動生成できる', () => {
    it('title はベース名（拡張子・ディレクトリなし）になる', () => {
      const result = buildFrontmatterString(template, 'my-book')
      assert.ok(result.includes('title: my-book'), 'title にファイル名が使われる')
    })

    it('fields の title が空でもファイル名で上書きされる', () => {
      const tmpl = { path_prefix: 'book/', fields: { title: 'placeholder', price: '0' } }
      const result = buildFrontmatterString(tmpl, 'actual-title')
      assert.ok(result.includes('title: actual-title'))
      assert.ok(!result.includes('placeholder'))
    })
  })

  describe('`---` で囲んだフロントマター文字列を生成できる', () => {
    it('文字列は --- で始まる', () => {
      const result = buildFrontmatterString(template, 'my-book')
      assert.match(result, /^---\n/)
    })

    it('文字列は --- で終わる', () => {
      const result = buildFrontmatterString(template, 'my-book')
      assert.match(result, /\n---\n?$/)
    })
  })
})

describe('テンプレートインジェクターは、項目ごとにまとめた定義から既定値を取り出して、フロントマターの雛形を作ることができる', () => {
  it('項目ごとにまとめた定義は、その既定値が値として入る', () => {
    const template = { path_prefix: 'book/', fields: { title: '', language: { default: 'ja' }, cover: { type: 'image', default: '/image/no-cover.webp' } } }
    assert.strictEqual(buildFrontmatterString(template, 'my-book'), '---\ntitle: my-book\nlanguage: ja\ncover: /image/no-cover.webp\n---\n')
  })
  it('既定値を書いていない定義は、値が空の項目になる', () => {
    const template = { path_prefix: 'book/', fields: { title: '', images: { type: 'image', multiple: true } } }
    assert.strictEqual(buildFrontmatterString(template, 'my-book'), '---\ntitle: my-book\nimages: \n---\n')
  })
  it('今までの書き方（項目名: 既定値）と混ぜて書いても、書いた順に並ぶ', () => {
    const template = { path_prefix: 'book/', fields: { title: '', price: '0', images: { type: 'image', multiple: true, default: '' }, language: 'ja' } }
    assert.strictEqual(buildFrontmatterString(template, 'b'), '---\ntitle: b\nprice: 0\nimages: \nlanguage: ja\n---\n')
  })
  it('fields を書いていない設定でも、title だけの雛形を作る', () => {
    assert.strictEqual(buildFrontmatterString({ path_prefix: 'memo/' }, 'a'), '---\ntitle: a\n---\n')
  })
  it('title は、項目ごとにまとめた定義で書かれていても、ファイル名から作る', () => {
    const template = { path_prefix: 'book/', fields: { title: { default: 'placeholder' } } }
    assert.strictEqual(buildFrontmatterString(template, 'actual'), '---\ntitle: actual\n---\n')
  })
})

// ─── テンプレートレゾルバー ───────────────────────────────────────

describe('テンプレートレゾルバー は テンプレート設定をサーバーから取得できる', () => {
  describe('ブログ設定から frontmatter_templates を読み取れる', () => {
    it('frontmatter_templates があれば返す', () => {
      const templates = [{ path_prefix: 'book/', fields: { title: '', price: '0' } }]
      assert.deepStrictEqual(getTemplates({ frontmatter_templates: templates }), templates)
    })

    it('frontmatter_templates がなければ空配列を返す', () => {
      assert.deepStrictEqual(getTemplates({}), [])
    })
  })

  describe('取得したテンプレート設定を保持できる', () => {
    it('取得成功後は templates で設定を参照できる', async () => {
      const templates = [{ path_prefix: 'book/', fields: { title: '' } }]
      const fetchFn = async () => ({ ok: true, json: async () => ({ templates }) })
      const resolver = createTemplateResolver(fetchFn)
      assert.deepStrictEqual(resolver.templates, [])
      await resolver.init()
      assert.deepStrictEqual(resolver.templates, templates)
    })

    it('取得に失敗してもテンプレートなしとして動作を続けられる', async () => {
      const resolver = createTemplateResolver(async () => { throw new Error('network down') })
      await resolver.init()
      assert.deepStrictEqual(resolver.templates, [])
    })
  })
})
