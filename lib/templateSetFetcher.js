import fs from 'node:fs'
import nodePath from 'node:path'
import { read as readSource, currentVersion as currentSourceVersion, unreachableReason } from './templateSourceReader.js'

/**
 * 取り寄せたテンプレート一式。
 * @vocab テンプレート一式
 * @typedef {Object} TemplateSet
 * @property {string} dir 取り寄せた資材の置かれた場所
 * @property {Object} config テンプレート一式に結びついた設定（一式に設定が無ければ空）
 */

/** テンプレート一式の中で、テンプレートに結びついた設定を書くファイルの名前 */
export const TEMPLATE_SET_CONFIG_FILE = 'blog.json'

/**
 * 置き場から読めたが、テンプレート一式として使えない（設定が壊れている）ことを伝える誤り。
 * 置き場には届いているので、届かない理由としては「その他（置き場は応じたが読めなかった）」にあたる。
 */
export class TemplateSetUnusableError extends Error {
  /**
   * @param {unknown} cause 設定を読めなかったときの誤り
   */
  constructor(cause) {
    super(`取り寄せたテンプレート一式の設定（${TEMPLATE_SET_CONFIG_FILE}）を読めません: ${cause instanceof Error ? cause.message : String(cause)}`)
    this.name = 'TemplateSetUnusableError'
  }
}

/**
 * 取り寄せ先の既定の場所。コンテンツルート内の、手元だけに残る場所
 * （原稿の範囲の外なので、取り込み・公開の対象にならない）。
 * @param {string} contentRoot
 * @returns {string}
 */
export function defaultTemplateSetLocation(contentRoot) {
  return nodePath.join(contentRoot, '.blog', 'template-set')
}

/**
 * 取り寄せ済みの場所からテンプレート一式を組み立てる。
 * @param {string} dir
 * @returns {TemplateSet}
 */
const toTemplateSet = (dir) => {
  const configFile = nodePath.join(dir, TEMPLATE_SET_CONFIG_FILE)
  const config = fs.existsSync(configFile) ? JSON.parse(fs.readFileSync(configFile, 'utf8')) : {}
  return { dir, config }
}

/**
 * @vocab テンプレート取り寄せ器
 * @test tests/ssg-core/templateSetFetcher.test.js
 * 指定された置き場のテンプレート一式を、取り寄せ先（作成者の持ち物の外）に取り寄せる。
 * @param {import('./templateDesignationReader.js').TemplateDesignation} designation テンプレートの指定
 * @param {string} destination 作成者の持ち物の外にある取り寄せ先
 * @param {import('./templateSourceReader.js').ReadOptions} options
 * @returns {Promise<TemplateSet>} 取り寄せたテンプレート一式
 */
export async function fetch(designation, destination, options) {
  await readSource(designation, destination, options)
  return toTemplateSet(destination)
}

/**
 * 取り寄せ先に、どの指定のどの版を取り寄せたかを覚えておく場所（取り寄せ先の隣）。
 * @param {string} destination
 * @returns {string}
 */
const fetchedRecordLocation = (destination) => `${destination}.version.json`

/**
 * その指定で前に取り寄せたときの記録を読む。記録が無い・別の指定のもの・取り寄せ先が失われている、
 * のいずれかなら null（前に取り寄せた一式として使えない）。
 * @param {import('./templateDesignationReader.js').TemplateDesignation} designation
 * @param {string} destination
 * @returns {{ version: string|null }|null}
 */
const fetchedRecord = (designation, destination) => {
  if (!fs.existsSync(destination)) return null
  try {
    const record = JSON.parse(fs.readFileSync(fetchedRecordLocation(destination), 'utf8'))
    if (JSON.stringify(record.designation) !== JSON.stringify(designation)) return null
    return { version: typeof record.version === 'string' ? record.version : null }
  } catch {
    return null
  }
}

/**
 * 前に取り寄せた版を読む。その指定で取り寄せた記録が無い・取り寄せ先が失われている・
 * 版の無い置き場だった、のいずれかなら null（取り直す）。
 * @param {import('./templateDesignationReader.js').TemplateDesignation} designation
 * @param {string} destination
 * @returns {string|null}
 */
const fetchedVersion = (designation, destination) => fetchedRecord(designation, destination)?.version ?? null

/**
 * @vocab テンプレート取り寄せ器
 * @test tests/ssg-core/templateSetFetcher.test.js
 * 取り寄せ先を、置き場の最新のテンプレート一式に置き換える。
 * 置き場から消えたものは取り寄せ先にも残らない。読み終えて、一式として使えると確かめてから入れ替えるので、
 * 読めなかったとき・取り寄せた設定が壊れているときは、前に取り寄せたものがそのまま残る。
 * 版のある置き場では、前に取り寄せた版を覚えておき、いまの版が同じなら
 * （内容は変わっていないので）取り直さずに前に取り寄せた一式をそのまま返す。
 * @param {import('./templateDesignationReader.js').TemplateDesignation} designation テンプレートの指定
 * @param {string} destination 作成者の持ち物の外にある取り寄せ先
 * @param {import('./templateSourceReader.js').ReadOptions} options
 * @returns {Promise<TemplateSet>} 置き場の最新の内容に置き換えたテンプレート一式
 */
