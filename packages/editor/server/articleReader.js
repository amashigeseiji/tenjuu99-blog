import { readdirSync, readFileSync, existsSync } from 'node:fs'
import config from '@tenjuu99/blog/lib/config.js'

/**
 * 記事の置き場所を階層をたどって読み、記事のファイル名（置き場所からの相対パス）と中身を挙げる。
 * いま手元にある記事をそのつど読む（補完の候補を挙げるエンドポイントが、書き換えたばかりの内容も挙げられるように）。
 * @param {string} dir
 * @param {string} [prefix]
 * @returns {{ filename: string, content: string }[]}
 */
export function readArticles(dir, prefix = '') {
  if (!existsSync(dir)) return []
  const pattern = new RegExp(`\\.(${config.allowedSrcExt})$`)
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (entry.isDirectory()) return readArticles(`${dir}/${entry.name}`, `${prefix}${entry.name}/`)
    if (!pattern.test(entry.name)) return []
    return [{ filename: `${prefix}${entry.name}`, content: readFileSync(`${dir}/${entry.name}`, 'utf8') }]
  })
}
