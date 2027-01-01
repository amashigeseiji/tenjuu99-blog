// 直す文字は3種類:
// - 記法の宛先を途中で切ってしまう文字（空白・括弧・山括弧）
// - 記法は壊さないが、ブラウザがパスの外（`#` 以降・`?` 以降）や打ち消し（`\`）と読む文字
// - 戻すときに目印になる `%`
const BREAKING_CHARACTERS = /[\s()<>#?\\%]/gu

/**
 * @vocab 宛先エンコーダー
 * @test tests/editor/destinationEncoder.test.js
 * 画像や記事のパスを、本文の記法に書いても記法が壊れない宛先に直す。
 * 受け取るのは直す前のパスである。直した宛先をもう一度通すと `%` が直され、別のパスを指す宛先になる。
 * @param {string} path 画像や記事のパス（直す前のもの）
 * @returns {string} 本文の記法に書ける宛先
 */
export function encodeDestination(path) {
  // 直すのは記法を壊す文字だけ。日本語のファイル名などは読めるまま残す。
  // 括弧は encodeURIComponent では直らないので、文字の番号から組み立てる
  return path.replace(BREAKING_CHARACTERS, (character) => {
    const code = character.codePointAt(0)
    return code < 0x80 ? `%${code.toString(16).toUpperCase().padStart(2, '0')}` : encodeURIComponent(character)
  })
}

/**
 * @vocab 宛先エンコーダー
 * @test tests/editor/destinationEncoder.test.js
 * 本文の記法に書かれた宛先を、もとのパスに戻す。
 * 直されていない宛先（手で書かれたもの）はそのまま返る。戻せない形の宛先もそのまま返す。
 * 直す側が作らない形（`%2F` など）も戻す。戻したパスが置き場所の外を指していないかは、使い手が戻したあとに確かめる。
 * @param {string} destination 本文の記法に書かれた宛先
 * @returns {string} もとのパス
 */
export function decodeDestination(destination) {
  try {
    return decodeURIComponent(destination)
  } catch {
    return destination
  }
}
