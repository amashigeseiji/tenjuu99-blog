import { describe, it } from 'node:test'
import assert from 'node:assert'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { findStaticFile } from '../../lib/staticFile.js'

describe('開発サーバーが返すファイルを、リクエストのパスから探せる', () => {
  /**
   * 存在するファイルの一覧から、findStaticFile に渡す設定を作る
   * @param {string[]} files - 存在するファイルのパス
   * @returns {{distDir: string, srcDir: string, exists: (path: string) => boolean}} 探す場所と存在確認
   */
  const dirs = (files) => ({ distDir: '/dist', srcDir: '/src', exists: (path) => files.includes(path) })

  it('dist にあるファイルを返す', () => {
    assert.deepStrictEqual(findStaticFile('/post/1.html', dirs(['/dist/post/1.html'])), { filePath: '/dist/post/1.html', ext: 'html' })
  })
  it('dist になければ src のファイルを返す', () => {
    assert.deepStrictEqual(findStaticFile('/css/a.css', dirs(['/src/css/a.css'])), { filePath: '/src/css/a.css', ext: 'css' })
  })
  it('ファイル名にドットを含むページは、.html を補って探す', () => {
    assert.deepStrictEqual(findStaticFile('/foo.bar', dirs(['/dist/foo.bar.html'])), { filePath: '/dist/foo.bar.html', ext: 'html' })
  })
  it('ディレクトリ名にドットを含むページは、.html を補って探す', () => {
    assert.deepStrictEqual(findStaticFile('/v1.2/notes', dirs(['/dist/v1.2/notes.html'])), { filePath: '/dist/v1.2/notes.html', ext: 'html' })
  })
  it('そのままの名前のファイルがあれば、.html を補ったものより優先する', () => {
    assert.deepStrictEqual(findStaticFile('/a.css', dirs(['/dist/a.css', '/dist/a.css.html'])), { filePath: '/dist/a.css', ext: 'css' })
  })
  it('拡張子は最後のドットより後ろで決める', () => {
    assert.deepStrictEqual(findStaticFile('/foo.bar.html', dirs(['/dist/foo.bar.html'])), { filePath: '/dist/foo.bar.html', ext: 'html' })
    assert.deepStrictEqual(findStaticFile('/v1.2/a.min.js', dirs(['/src/v1.2/a.min.js'])), { filePath: '/src/v1.2/a.min.js', ext: 'js' })
  })
  it('.html で終わる名前のページも、.html を補って探す', () => {
    assert.deepStrictEqual(findStaticFile('/foo.html', dirs(['/dist/foo.html.html'])), { filePath: '/dist/foo.html.html', ext: 'html' })
  })
  it('.html で終わるそのままの名前のファイルがあれば、.html を補ったものより優先する', () => {
    assert.deepStrictEqual(findStaticFile('/foo.html', dirs(['/dist/foo.html', '/dist/foo.html.html'])), { filePath: '/dist/foo.html', ext: 'html' })
  })
  it('同じ名前のディレクトリがあっても、ディレクトリは選ばず .html を補ったファイルを返す', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'static-file-'))
    try {
      const distDir = path.join(root, 'dist')
      const srcDir = path.join(root, 'src')
      fs.mkdirSync(path.join(distDir, 'foo.bar'), { recursive: true })
      fs.mkdirSync(srcDir)
      fs.writeFileSync(path.join(distDir, 'foo.bar', 'notes.html'), 'notes')
      fs.writeFileSync(path.join(distDir, 'foo.bar.html'), 'page')

      assert.deepStrictEqual(findStaticFile('/foo.bar', { distDir, srcDir }), { filePath: path.join(distDir, 'foo.bar.html'), ext: 'html' })
      assert.strictEqual(findStaticFile('/foo.bar/', { distDir, srcDir }), null)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
  it('どこにもなければ null を返す', () => {
    assert.strictEqual(findStaticFile('/none.html', dirs([])), null)
    assert.strictEqual(findStaticFile('/foo.bar', dirs([])), null)
  })
})
