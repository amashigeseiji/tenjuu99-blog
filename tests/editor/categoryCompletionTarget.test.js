import { describe, it } from 'node:test'
import assert from 'node:assert'
import { createCategoryCompletionTarget } from '../../packages/editor/js/categoryCompletionTarget.js'

const paths = [['Book'], ['Book', 'Art'], ['Book', 'Art', 'Painting'], ['Book', 'Contemporary Art']]
const labelsOf = (candidates) => candidates.map(candidate => candidate.label)

describe('カテゴリー補完対象は、打った文字に合うカテゴリーパスを、階層をつないだ1行の補完候補として挙げることができる', () => {
  const setup = () => createCategoryCompletionTarget({ articlePath: () => 'book/a.md', load: async () => paths })
  it('カテゴリーパスを、階層をつないだ1行として挙げる', async () => {
    assert.deepStrictEqual(labelsOf(await setup().candidates('b')), ['Book', 'Book > Art', 'Book > Art > Painting', 'Book > Contemporary Art'])
  })
  it('途中の階層の語でも絞り込める（大文字小文字は区別しない）', async () => {
    assert.deepStrictEqual(labelsOf(await setup().candidates('pain')), ['Book > Art > Painting'])
    assert.deepStrictEqual(labelsOf(await setup().candidates('art')), ['Book > Art', 'Book > Art > Painting', 'Book > Contemporary Art'])
    assert.deepStrictEqual(await setup().candidates('無い名前'), [])
  })
  it('階層をつないで打っている途中でも絞り込める', async () => {
    assert.deepStrictEqual(labelsOf(await setup().candidates('Book > Art > P')), ['Book > Art > Painting'])
    assert.deepStrictEqual(labelsOf(await setup().candidates('Book > Con')), ['Book > Contemporary Art'])
  })
  it('区切りの記号を打ったところでは、その階層の下のカテゴリーパスを挙げる', async () => {
    assert.deepStrictEqual(labelsOf(await setup().candidates('Book > ')), ['Book > Art', 'Book > Art > Painting', 'Book > Contemporary Art'])
  })
  it('1行につなぐと読み戻せない名前（`>` を含む名前、空の名前）をもつカテゴリーパスは挙げない', async () => {
    const target = createCategoryCompletionTarget({
      articlePath: () => 'book/a.md',
      load: async () => [['A > B', 'C'], ['A', ''], ['A', 'B', 'C']],
    })
    assert.deepStrictEqual(labelsOf(await target.candidates('a')), ['A > B > C'])
    const [candidate] = await target.candidates('a')
    assert.strictEqual(target.fieldValue(candidate), 'A > B > C')
  })
  it('欄の中身と同じカテゴリーパスは挙げない（選び終えた値に、同じ候補を出しなおさない）', async () => {
    assert.deepStrictEqual(labelsOf(await setup().candidates('Book > Art')), ['Book > Art > Painting'])
    assert.deepStrictEqual(await setup().candidates('Book > Art > Painting'), [])
  })
})

describe('カテゴリー補完対象は、選ばれた補完候補から、欄に入れる文字を答えることができる', () => {
  it('階層をつないだ1行の文字を、そのまま欄に入れる', async () => {
    const target = createCategoryCompletionTarget({ articlePath: () => 'book/a.md', load: async () => paths })
    const [candidate] = await target.candidates('pain')
    assert.strictEqual(target.fieldValue(candidate), 'Book > Art > Painting')
  })
})

describe('カテゴリー補完対象は、開いている記事のパスを添えて、補完候補を取り寄せることができる', () => {
  it('取り寄せるときに、いま開いている記事のパスを渡す', async () => {
    const asked = []
    let articlePath = 'book/a.md'
    const target = createCategoryCompletionTarget({
      articlePath: () => articlePath,
      load: async (path) => { asked.push(path); return path.startsWith('book/') ? paths : [['Tech', 'Frontend']] },
    })
    assert.deepStrictEqual(labelsOf(await target.candidates('front')), [])
    articlePath = 'tech/b.md'
    assert.deepStrictEqual(labelsOf(await target.candidates('front')), ['Tech > Frontend'])
    assert.deepStrictEqual(asked, ['book/a.md', 'tech/b.md'])
  })
  it('同じ記事では、打鍵のたびに取り寄せなおさず、時間が経てば取り寄せなおす', async () => {
    let loads = 0
    let time = 0
    const target = createCategoryCompletionTarget({
      articlePath: () => 'book/a.md', load: async () => { loads++; return paths }, ttl: 1000, now: () => time,
    })
    await target.candidates('b')
    await target.candidates('bo')
    assert.strictEqual(loads, 1)
    time = 2000
    await target.candidates('boo')
    assert.strictEqual(loads, 2)
  })
  it('既定では、カテゴリー候補エンドポイントに、記事のパスを添えて尋ねる', async (t) => {
    const urls = []
    t.mock.method(globalThis, 'fetch', async (url) => {
      urls.push(url)
      return { ok: true, json: async () => ({ categories: paths }) }
    })
    const target = createCategoryCompletionTarget({ articlePath: () => 'book/新しい 本.md' })
    assert.deepStrictEqual(labelsOf(await target.candidates('pain')), ['Book > Art > Painting'])
    assert.deepStrictEqual(urls, [`/get_category_candidates?path=${encodeURIComponent('book/新しい 本.md')}`])
  })
})
