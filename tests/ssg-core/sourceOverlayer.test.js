import { describe, it } from 'node:test'
import assert from 'node:assert'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { overlay } from '../../lib/sourceOverlayer.js'

/**
 * パス → 内容 の表からディレクトリを作る。
 * @param {string} prefix
 * @param {Record<string, string>} files
 * @returns {string} 作ったディレクトリ
 */
const makeDir = (prefix, files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    fs.writeFileSync(path.join(dir, name), content)
  }
  return dir
}

describe('ソース重ね合わせ器は、取り寄せたテンプレート一式を、原稿より先に重ねられる', () => {
  it('テンプレート一式の資材が、ビルドの材料を集める場所に同じ配置で並ぶ', () => {
    const setDir = makeDir('overlay-set-', {
      'template/default.html': '<html>maker</html>',
      'css/main.css': 'body{}',
      'helper/tool.js': 'export const tool = () => 1',
    })
    const staging = makeDir('overlay-staging-', {})

    overlay({ dir: setDir, config: {} }, staging)

    assert.strictEqual(fs.readFileSync(path.join(staging, 'template/default.html'), 'utf8'), '<html>maker</html>')
    assert.ok(fs.existsSync(path.join(staging, 'css/main.css')))
    assert.ok(fs.existsSync(path.join(staging, 'helper/tool.js')))
    fs.rmSync(setDir, { recursive: true }); fs.rmSync(staging, { recursive: true })
  })

  it('あとから原稿を重ねると、同じ場所のファイルは原稿の側が残る', () => {
    const setDir = makeDir('overlay-set-', { 'template/default.html': 'maker', 'template/only-maker.html': 'maker' })
    const srcDir = makeDir('overlay-src-', { 'template/default.html': 'author', 'pages/index.md': '# hi' })
    const staging = makeDir('overlay-staging-', {})

    overlay({ dir: setDir, config: {} }, staging)
    fs.cpSync(srcDir, staging, { recursive: true, force: true })

    assert.strictEqual(fs.readFileSync(path.join(staging, 'template/default.html'), 'utf8'), 'author')
    assert.strictEqual(fs.readFileSync(path.join(staging, 'template/only-maker.html'), 'utf8'), 'maker')
    assert.ok(fs.existsSync(path.join(staging, 'pages/index.md')))
    for (const d of [setDir, srcDir, staging]) fs.rmSync(d, { recursive: true })
  })

  it('重ねても、取り寄せたテンプレート一式の側は変わらない', () => {
    const setDir = makeDir('overlay-set-', { 'template/default.html': 'maker' })
    const staging = makeDir('overlay-staging-', {})
    const before = fs.readdirSync(setDir, { recursive: true }).sort()

    overlay({ dir: setDir, config: {} }, staging)

    assert.deepStrictEqual(fs.readdirSync(setDir, { recursive: true }).sort(), before)
    assert.strictEqual(fs.readFileSync(path.join(setDir, 'template/default.html'), 'utf8'), 'maker')
    fs.rmSync(setDir, { recursive: true }); fs.rmSync(staging, { recursive: true })
  })
})
