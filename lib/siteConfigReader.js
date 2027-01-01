import { readFileSync, existsSync } from 'node:fs'
import nodePath from 'node:path'

/** 共有される設定のファイル名（コンテンツルートからの相対パス） */
export const SHARED_CONFIG_FILE = 'blog.json'

/**
 * 手元の上書きのファイル（コンテンツルートからの相対パス）。
 * `.blog/` は手元だけに置く知識の置き場で、共有されない（リポジトリに含めない）。
 */
export const LOCAL_OVERRIDE_FILE = nodePath.join('.blog', 'local.json')

/** 誤りの文面に出す、手元の上書きのファイルの呼び名（OS によらず同じ表記にする） */
const LOCAL_OVERRIDE_LABEL = '.blog/local.json'

/**
 * 共有される設定に手元の上書きを重ねる。
 * 上書きに書かれた項目は、共有される設定の同じ項目を丸ごと置き換える（中身を混ぜない）。
 * テンプレートの指定（template_source）のように、混ぜると成り立たなくなる項目があるため。
 * どちらの入力も書き換えない。
 * @param {Object} shared 共有される設定
 * @param {Object} local 手元の上書き
 * @returns {Object} 重ねた設定
 */
export function overlay(shared, local) {
  return { ...(shared ?? {}), ...(local ?? {}) }
}

/**
 * 共有される設定（blog.json）を読む。
 * ファイルが無い・読めないときは、記録だけ残して空の設定で進む（従来の動き）。
 * @param {string} rootDir コンテンツルート
 * @param {(message: unknown) => void} log 記録の出し先
 * @returns {Object} 共有される設定
 */
function readShared(rootDir, log) {
  try {
    const file = nodePath.join(rootDir, SHARED_CONFIG_FILE)
    if (existsSync(file)) {
      return JSON.parse(readFileSync(file, 'utf8'))
    }
  } catch (e) {
    log(e)
  }
  return {}
}

/**
 * 手元の上書き（.blog/local.json）を読む。ファイルが無ければ null。
 * 読めない・オブジェクトでないときは誤りにする。上書きなしとして進むと、
 * 書いたつもりの上書きが効かないまま別の設定で動いてしまい、気づきにくいため。
 * 「無い」と「読めない」を取り違えないよう、先に有無を調べずに直接読み、
 * ファイルが無い（ENOENT）ときだけを上書きなしとして扱う
 * （権限が無い・`.blog` がディレクトリでない、などは誤りになる）。
 * @param {string} rootDir コンテンツルート
 * @returns {Object|null} 手元の上書き
 */
function readLocal(rootDir) {
  const file = nodePath.join(rootDir, LOCAL_OVERRIDE_FILE)
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (e) {
    if (e.code === 'ENOENT') {
      return null
    }
    throw new Error(`手元の上書き（${LOCAL_OVERRIDE_LABEL}）を読めません: ${e.message}`)
  }
  let local
  try {
    local = JSON.parse(text)
  } catch (e) {
    throw new Error(`手元の上書き（${LOCAL_OVERRIDE_LABEL}）が JSON として読めません: ${e.message}`)
  }
  if (typeof local !== 'object' || local === null || Array.isArray(local)) {
    throw new Error(`手元の上書き（${LOCAL_OVERRIDE_LABEL}）はオブジェクト（{"項目": 値}）で書いてください`)
  }
  return local
}

/**
 * @test tests/ssg-core/siteConfigReader.test.js
 * コンテンツルートのサイト固有の設定を読む。
 * 共有される設定（blog.json）に、手元の上書き（.blog/local.json）があれば重ねる。
 * 手元の上書きはサイト固有の設定の一部として扱われるので、このあとテンプレート一式の設定と
 * 合わせるときの決まり（一覧の項目は足し合わせる、など）は、上書きの有無で変わらない。
 * @param {string} rootDir コンテンツルート
 * @param {{ log?: (message: unknown) => void }} [options] 記録の出し先（既定は console.log）
 * @returns {{ siteConfig: Object, overriddenKeys: string[] }}
 *   サイト固有の設定と、手元の上書きが書いた項目の名前（上書きが無ければ空）
 */
export function read(rootDir, { log = console.log } = {}) {
  const shared = readShared(rootDir, log)
  const local = readLocal(rootDir)
  return {
    siteConfig: overlay(shared, local),
    overriddenKeys: Object.keys(local ?? {}),
  }
}
