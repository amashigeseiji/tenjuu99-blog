import { encodeDestination } from './destinationEncoder.js'

/**
 * @vocab: Markdown挿入器
 * @test: tests/editor/editor-image-upload.test.js
 * カーソル位置に画像の記法を挿入する。宛先は #宛先エンコーダー を通すので、
 * 空白や括弧を含む名前の画像でも記法が壊れない。
 * @param {string} content
 * @param {number} cursorPos
 * @param {string} markdownUrl 画像のパス（直す前のもの）
 * @returns {string}
 */
export function insertImageMarkdown(content, cursorPos, markdownUrl) {
  const imageRef = `![](${encodeDestination(markdownUrl)})`
  return content.slice(0, cursorPos) + imageRef + content.slice(cursorPos)
}
