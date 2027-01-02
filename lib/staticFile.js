"use strict"
import fs from 'node:fs'

/**
 * パスが通常のファイルを指しているかを調べる（ディレクトリは含めない）
 * @param {string} path - 調べるパス
 * @returns {boolean} 通常のファイルがあれば true
 */
const isFile = (path) => fs.statSync(path, { throwIfNoEntry: false })?.isFile() ?? false

// @test: tests/ssg-core/staticFile.test.js
/**
 * 開発サーバーが返すファイルを、リクエストのパスから探す
 *
 * dist、src の順にそのままの名前で探し、どちらにもなければ dist で `.html` を補って探す。
 * `.html` を補うのは、名前にドットを含むページ（`/foo.bar` → `/foo.bar.html`、
 * `/v1.2/notes` → `/v1.2/notes.html`、`/foo.html` → `/foo.html.html`）を返せるようにするため。
 * ディレクトリは候補にしない（同じ名前のディレクトリがあっても、ファイルだけを返す）。
 * @param {string} path - リクエストのパス（`/` で始まる）
 * @param {object} options
 * @param {string} options.distDir - ビルド出力のディレクトリ
 * @param {string} options.srcDir - ソースのディレクトリ
 * @param {(path: string) => boolean} [options.exists] - ファイルの存在確認（省略時は、通常のファイルがあるかを調べる）
 * @returns {{filePath: string, ext: string} | null} 返すファイルのパスと拡張子（最後のドットより後ろ）。なければ null
 */
export const findStaticFile = (path, { distDir, srcDir, exists = isFile }) => {
  const candidates = [`${distDir}${path}`, `${srcDir}${path}`, `${distDir}${path}.html`]
  const filePath = candidates.find((candidate) => exists(candidate))
  if (!filePath) {
    return null
  }
  return { filePath, ext: filePath.slice(filePath.lastIndexOf('.') + 1) }
}
