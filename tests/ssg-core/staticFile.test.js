import { describe, it } from 'node:test'
import assert from 'node:assert'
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
  it('どこにもなければ null を返す', () => {
    assert.strictEqual(findStaticFile('/none.html', dirs([])), null)
    assert.strictEqual(findStaticFile('/foo.bar', dirs([])), null)
  })
})
