import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  controlOf, canRead, toFieldValue, toFileText, completionTargetOf, isListValue, toListValue,
  isKnownFieldType, fieldTypeNames, allowsMultiple, showsImage, acceptsImageDrop,
  showsAsHierarchy, hierarchyToText, textToHierarchy, isTypingHierarchy, matchesTypedHierarchy, choosesFromOptions,
} from '../../packages/editor/js/fieldTypeRegistry.js'

describe('項目の型レジストリは、型の名前から、その型の欄の形を答えることができる', () => {
  it('文字列と画像は文字の欄、数字は数字用の欄、真偽はチェックボックス、日付は日付用の欄', () => {
    assert.deepStrictEqual(
      ['string', 'image', 'number', 'boolean', 'date'].map(controlOf),
      ['text', 'text', 'number', 'checkbox', 'date'],
    )
  })

  it('用意されている型の名前を挙げ、知っている型かどうかを答える', () => {
    assert.deepStrictEqual(fieldTypeNames(), ['string', 'image', 'number', 'boolean', 'date', 'category', 'select'])
    assert.strictEqual(isKnownFieldType('date'), true)
    assert.strictEqual(isKnownFieldType('datee'), false)
    // Object が生まれつき持っている名前を、型として数えない
    assert.strictEqual(isKnownFieldType('toString'), false)
  })

  it('知らない型の名前には、文字列と同じ欄の形を答える', () => {
    assert.strictEqual(controlOf('datee'), 'text')
  })

  it('値を何個も並べられない型は、真偽とカテゴリー', () => {
    assert.deepStrictEqual(fieldTypeNames().filter(name => !allowsMultiple(name)), ['boolean', 'category'])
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
    assert.ok(fieldTypeNames().every(name => canRead(name, '')))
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
  it('数字の型は、サイトを作る側が数字として読めない書き方（01、.5、+3）を、読める書き方に直して書く', () => {
    assert.strictEqual(toFileText('number', '01'), '1')
    assert.strictEqual(toFileText('number', '.5'), '0.5')
    assert.strictEqual(toFileText('number', '-.5'), '-0.5')
    assert.strictEqual(toFileText('number', '+3'), '3')
    assert.strictEqual(toFileText('number', '5.'), '5')
  })
  it('数字の型は、サイトを作る側が数字として読める書き方と、空と、数字でない文字は、打ったとおりに書く', () => {
    assert.strictEqual(toFileText('number', '1.0'), '1.0')
    assert.strictEqual(toFileText('number', '1e5'), '1e5')
    assert.strictEqual(toFileText('number', '-12.50'), '-12.50')
    assert.strictEqual(toFileText('number', ''), '')
    assert.strictEqual(toFileText('number', 'abc'), 'abc')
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

describe('項目の型レジストリは、階層の並びを、階層をつないだ1行の文字にすることができる', () => {
  it('カテゴリーの型は、階層をつないだ1行の欄で出す型である（ほかの型は違う）', () => {
    assert.deepStrictEqual(
      ['category', 'string', 'image', 'number', 'boolean', 'date', 'datee'].map(showsAsHierarchy),
      [true, false, false, false, false, false, false],
    )
  })
  it('階層の並びを、` > ` でつないだ1行の文字にする', () => {
    assert.strictEqual(hierarchyToText('category', ['Book', 'Art', 'Painting']), 'Book > Art > Painting')
    assert.strictEqual(hierarchyToText('category', ['Book']), 'Book')
    assert.strictEqual(hierarchyToText('category', []), '')
  })
  it('階層の名前は、文字か数字。1行につなぐと読み戻せない名前（空の名前、`>` を含む名前）は、階層の値ではないと見分ける', () => {
    assert.deepStrictEqual(
      ['Art', 'Contemporary Art', 2024, '', '  ', 'A > B', null, true].map(value => isListValue('category', value)),
      [true, true, true, false, false, false, false, false],
    )
  })
  it('数字の名前は、文字に直してつなぐ', () => {
    assert.strictEqual(hierarchyToText('category', ['Art', 2024]), 'Art > 2024')
  })
  it('階層をつないだ1行の欄で出さない型では、つなげない（誤って呼ばれたら、その旨を知らせる）', () => {
    assert.throws(() => hierarchyToText('string', ['a', 'b']), /階層をつないだ1行の欄で出す型ではありません/)
    assert.throws(() => textToHierarchy('datee', 'a > b'), /階層をつないだ1行の欄で出す型ではありません/)
  })
  it('カテゴリーの型の欄では、カテゴリーの補完対象が働く', () => {
    assert.strictEqual(completionTargetOf('category'), 'category')
  })
  it('カテゴリーの型は、値を何個も並べる項目にはできない（1つの記事に付くカテゴリーパスは1つ）', () => {
    assert.strictEqual(allowsMultiple('category'), false)
  })
})

describe('項目の型レジストリは、階層をつないだ1行の文字を、階層の並びにすることができる', () => {
  it('`>` で区切って、階層の並びにする（前後の空白は除く）', () => {
    assert.deepStrictEqual(textToHierarchy('category', 'Book > Art > Painting'), ['Book', 'Art', 'Painting'])
    assert.deepStrictEqual(textToHierarchy('category', 'Book>Contemporary Art'), ['Book', 'Contemporary Art'])
  })
  it('打ちかけで名前の無い階層は、並びに入れない', () => {
    assert.deepStrictEqual(textToHierarchy('category', 'Book > '), ['Book'])
    assert.deepStrictEqual(textToHierarchy('category', ' > Art'), ['Art'])
    assert.deepStrictEqual(textToHierarchy('category', ''), [])
  })
  it('つないだ文字を読み戻すと、もとの階層の並びになる', () => {
    const levels = ['Book', 'Art', 'Painting']
    assert.deepStrictEqual(textToHierarchy('category', hierarchyToText('category', levels)), levels)
  })
})

describe('項目の型レジストリは、階層をつないで打っている途中の文字が、階層の並びの先頭から合うかを見分けることができる', () => {
  const levels = ['Book', 'Art', 'Painting']
  it('区切りの記号を打っていれば、階層をつないで打っている途中とみなす', () => {
    assert.strictEqual(isTypingHierarchy('category', 'Book > A'), true)
    assert.strictEqual(isTypingHierarchy('category', 'Book >'), true)
    assert.strictEqual(isTypingHierarchy('category', 'Book A'), false)
  })
  it('打ち終えた階層は名前がそのまま、打ちかけの最後の階層は名前の先頭に合えば、合う（大文字小文字は区別しない）', () => {
    assert.strictEqual(matchesTypedHierarchy('category', 'Book > Art > P', levels), true)
    assert.strictEqual(matchesTypedHierarchy('category', 'book>art>painting', levels), true)
    assert.strictEqual(matchesTypedHierarchy('category', 'Book > ', levels), true)
  })
  it('打ち終えた階層の名前が違う、途中から打っている、並びより深く打っている、のどれも合わない', () => {
    assert.strictEqual(matchesTypedHierarchy('category', 'Book > Ar > P', levels), false)
    assert.strictEqual(matchesTypedHierarchy('category', 'Art > P', levels), false)
    assert.strictEqual(matchesTypedHierarchy('category', 'Book > Art > Painting > Oil', levels), false)
    assert.strictEqual(matchesTypedHierarchy('category', 'Book > Art > P', ['Book', 'Contemporary Art']), false)
  })
  it('数字の名前の階層とも比べられる', () => {
    assert.strictEqual(matchesTypedHierarchy('category', 'Art > 20', ['Art', 2024]), true)
  })
})

describe('項目の型レジストリは、選択の型の欄の形（選択肢から選ぶ欄）を答えることができる', () => {
  it('選択の型は、用意されている型で、選択肢から選ぶ欄になる', () => {
    assert.strictEqual(isKnownFieldType('select'), true)
    assert.strictEqual(controlOf('select'), 'select')
  })
  it('選択の型だけが、値を選択肢から選ぶ型', () => {
    assert.strictEqual(choosesFromOptions('select'), true)
    assert.deepStrictEqual(['string', 'image', 'number', 'boolean', 'date', 'category', 'datee'].map(choosesFromOptions), Array(7).fill(false))
  })
  it('並んでいる値は、文字でも数字でも、この型の値として読む', () => {
    assert.deepStrictEqual(['a', 1, true, null].map(value => isListValue('select', value)), [true, true, false, false])
  })
  it('選んだ値は、そのままの文字でファイルに書く', () => {
    assert.strictEqual(toFileText('select', 'index.html'), 'index.html')
  })
  it('選択の型の欄では補完は働かず、値を何個も並べられる', () => {
    assert.strictEqual(completionTargetOf('select'), null)
    assert.strictEqual(allowsMultiple('select'), true)
  })
})
