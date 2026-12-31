#!/usr/bin/env node
// 手元での動作確認用のローカルビルド。CIでの本番ビルド（Node公式バイナリのvendoring、
// npm ci --omit=dev、swift build -c release の自動化）は別問題として次フェーズに回す。
// このスクリプトは「今動いているNode」をvendoredNode代わりに使う簡易版。
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { assemble } from './distributionBundleAssembler.js'

const repoRoot = path.resolve(fileURLToPath(import.meta.url), '../../..')
const vendoredNodeRoot = path.dirname(path.dirname(process.execPath))

const appOutputPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(repoRoot, 'dist-app', 'tenjuu99-blog.app')

const { version: appVersion } = JSON.parse(
  await readFile(path.join(repoRoot, 'package.json'), 'utf8')
)

await assemble({
  manifestPath: path.join(repoRoot, 'scripts/app-bundle/manifest.json'),
  roots: {
    repo: repoRoot,
    vendoredNode: vendoredNodeRoot,
    swiftBuild: path.join(repoRoot, 'native/.build/release'),
    appShell: path.join(repoRoot, 'native/AppBundleResources'),
  },
  appOutputPath,
  // このリポジトリ自身が、組み立てた配布物のソースフォルダになる
  // コマンドの探し場所は、アプリ更新で組み立て直すときに引き継がれる
  buildInfo: { appVersion, sourceFolder: repoRoot, buildPath: process.env.PATH },
})

console.log(`Assembled: ${appOutputPath}`)
