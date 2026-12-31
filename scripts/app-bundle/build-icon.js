#!/usr/bin/env node
// アプリのアイコン（native/AppBundleResources/AppIcon.icns）を、元の絵（AppIcon.svg）から作り直す。
// 絵を変えたときだけ手で動かす。できた AppIcon.icns はリポジトリに入れるので、
// 配布物ビルド手順（build-app.sh）はこのスクリプトを動かさない。
//
//   node scripts/app-bundle/build-icon.js
//
// macOS の iconutil を使うので、Mac でしか動かない。
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'

const run = promisify(execFile)

const repoRoot = path.resolve(fileURLToPath(import.meta.url), '../../..')
const appShellDir = path.join(repoRoot, 'native/AppBundleResources')

/**
 * iconutil が求める画像の一覧（ファイル名と一辺のピクセル数）を返す
 * 16・32・128・256・512 の各大きさについて、等倍と Retina 用の 2 倍を並べる
 * @returns {Array<{name: string, pixels: number}>}
 */
function iconsetImages() {
  return [16, 32, 128, 256, 512].flatMap((size) => [
    { name: `icon_${size}x${size}.png`, pixels: size },
    { name: `icon_${size}x${size}@2x.png`, pixels: size * 2 },
  ])
}

/**
 * 元の絵（SVG）から、アイコンのファイル（icns）を作る
 * @param {string} svgPath - 元の絵の絶対パス
 * @param {string} icnsPath - 書き出すアイコンの絶対パス
 * @returns {Promise<void>}
 */
async function buildIcon(svgPath, icnsPath) {
  const workDir = await mkdtemp(path.join(tmpdir(), 'app-icon-'))
  const iconsetDir = path.join(workDir, 'AppIcon.iconset')
  try {
    await mkdir(iconsetDir)
    for (const { name, pixels } of iconsetImages()) {
      // 小さい大きさでも線がぼやけないよう、拡大縮小ではなく SVG から直接その大きさで描く
      await sharp(svgPath, { density: (72 * pixels) / 1024 })
        .resize(pixels, pixels)
        .png()
        .toFile(path.join(iconsetDir, name))
    }
    await run('iconutil', ['--convert', 'icns', '--output', icnsPath, iconsetDir])
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}

const icnsPath = path.join(appShellDir, 'AppIcon.icns')
await buildIcon(path.join(appShellDir, 'AppIcon.svg'), icnsPath)
console.log(`Built: ${icnsPath}`)
