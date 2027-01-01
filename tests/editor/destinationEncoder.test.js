import { describe, it } from 'node:test'
import assert from 'node:assert'
import { marked } from 'marked'
import { encodeDestination, decodeDestination } from '../../packages/editor/js/destinationEncoder.js'

const troublesomePaths = [
  '/image/my photo.png',
  '/image/photo (1).png',
  '/image/a)b.png',
  '/image/全角　空白.png',
  '/image/100%.png',
  '/image/a%20b.png',
  '/image/<angle>.png',
  '/image/no#1.png',
  '/image/what?.png',
  '/image/back\\slash.png',
]

describe('宛先エンコーダー は パスを、記法を壊さない宛先に直せる', () => {
  it('空白や括弧を含むパスでも、画像の記法に入れると1つの画像として読まれる', () => {
    for (const path of troublesomePaths) {
      const html = marked.parse(`![](${encodeDestination(path)})`).trim()
      assert.match(html, /^<p><img src="[^"]+" alt=""><\/p>$/, path)
    }
  })
  it('直した宛先には、空白と括弧が残らない', () => {
    for (const path of troublesomePaths) {
      assert.doesNotMatch(encodeDestination(path), /[\s()<>]/, path)
    }
  })
  it('直した宛先には、ブラウザがパスの外と読む文字（# ? \\）も残らない', () => {
    for (const path of troublesomePaths) {
      assert.doesNotMatch(encodeDestination(path), /[#?\\]/, path)
    }
  })
  it('受け取るのは直す前のパスである（直した宛先をもう一度通すと、別のパスを指す宛先になる）', () => {
    const once = encodeDestination('/image/my photo.png')
    const twice = encodeDestination(once)
    assert.notStrictEqual(twice, once)
    assert.strictEqual(decodeDestination(twice), once)
  })
  it('記法を壊さないパスは、そのままの見た目で書く（日本語のファイル名を含む）', () => {
    assert.strictEqual(encodeDestination('/image/post/cat.jpg'), '/image/post/cat.jpg')
    assert.strictEqual(encodeDestination('/image/本/表紙_01-a.webp'), '/image/本/表紙_01-a.webp')
    assert.strictEqual(encodeDestination('/book/painting/claude-monet'), '/book/painting/claude-monet')
  })
})

describe('宛先エンコーダー は 宛先を、もとのパスに戻せる', () => {
  it('直した宛先を戻すと、もとのパスになる', () => {
    for (const path of troublesomePaths) {
      assert.strictEqual(decodeDestination(encodeDestination(path)), path, path)
    }
  })
  it('手で書かれた、直されていない宛先は、そのまま返す', () => {
    assert.strictEqual(decodeDestination('/image/post/cat.jpg'), '/image/post/cat.jpg')
    assert.strictEqual(decodeDestination('/image/本/表紙.webp'), '/image/本/表紙.webp')
  })
  it('戻せない形の宛先は、そのまま返す', () => {
    assert.strictEqual(decodeDestination('/image/100%.png'), '/image/100%.png')
  })
})
