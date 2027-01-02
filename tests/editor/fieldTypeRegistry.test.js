import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  controlOf, canRead, toFieldValue, toFileText, completionTargetOf, isListValue, toListValue,
  isKnownFieldType, fieldTypeNames, allowsMultiple, showsImage, acceptsImageDrop,
} from '../../packages/editor/js/fieldTypeRegistry.js'

describe('項目の型レジストリは、型の名前から、その型の欄の形を答えることができる', () => {
  it('文字列と画像は文字の欄、数字は数字用の欄、真偽はチェックボックス、日付は日付用の欄', () => {
    assert.deepStrictEqual(
      ['string', 'image', 'number', 'boolean', 'date'].map(controlOf),
      ['text', 'text', 'number', 'checkbox', 'date'],
    )
  })

  it('用意されている型の名前を挙げ、知っている型かどうかを答える', () => {
    assert.deepStrictEqual(fieldTypeNames(), ['string', 'image', 'number', 'boolean', 'date'])
    assert.strictEqual(isKnownFieldType('date'), true)
    assert.strictEqual(isKnownFieldType('datee'), false)
    // Object が生まれつき持っている名前を、型として数えない
    assert.strictEqual(isKnownFieldType('toString'), false)
  })

  it('知らない型の名前には、文字列と同じ欄の形を答える', () => {
    assert.strictEqual(controlOf('datee'), 'text')
  })

  it('値を何個も並べられない型は、真偽だけ', () => {
    assert.deepStrictEqual(fieldTypeNames().filter(name => !allowsMultiple(name)), ['boolean'])
  })

  it('画像の見た目を添える型は、画像だけ', () => {
    assert.deepStrictEqual(fieldTypeNames().filter(showsImage), ['image'])
  })
  it('手元の画像のドロップを受けるのは、画像の型の欄だけ', () => {
    assert.deepStrictEqual(fieldTypeNames().filter(acceptsImageDrop), ['image'])
  })
})

describe('項目の型レジストリは、ファイルに書いてある文字が、その型の値として読めるかを見分けることができる', () => {
  it('文字列と画像は、何が書いてあっても読める', () => {
    assert.strictEqual(canRead('string', '"引用符つき"'), true)
    assert.strictEqual(canRead('image', '[1, 2]'), true)
  })

  it('数字は、数字だけが書いてあれば読める', () => {
    assert.strictEqual(canRead('number', '2020'), true)
    assert.strictEqual(canRead('number', '-1.5'), true)
    assert.strictEqual(canRead('number', '二千'), false)
    assert.strictEqual(canRead('number', '"2020"'), false)
    // 数字用の欄で打てる書き方（指数）は、読める
    assert.strictEqual(canRead('number', '1e3'), true)
    assert.strictEqual(canRead('number', '1e'), false)
  })

  it('真偽は、true か false が書いてあれば読める', () => {
    assert.strictEqual(canRead('boolean', 'true'), true)
    assert.strictEqual(canRead('boolean', 'false'), true)
    assert.strictEqual(canRead('boolean', 'yes'), false)
    assert.strictEqual(canRead('boolean', '"true"'), false)
  })

  it('日付は、年-月-日の形で、実在する日が書いてあれば読める', () => {
    assert.strictEqual(canRead('date', '2024-01-15'), true)
    assert.strictEqual(canRead('date', '2024/03/18 00:00'), false)
    assert.strictEqual(canRead('date', '2024-01-15 10:00'), false)
    assert.strictEqual(canRead('date', '2024-02-31'), false)
  })

  it('どの型でも、何も書いていない値は読める', () => {
    assert.deepStrictEqual(fieldTypeNames().map(name => canRead(name, '')), [true, true, true, true, true])
  })
})

describe('項目の型レジストリは、ファイルに書いてある文字を、その型の欄の値にすることができる', () => {
  it('文字列と画像は、書いてあるとおりの文字', () => {
    assert.strictEqual(toFieldValue('string', '"引用符つき"'), '"引用符つき"')
    assert.strictEqual(toFieldValue('image', '/image/a.png'), '/image/a.png')
  })

  it('数字と日付は、書いてある文字', () => {
    assert.strictEqual(toFieldValue('number', '2020'), '2020')
    assert.strictEqual(toFieldValue('date', '2024-01-15'), '2024-01-15')
  })

  it('真偽は、true ならチェックあり、false と空はチェックなし', () => {
    assert.strictEqual(toFieldValue('boolean', 'true'), true)
    assert.strictEqual(toFieldValue('boolean', 'false'), false)
    assert.strictEqual(toFieldValue('boolean', ''), false)
  })
})

describe('項目の型レジストリは、欄の値を、ファイルに書く文字にすることができる', () => {
  it('文字列・画像・数字・日付は、欄に入っている文字のまま', () => {
    assert.strictEqual(toFileText('string', '"引用符つき"'), '"引用符つき"')
    assert.strictEqual(toFileText('image', '/image/a.png'), '/image/a.png')
    assert.strictEqual(toFileText('number', '2021'), '2021')
    assert.strictEqual(toFileText('date', '2024-02-01'), '2024-02-01')
  })

  it('真偽は、チェックありなら true、チェックなしなら false', () => {
    assert.strictEqual(toFileText('boolean', true), 'true')
    assert.strictEqual(toFileText('boolean', false), 'false')
  })
})

describe('項目の型レジストリは、並んでいる値が、その型の値かを見分けることができる', () => {
  it('数字の型の並びには数字が、ほかの型の並びには文字が並ぶ', () => {
    assert.strictEqual(isListValue('number', 2020), true)
    assert.strictEqual(isListValue('number', '2020'), false)
    assert.strictEqual(isListValue('string', '絵画'), true)
    assert.strictEqual(isListValue('string', 2020), false)
    assert.strictEqual(isListValue('image', '/image/a.webp'), true)
    assert.strictEqual(isListValue('date', '2024-01-15'), true)
  })
})

describe('項目の型レジストリは、足す欄の文字を、その型の並びの値にすることができる', () => {
  it('数字の型では数字に、ほかの型では打った文字のままにする', () => {
    assert.strictEqual(toListValue('number', '2020'), 2020)
    assert.strictEqual(toListValue('number', '1.5'), 1.5)
    assert.strictEqual(toListValue('string', '2020'), '2020')
    assert.strictEqual(toListValue('date', '2024-01-15'), '2024-01-15')
  })
})

describe('項目の型レジストリは、その型の欄で働く補完対象を答えることができる', () => {
  it('画像の型の欄では、画像の補完対象が働く', () => {
    assert.strictEqual(completionTargetOf('image'), 'image')
  })

  it('ほかの型と、知らない型の欄では、補完対象は働かない', () => {
    assert.deepStrictEqual(
      ['string', 'number', 'boolean', 'date', 'datee'].map(completionTargetOf),
      [null, null, null, null, null],
    )
  })
})
