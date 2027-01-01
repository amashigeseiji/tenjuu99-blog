import { describe, it } from 'node:test'
import assert from 'node:assert'
import { resolveListContinuation } from '../../packages/editor/js/listContinuationResolver.js'

/** 本文の末尾で改行したときの書き換え */
const atEnd = (text) => resolveListContinuation(text, text.length)

describe('リスト継続判定器 は 改行された行から、次の行に用意する行頭記号を決めることができる', () => {
  it('箇条書きの行では、同じ行頭記号を次の行に用意する', () => {
    assert.deepStrictEqual(atEnd('- りんご'), { from: 5, to: 5, insert: '\n- ' })
    assert.strictEqual(atEnd('* りんご').insert, '\n* ')
    assert.strictEqual(atEnd('+ りんご').insert, '\n+ ')
  })
  it('番号付きリストでは、番号を1つ進める', () => {
    assert.strictEqual(atEnd('1. 一つめ').insert, '\n2. ')
    assert.strictEqual(atEnd('9) 九つめ').insert, '\n10) ')
  })
  it('チェックボックスでは、チェックの入っていない箱を用意する', () => {
    assert.strictEqual(atEnd('- [x] 済んだこと').insert, '\n- [ ] ')
    assert.strictEqual(atEnd('- [ ] これから').insert, '\n- [ ] ')
  })
  it('引用では、引用の記号を次の行に用意する', () => {
    assert.strictEqual(atEnd('> 引用した文').insert, '\n> ')
  })
  it('字下げされた行では、字下げも保つ', () => {
    assert.strictEqual(atEnd('- 親\n  - 子').insert, '\n  - ')
    assert.strictEqual(atEnd('> - 引用の中のリスト').insert, '\n> - ')
  })
  it('行の途中で改行しても、カーソルのある行をもとに決める', () => {
    const text = '前の行\n- りんごみかん\n後の行'
    const cursor = text.indexOf('みかん')
    assert.deepStrictEqual(resolveListContinuation(text, cursor), { from: cursor, to: cursor, insert: '\n- ' })
  })
})

describe('リスト継続判定器 は 行頭記号だけの行での改行を、リストから抜ける書き換えと決めることができる', () => {
  it('行頭記号だけの行では、記号を消して普通の行に戻す', () => {
    const text = '- りんご\n- '
    assert.deepStrictEqual(atEnd(text), { from: 6, to: 8, insert: '' })
  })
  it('番号・チェックボックス・引用・字下げつきでも同じように抜ける', () => {
    for (const marker of ['2. ', '- [ ] ', '> ', '  - ']) {
      const text = `前の行\n${marker}`
      assert.deepStrictEqual(atEnd(text), { from: 4, to: text.length, insert: '' }, marker)
    }
  })
  it('記号の後ろに文字が残っているとき（行を割ろうとしているとき）は手を出さない', () => {
    const text = '- りんご'
    assert.strictEqual(resolveListContinuation(text, 2), null)
  })
})

describe('リスト継続判定器 は 記法でない行での改行には、何も書き足さないと決めることができる', () => {
  it('本文の先頭が改行でも、先頭にカーソルがあれば行頭を取り違えない', () => {
    assert.strictEqual(resolveListContinuation('\n- りんご', 0), null)
  })
  it('普通の文・見出し・空行・強調で始まる行・区切り線には何もしない', () => {
    for (const text of ['普通の文です', '# 見出し', '', '**強調**で始まる行', '---', '-ハイフンで始まる語', '1.5倍']) {
      assert.strictEqual(atEnd(text), null, text)
    }
  })
})
