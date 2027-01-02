import { describe, it } from 'node:test'
import assert from 'node:assert'
import { createValueListEditor } from '../../packages/editor/js/valueListEditor.js'
import { createFakeTextarea } from './fixtures/fakeTextarea.js'

const setup = (values = ['/image/a.webp', '/image/b.webp', '/image/c.webp']) => {
  const addInput = createFakeTextarea('')
  const list = createValueListEditor({ values, addInput })
  const changes = []
  list.onChange((next) => changes.push(next))
  return { list, addInput, changes }
}

describe('値の並び編集器は、並びの末尾に値を足すことができる', () => {
  it('足した値が、並びの最後に入る', () => {
    const { list, changes } = setup(['/image/a.webp'])
    list.add('/image/b.webp')
    assert.deepStrictEqual(list.values(), ['/image/a.webp', '/image/b.webp'])
    assert.deepStrictEqual(changes, [['/image/a.webp', '/image/b.webp']])
  })
  it('足す欄に打った値を足すと、足す欄は空に戻る', () => {
    const { list, addInput } = setup([])
    addInput.value = '  タグ  '
    list.commit()
    assert.deepStrictEqual(list.values(), ['タグ'])
    assert.strictEqual(addInput.value, '')
  })
  it('足す欄が空なら、何も足さない', () => {
    const { list, addInput, changes } = setup(['a'])
    addInput.value = '   '
    list.commit()
    assert.deepStrictEqual(list.values(), ['a'])
    assert.deepStrictEqual(changes, [])
  })
  it('渡した並びそのものは書き換えない', () => {
    const original = ['a']
    const { list } = setup(original)
    list.add('b')
    assert.deepStrictEqual(original, ['a'])
  })
})

describe('値の並び編集器は、並びから値を外すことができる', () => {
  it('指した値だけが並びから無くなる', () => {
    const { list, changes } = setup()
    list.remove(1)
    assert.deepStrictEqual(list.values(), ['/image/a.webp', '/image/c.webp'])
    assert.strictEqual(changes.length, 1)
  })
  it('同じ値が2つあっても、指したほうだけを外す', () => {
    const { list } = setup(['a', 'b', 'a'])
    list.remove(2)
    assert.deepStrictEqual(list.values(), ['a', 'b'])
  })
  it('並びに無い位置を指しても、何も変わらない', () => {
    const { list, changes } = setup()
    list.remove(3)
    assert.strictEqual(list.values().length, 3)
    assert.deepStrictEqual(changes, [])
  })
})

describe('値の並び編集器は、並びの中で値の順番を入れ替えることができる', () => {
  it('前へ動かすと、ひとつ前の値と入れ替わる', () => {
    const { list } = setup()
    list.move(2, -1)
    assert.deepStrictEqual(list.values(), ['/image/a.webp', '/image/c.webp', '/image/b.webp'])
  })
  it('後ろへ動かすと、ひとつ後ろの値と入れ替わる', () => {
    const { list } = setup()
    list.move(0, 1)
    assert.deepStrictEqual(list.values(), ['/image/b.webp', '/image/a.webp', '/image/c.webp'])
  })
  it('先頭を前へ、末尾を後ろへは動かせず、何も変わらない', () => {
    const { list, changes } = setup()
    list.move(0, -1)
    list.move(2, 1)
    assert.deepStrictEqual(list.values(), ['/image/a.webp', '/image/b.webp', '/image/c.webp'])
    assert.deepStrictEqual(changes, [])
  })
})

describe('値の並び編集器は、足す欄で補完候補が選ばれたとき、その値を並びに足すことができる', () => {
  it('補完で足す欄に入った値が並びの最後に足され、足す欄は次の値を打てるよう空に戻る', () => {
    const { list, addInput, changes } = setup(['/image/a.webp'])
    // 補完コントローラーが、選ばれた候補の値を足す欄に入れたところ
    addInput.value = '/image/book/cover.webp'
    list.commit()
    assert.deepStrictEqual(list.values(), ['/image/a.webp', '/image/book/cover.webp'])
    assert.strictEqual(addInput.value, '')
    assert.strictEqual(changes.length, 1)
  })
})
