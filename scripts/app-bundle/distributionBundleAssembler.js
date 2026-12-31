import { readFile, writeFile, mkdir, symlink, rm, lstat } from 'node:fs/promises'
import path from 'node:path'
import { resolve as resolveManifest } from './bundleManifestResolver.js'
import { write as writeBundle } from './bundleWriter.js'

/**
 * `manifestPath` から同梱対象（`entries`）と張り替えるシンボリックリンク（`symlinks`）を
 * 読み込んで .app を組み立てる。マニフェスト自体は scripts/app-bundle/manifest.json。
 *
 * @vocab: 配布物組み立て器
 * @vocab: バンドルマニフェスト
 * @test: tests/app-bundle/distributionBundleAssembler.test.js
 * `buildInfo` を渡すと、アプリのバージョンとソースフォルダの場所を配布物に書き込む。
 * アプリは起動時にこれを読み、新しいバージョンの有無を調べ、アプリ更新の組み立て元を知る。
 *
 * @param {{manifestPath: string, roots: Record<string, string>, appOutputPath: string, buildInfo?: BuildInfo}} options
 * @returns {Promise<void>}
 */
export async function assemble({ manifestPath, roots, appOutputPath, buildInfo }) {
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  const resolved = resolveManifest(manifest, roots, appOutputPath)
  await writeBundle(resolved)
  await applySymlinks(manifest.symlinks ?? [], appOutputPath)
  if (buildInfo) {
    await writeBuildInfo(buildInfo, appOutputPath)
  }
}

/**
 * 配布物に書き込む情報。
 * 配置先は native/Sources/NativeShellCore/BundleLayoutResolver.swift の buildInfoURL と対応している。
 *
 * @vocab: アプリのバージョン
 * @vocab: ソースフォルダ
 * @typedef {Object} BuildInfo
 * @property {string} appVersion - この配布物のアプリのバージョン（例: 0.7.0）
 * @property {string} sourceFolder - この配布物を組み立てたソースフォルダの場所（絶対パス）
 * @property {string} [buildPath] - この配布物を組み立てたときの、コマンドの探し場所（PATH）。
 *   アプリから起動したプロセスはターミナルで使えるコマンドの場所を知らないため、
 *   アプリ更新で組み立て直すときにこれを使う
 */

/**
 * アプリのバージョンとソースフォルダの場所を配布物に書き込む。
 * アプリの情報（Info.plist）があれば、そのバージョンも同じ値にそろえる
 * （Finder や「このアプリについて」が示すバージョンになる）。
 * @param {BuildInfo} buildInfo
 * @param {string} appOutputPath
 * @returns {Promise<void>}
 */
async function writeBuildInfo({ appVersion, sourceFolder, buildPath }, appOutputPath) {
  const resourcesPath = path.join(appOutputPath, 'Contents', 'Resources')
  await mkdir(resourcesPath, { recursive: true })
  await writeFile(
    path.join(resourcesPath, 'build-info.json'),
    JSON.stringify({ appVersion, sourceFolder, buildPath }, null, 2) + '\n'
  )

  const plistPath = path.join(appOutputPath, 'Contents', 'Info.plist')
  const plist = await readFile(plistPath, 'utf8').catch(() => null)
  if (plist === null) return
  await writeFile(
    plistPath,
    plist.replace(
      /(<key>CFBundleShortVersionString<\/key>\s*<string>)[^<]*(<\/string>)/,
      (_, open, close) => `${open}${appVersion}${close}`
    )
  )
}

/**
 * マニフェストの symlinks を適用する。npmのfile:self-reference依存のように、
 * entries のコピーだとビルド機の一時パスを指す壊れたリンクになってしまうものを、
 * .app内で完結する相対リンクに張り替えるための後処理。
 * @param {Array<{at: string, target: string}>} symlinks
 * @param {string} appOutputPath
 */
async function applySymlinks(symlinks, appOutputPath) {
  for (const { at, target } of symlinks) {
    const linkPath = path.join(appOutputPath, at)
    const existing = await lstat(linkPath).catch(() => null)
    if (existing) {
      await rm(linkPath, { recursive: true, force: true })
    }
    await symlink(target, linkPath)
  }
}
