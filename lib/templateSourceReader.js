import fs from 'node:fs'
import nodePath from 'node:path'
import { createGitHubConnection, GitHubConnectionError } from './publishing/gitHubConnection.js'
import { createCredentialProvider, defaultCredentialLocation } from './publishing/credential.js'

/**
 * 置き場を読むときに要る周辺の情報。
 * @typedef {object} ReadOptions
 * @property {string} contentRoot コンテンツルート（手元の置き場の相対指定の基準、認証情報の置き場所の基準）
 * @property {import('./publishing/credential.js').CredentialProvider} [credentialProvider] 認証情報の提供者（省略時は手元だけの置き場所から読む）
 * @property {typeof fetch} [fetch] 通信の関数（テスト等での注入用）
 */

/**
 * 手元のファイルシステム上の置き場が見つからないことを伝える誤り。
 */
export class TemplateSourceNotFoundError extends Error {
  /**
   * @param {string} sourceDir 見つからなかった置き場
   */
  constructor(sourceDir) {
    super(`テンプレートの置き場が見つかりません: ${sourceDir}`)
    this.name = 'TemplateSourceNotFoundError'
  }
}

/**
 * 手元のファイルシステム上の置き場を読む。置き場の側には何も書かない。
 * @param {string} sourceDir 置き場
 * @param {string} destination 読んだ内容の写し先
 * @returns {void}
 */
const readLocal = (sourceDir, destination) => {
  if (!fs.existsSync(sourceDir) || !fs.statSync(sourceDir).isDirectory()) {
    throw new TemplateSourceNotFoundError(sourceDir)
  }
  const gitDir = nodePath.join(sourceDir, '.git')
  fs.cpSync(sourceDir, destination, {
    recursive: true,
    filter: (src) => src !== gitDir && !src.startsWith(gitDir + nodePath.sep),
  })
}

/**
 * GitHub の置き場への接続を組み立てる。使うのは GitHub接続の読む側だけ。
 * @param {{ owner: string, repo: string, branch?: string, api_base?: string }} github
 * @param {ReadOptions} options
 * @returns {ReturnType<typeof createGitHubConnection>}
 */
const connectGitHub = (github, { contentRoot, credentialProvider, fetch: fetchImpl }) => createGitHubConnection({
  owner: github.owner,
  repo: github.repo,
  branch: github.branch ?? 'main',
  ...(github.api_base ? { apiBase: github.api_base } : {}),
  credentialProvider: credentialProvider ?? createCredentialProvider({ location: defaultCredentialLocation(contentRoot), means: 'github' }),
  ...(fetchImpl ? { fetch: fetchImpl } : {}),
})

/**
 * GitHub の置き場を読む。GitHub接続の読む側（現在の版と内容の読み出し）だけを使う。
 * @param {{ owner: string, repo: string, branch?: string, api_base?: string }} github
 * @param {string} destination 読んだ内容の写し先
 * @param {ReadOptions} options
 * @returns {Promise<string>} 読んだ内容の版
 */
const readGitHub = async (github, destination, options) => {
  const connection = connectGitHub(github, options)
  const version = await connection.readCurrentVersion()
  const root = nodePath.resolve(destination)
  for (const [filePath, { fingerprint }] of version.files) {
    const target = nodePath.resolve(root, filePath)
    if (!target.startsWith(root + nodePath.sep)) continue
    const content = await connection.readContent(fingerprint)
    fs.mkdirSync(nodePath.dirname(target), { recursive: true })
    fs.writeFileSync(target, content)
  }
  return version.id
}

/**
 * @vocab 置き場読み取り口
 * @test tests/ssg-core/templateSourceReader.test.js
 * テンプレートの指定が指す置き場の内容を読み、写し先に同じ配置で写す。
 * 読むだけで、置き場の内容を書き換えない。
 * @param {import('./templateDesignationReader.js').TemplateDesignation} designation テンプレートの指定
 * @param {string} destination 読んだ内容の写し先
 * @param {ReadOptions} options
 * @returns {Promise<string|null>} 読んだ内容の版。版の無い置き場（手元のファイルシステム）では null
 */
export async function read(designation, destination, options) {
  fs.mkdirSync(destination, { recursive: true })
  if (designation.means === 'local') {
    readLocal(localLocation(designation, options), destination)
    return null
  }
  if (designation.means === 'github') {
    return await readGitHub(designation.github, destination, options)
  }
  throw new Error(`未知のテンプレートの置き場です: ${designation.means}`)
}

/**
 * @vocab 置き場読み取り口
 * @test tests/ssg-core/templateSourceReader.test.js
 * 置き場のいまの版を、内容を読まずに確かめる。前に読んだ版と同じなら、内容は変わっていない。
 * @param {import('./templateDesignationReader.js').TemplateDesignation} designation テンプレートの指定
 * @param {ReadOptions} options
 * @returns {Promise<string|null>} いまの版。版の無い置き場（手元のファイルシステム）では null
 */
export async function currentVersion(designation, options) {
  if (designation.means === 'local') return null
  if (designation.means === 'github') {
    return await connectGitHub(designation.github, options).readCurrentVersionId()
  }
  throw new Error(`未知のテンプレートの置き場です: ${designation.means}`)
}

/**
 * @vocab 置き場読み取り口
 * @test tests/ssg-core/templateSourceReader.test.js
 * 手元のファイルシステム上の置き場の場所を答える。相対指定はコンテンツルートを基準にする。
 * @param {import('./templateDesignationReader.js').TemplateDesignation} designation テンプレートの指定
 * @param {Pick<ReadOptions, 'contentRoot'>} options
 * @returns {string|null} 置き場の場所（絶対パス）。手元に無い置き場（GitHub）では null
 */
export function localLocation(designation, { contentRoot }) {
  if (designation.means !== 'local') return null
  return nodePath.resolve(contentRoot, designation.path)
}

/**
 * テンプレートの置き場に届かなかったわけの種類。
 * offline: 通信できない／noCredential: 認証情報が無い／unauthorized: 認証情報が通らない／
 * notFound: 置き場が見つからない／other: その他（置き場は応じたが読めなかった）
 * @vocab 届かない理由
 * @typedef {'offline'|'noCredential'|'unauthorized'|'notFound'|'other'} UnreachableReason
 */

/** GitHub接続の誤りの種別 → 届かない理由（ここに無い種別は「その他」） */
const REASON_BY_CONNECTION_ERROR_KIND = {
  unreachable: 'offline',
  noCredential: 'noCredential',
  unauthorized: 'unauthorized',
  notFound: 'notFound',
}

/**
 * @vocab 置き場読み取り口
 * @test tests/ssg-core/templateSourceReader.test.js
 * 置き場を読めなかったときの誤りから、届かない理由の種類を答える。
 * 置き場に届かないこと以外の誤り（プログラムの誤りなど）には理由を付けない。
 * @param {unknown} error read・currentVersion が投げた誤り
 * @returns {UnreachableReason|null} 届かない理由。置き場に届かないことによる誤りでなければ null
 */
export function unreachableReason(error) {
  if (error instanceof TemplateSourceNotFoundError) return 'notFound'
  if (error instanceof GitHubConnectionError) return REASON_BY_CONNECTION_ERROR_KIND[error.kind] ?? 'other'
  return null
}