export async function refresh(designation, destination, options) {
  const fetched = fetchedVersion(designation, destination)
  if (fetched !== null && fetched === await currentSourceVersion(designation, options)) {
    return toTemplateSet(destination)
  }

  const incoming = `${destination}.incoming`
  fs.rmSync(incoming, { recursive: true, force: true })
  let version
  try {
    version = await readSource(designation, incoming, options)
  } catch (e) {
    fs.rmSync(incoming, { recursive: true, force: true })
    throw e
  }
  // 入れ替える前に、一式として使えるか（設定を読めるか）を確かめる。壊れていたら前の一式を残す
  try {
    toTemplateSet(incoming)
  } catch (e) {
    fs.rmSync(incoming, { recursive: true, force: true })
    throw new TemplateSetUnusableError(e)
  }
  // 記録を先に消してから入れ替える（入れ替えの途中で止まっても、古い記録で「変わっていない」と読まない）
  fs.rmSync(fetchedRecordLocation(destination), { force: true })
  fs.rmSync(destination, { recursive: true, force: true })
  fs.renameSync(incoming, destination)
  fs.writeFileSync(fetchedRecordLocation(destination), JSON.stringify({ designation, version }))
  return toTemplateSet(destination)
}

/**
 * コンテンツルートを開いたとき、テンプレート一式をどこまで用意できたか。
 * latest: 最新（置き場のいまの内容を使っている）／previous: 前のまま（置き場に届かず、前に取り寄せた一式を使っている）／
 * none: なし（置き場に届かず、前に取り寄せた一式も無い）。最新以外のときは、届かない理由を伴う。
 * @vocab テンプレートの取り寄せ状態
 * @typedef {Object} TemplateSetAvailability
 * @property {'latest'|'previous'|'none'} state
 * @property {import('./templateSourceReader.js').UnreachableReason|null} reason 届かない理由（最新のときは null）
 * @property {string} [detail] 届かなかったときの誤りの文（記録用。作成者には見せない）
 */

/**
 * @vocab テンプレート取り寄せ器
 * @test tests/ssg-core/templateSetFetcher.test.js
 * コンテンツルートを開くときの取り寄せ。置き場の最新のテンプレート一式に置き換え、
 * 置き場に届かないときは止まらずに、取り寄せ状態を届かない理由つきで返す。
 * 届かないとき、同じ指定で前に取り寄せた一式が残っていればそれを返す（前のまま）。
 * 残っていなければ一式は無い（なし）。取り寄せた設定が壊れていて使えないときも、同じ扱いにする（理由は「その他」）。
 * それ以外の誤りは、そのまま誤りにする。
 * @param {import('./templateDesignationReader.js').TemplateDesignation} designation テンプレートの指定
 * @param {string} destination 作成者の持ち物の外にある取り寄せ先
 * @param {import('./templateSourceReader.js').ReadOptions} options
 * @returns {Promise<{ templateSet: TemplateSet|null, availability: TemplateSetAvailability }>}
 */
export async function open(designation, destination, options) {
  try {
    const templateSet = await refresh(designation, destination, options)
    return { templateSet, availability: { state: 'latest', reason: null } }
  } catch (e) {
    const reason = e instanceof TemplateSetUnusableError ? 'other' : unreachableReason(e)
    if (reason === null) throw e
    const detail = e instanceof Error ? e.message : String(e)
    if (fetchedRecord(designation, destination) !== null) {
      return { templateSet: toTemplateSet(destination), availability: { state: 'previous', reason, detail } }
    }
    return { templateSet: null, availability: { state: 'none', reason, detail } }
  }
}

/**
 * 使い方ごとの、止めるべき取り寄せ状態。
 * - open（コンテンツルートを開く）: 一式が無いときだけ止める。前に取り寄せた一式があれば開ける
 * - build（サイトをビルドする）: 最新でなければ止める（古い・テンプレートなしのサイトを黙って作らない）
 * @type {Record<'open'|'build', Array<TemplateSetAvailability['state']>>}
 */
const STOPPING_STATES = {
  open: ['none'],
  build: ['previous', 'none'],
}

/**
 * @vocab テンプレート取り寄せ器
 * @test tests/ssg-core/templateSetFetcher.test.js
 * 取り寄せ状態から、開くこと・ビルドすることを止めるべきかを答える。
 * @param {'open'|'build'} use 何をしようとしているか
 * @param {TemplateSetAvailability|null} availability 取り寄せ状態。テンプレートの指定が無いコンテンツルートでは null
 * @returns {boolean} 止めるべきなら true
 */
export function shouldStop(use, availability) {
  const stoppingStates = STOPPING_STATES[use]
  if (!stoppingStates) throw new Error(`未知の使い方です: ${use}`)
  return availability != null && stoppingStates.includes(availability.state)
}
