import { describe, it } from 'node:test'
import assert from 'node:assert'
import { detectCompletionContext } from '../../packages/editor/js/completionContextDetector.js'

const atEnd = (text) => detectCompletionContext(text, text.length)

describe('補完文脈検出器 は カーソルの手前の本文から、どの補完対象を、どの文字で絞り込んでいるかを読み取ることができる', () => {
  it('画像の記法を打ち始めていれば、画像の補完と読む', () => {
    assert.deepStrictEqual(atEnd('本文 !['), { target: 'image', query: '', from: 3 })
    assert.deepStrictEqual(atEnd('本文 ![shiba'), { target: 'image', query: 'shiba', from: 3 })
  })
  it('リンクの記法を打ち始めていれば、記事の補完と読む', () => {
    assert.deepStrictEqual(atEnd('前の行\n詳しくは [モネ'), { target: 'article', query: 'モネ', from: 9 })
  })
  it('記法の中でなければ「無し」と答える', () => {
    assert.strictEqual(atEnd('普通の文'), null)
    assert.strictEqual(atEnd('[閉じた]あと'), null)
    assert.strictEqual(atEnd('![](/image/a.png) の後ろ'), null)
    assert.strictEqual(atEnd('前の行に [ がある\n次の行'), null)
  })
  it('チェックボックスや打ち消された記号は、補完の文脈としない', () => {
    assert.strictEqual(atEnd('- [ '), null)
    assert.strictEqual(atEnd('\\[そのまま'), null)
  })
  it('脚注の記法は、補完の文脈としない', () => {
    assert.strictEqual(atEnd('本文[^1'), null)
  })
  it('書き終えたリンクや画像の文字を直しているとき（カーソルの後ろで既に閉じているとき）は「無し」と答える', () => {
    const link = '[モネ](/book/monet) の続き'
    assert.strictEqual(detectCompletionContext(link, 2), null)
    const image = '![shiba](/image/shiba.png)'
    assert.strictEqual(detectCompletionContext(image, 4), null)
  })
  it('カーソルの後ろに別の記法があっても、いま打っている記法が閉じていなければ補完の文脈と読む', () => {
    const text = '![sh と [別のリンク](/a)'
    assert.deepStrictEqual(detectCompletionContext(text, 4), { target: 'image', query: 'sh', from: 0 })
  })
  it('本文の先頭が改行でも、先頭にカーソルがあれば行頭を取り違えない', () => {
    assert.strictEqual(detectCompletionContext('\n[', 0), null)
  })
})
