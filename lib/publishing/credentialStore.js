import fs from 'node:fs'
import nodePath from 'node:path'

/**
 * 置き場所のいまの中身を読む。無い・壊れているときは空（置き直せばよい）。
 * @param {string} location
 * @returns {Record<string, unknown>}
 */
const readAll = (location) => {
  try {
    const parsed = JSON.parse(fs.readFileSync(location, 'utf-8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

/**
 * @vocab 認証情報ストア
 * @test tests/publishing/credentialStore.test.js
 * 認証情報を、手元だけの置き場所に手段名で区切って置く。認証情報提供者が読むのと同じ場所・同じ形なので、
 * 置いたものは次に読むときから使われる。ほかの手段の項目は残す。置いたファイルは本人にしか読めない。
 * @param {string} location 手元だけの置き場所（JSON ファイル。形は { "<手段名>": { ... } }）
 * @param {string} means 手段名（例: 'github'）
 * @param {import('./credential.js').Credential} credential
 * @returns {void}
 */
export function placeCredential(location, means, credential) {
  fs.mkdirSync(nodePath.dirname(location), { recursive: true })
  const all = { ...readAll(location), [means]: credential }
  // 書きかけを読まれないよう、隣に書いてから入れ替える
  const incoming = `${location}.incoming`
  fs.writeFileSync(incoming, JSON.stringify(all, null, 2) + '\n', { mode: 0o600 })
  fs.chmodSync(incoming, 0o600)
  fs.renameSync(incoming, location)
}
