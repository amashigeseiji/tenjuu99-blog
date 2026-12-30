import fs from 'node:fs'
import nodePath from 'node:path'
import { read as readSource, currentVersion as currentSourceVersion } from './templateSourceReader.js'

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
 * 前に取り寄せた版を読む。その指定で取り寄せた記録が無い・取り寄せ先が失われている・
 * 版の無い置き場だった、のいずれかなら null（取り直す）。
 * @param {import('./templateDesignationReader.js').TemplateDesignation} designation
 * @param {string} destination
 * @returns {string|null}
 */
const fetchedVersion = (designation, destination) => {
  if (!fs.existsSync(destination)) return null
  try {
    const record = JSON.parse(fs.readFileSync(fetchedRecordLocation(destination), 'utf8'))
    if (JSON.stringify(record.designation) !== JSON.stringify(designation)) return null
    return typeof record.version === 'string' ? record.version : null
  } catch {
    return null
  }
}

/**
 * @vocab テンプレート取り寄せ器
 * @test tests/ssg-core/templateSetFetcher.test.js
 * 取り寄せ先を、置き場の最新のテンプレート一式に置き換える。
 * 置き場から消えたものは取り寄せ先にも残らない。読み終えてから入れ替えるので、
 * 読めなかったときは前に取り寄せたものがそのまま残る。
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
  // 記録を先に消してから入れ替える（入れ替えの途中で止まっても、古い記録で「変わっていない」と読まない）
  fs.rmSync(fetchedRecordLocation(destination), { force: true })
  fs.rmSync(destination, { recursive: true, force: true })
  fs.renameSync(incoming, destination)
  fs.writeFileSync(fetchedRecordLocation(destination), JSON.stringify({ designation, version }))
  return toTemplateSet(destination)
}
