import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const repoRoot = path.resolve(fileURLToPath(import.meta.url), '../../..')
const appShellDir = path.join(repoRoot, 'native/AppBundleResources')

/**
 * アプリの情報（Info.plist）から、キーに対応する文字列の値を取り出す
 * @param {string} plist - Info.plist の中身
 * @param {string} key - 取り出すキー
 * @returns {string | undefined} 値。キーが無ければ undefined
 */
function plistString(plist, key) {
  return plist.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`))?.[1]
}

describe('配布物は アプリのアイコンを持つ', () => {
  test('アプリの情報（Info.plist）が、アイコンのファイルを名指ししている', async () => {
    const plist = await readFile(path.join(appShellDir, 'Info.plist'), 'utf8')

    assert.equal(plistString(plist, 'CFBundleIconFile'), 'AppIcon')
  })

  test('バンドルマニフェストが、名指しされたアイコンを Contents/Resources に置く', async () => {
    const manifest = JSON.parse(
      await readFile(path.join(repoRoot, 'scripts/app-bundle/manifest.json'), 'utf8')
    )

    const entry = manifest.entries.find(({ dest }) => dest === 'Contents/Resources/AppIcon.icns')

    assert.deepEqual(entry, {
      src: 'appShell/AppIcon.icns',
      dest: 'Contents/Resources/AppIcon.icns',
    })
  })

  test('アイコンのファイルは icns 形式で、リポジトリに入っている', async () => {
    const icns = await readFile(path.join(appShellDir, 'AppIcon.icns'))

    assert.equal(icns.subarray(0, 4).toString('latin1'), 'icns')
  })
})
