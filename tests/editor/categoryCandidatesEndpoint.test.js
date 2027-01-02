import { describe, it } from 'node:test'
import assert from 'node:assert'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import nodePath from 'node:path'
import { collectCategoryCandidates, get, path } from '../../packages/editor/server/get_category_candidates.js'

/** 記事を置いた一時的な置き場所を作る */
const makePageDir = (t, files) => {
  const dir = mkdtempSync(nodePath.join(tmpdir(), 'category-candidates-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(nodePath.dirname(nodePath.join(dir, name)), { recursive: true })
    writeFileSync(nodePath.join(dir, name), content)
  }
  return dir
}
const article = (category) => `---\ntitle: 記事\ncategory: ${category}\n---\n本文`
/** 本と技術の、2つのカテゴリーシステムをもつ設定 */
const config = { categories: [{ name: 'books', path_filter: 'book/' }, { name: 'tech', path_filter: 'tech/' }] }
const files = {
  'book/monet.md': article('["Book", "Art", "Painting"]'),
  'book/hokusai.md': '---\ncategory:\n  - Book\n  - Art\n  - Printmaking\n---\n',
  'book/plain.md': '---\ntitle: カテゴリーなし\n---\n',
  'tech/react.md': article('["Tech", "Frontend"]'),
  'about.md': article('["Misc"]'),
}

describe('カテゴリー候補エンドポイントは、記事のパスから、その記事が属するカテゴリーシステムで使われているカテゴリーパスを挙げることができる', () => {
  it('同じカテゴリーシステムの記事に付いているカテゴリーパスを、途中の階層も含めて挙げる', (t) => {
    assert.deepStrictEqual(collectCategoryCandidates(makePageDir(t, files), 'book/new.md', config), [
      ['Book'],
      ['Book', 'Art'],
      ['Book', 'Art', 'Painting'],
      ['Book', 'Art', 'Printmaking'],
    ])
  })
  it('別のカテゴリーシステムのカテゴリーパスは挙げない', (t) => {
    assert.deepStrictEqual(collectCategoryCandidates(makePageDir(t, files), 'tech/new.md', config), [
      ['Tech'],
      ['Tech', 'Frontend'],
    ])
  })
  it('カテゴリー名として使えない要素は、サイトを作る側と同じ整え方で除く', (t) => {
    const dir = makePageDir(t, { 'book/a.md': article('["Art", "", 2024]'), 'book/b.md': article('[""]') })
    assert.deepStrictEqual(collectCategoryCandidates(dir, 'book/new.md', config), [['Art'], ['Art', '2024']])
  })
  it('`category`（単数）の設定だけのサイトでは、全記事を1つのカテゴリーシステムとして扱う', (t) => {
    const candidates = collectCategoryCandidates(makePageDir(t, files), 'about.md', { category: { template: 'category.html' } })
    assert.deepStrictEqual(candidates.map(levels => levels[0]).filter((name, i, all) => all.indexOf(name) === i), ['Book', 'Misc', 'Tech'])
  })
  it('/get_category_candidates は categories を持つJSONを応答する', async () => {
    assert.strictEqual(path, '/get_category_candidates')
    const res = { writeHead(status) { res.statusCode = status }, end(str) { res.body = JSON.parse(str) } }
    assert.strictEqual(await get({ url: `${path}?path=${encodeURIComponent('book/a.md')}` }, res), true)
    assert.strictEqual(res.statusCode, 200)
    assert.ok(Array.isArray(res.body.categories))
  })
})

describe('カテゴリー候補エンドポイントは、いま手元にある記事を読んで、付けたばかりのカテゴリーも挙げることができる', () => {
  it('付けたばかりのカテゴリーも、増えたばかりの記事のカテゴリーも挙がる', (t) => {
    const dir = makePageDir(t, { 'book/a.md': article('["Book", "Art"]') })
    assert.deepStrictEqual(collectCategoryCandidates(dir, 'book/new.md', config), [['Book'], ['Book', 'Art']])
    writeFileSync(nodePath.join(dir, 'book/a.md'), article('["Book", "Craft"]'))
    writeFileSync(nodePath.join(dir, 'book/b.md'), article('["Zine"]'))
    assert.deepStrictEqual(collectCategoryCandidates(dir, 'book/new.md', config), [['Book'], ['Book', 'Craft'], ['Zine']])
  })
  it('一覧に出さない記事（index: false）や、サイトに出さない記事に付けたカテゴリーも挙げる', (t) => {
    const dir = makePageDir(t, {
      'book/draft.md': '---\ncategory: ["Draft"]\nindex: false\n---\n',
      'book/hidden.md': '---\ncategory: ["Hidden"]\ndistribute: false\n---\n',
    })
    assert.deepStrictEqual(collectCategoryCandidates(dir, 'book/new.md', config), [['Draft'], ['Hidden']])
  })
})

describe('カテゴリー候補エンドポイントは、どのカテゴリーシステムにも属さない記事に、候補なしと答えることができる', () => {
  it('どのカテゴリーシステムの範囲にも入らない記事には、空の一覧を答える', (t) => {
    assert.deepStrictEqual(collectCategoryCandidates(makePageDir(t, files), 'about.md', config), [])
  })
  it('カテゴリーの設定が無いサイトでは、空の一覧を答える', (t) => {
    assert.deepStrictEqual(collectCategoryCandidates(makePageDir(t, files), 'book/new.md', {}), [])
  })
  it('記事のパスが渡されなければ、空の一覧を答える', (t) => {
    assert.deepStrictEqual(collectCategoryCandidates(makePageDir(t, files), '', config), [])
  })
})
