import { readFileSync, existsSync } from 'node:fs'
import { read as readTemplateDesignation } from './templateDesignationReader.js'
import { localLocation } from './templateSourceReader.js'
import { refresh as refreshTemplateSet, defaultTemplateSetLocation } from './templateSetFetcher.js'
import { compose } from './configComposer.js'

const rootDir = process.cwd()
const config = {
  "site_name": "default",
  "url_base": "http://localhost:8000",
  "src_dir": "src",
  "dist_dir": "dist",
  "distribute_raw": "image",
  "relative_path": "",
  "helper": "",
  "packages": "",
  "allowedSrcExt": "md|html|txt"
}
/** サイト固有の設定（コンテンツルートの blog.json に書かれたもの） */
let siteConfig = {}
try {
  const file = rootDir + '/blog.json'
  if (existsSync(file)) {
    siteConfig = JSON.parse(readFileSync(file, 'utf8'))
  }
} catch (e) {
  console.log(e)
}

/**
 * 取り寄せたテンプレート一式。テンプレートの指定が無いコンテンツルートでは null
 * （これまでどおり、原稿と同じ場所のテンプレートを使う）。
 * @vocab テンプレート一式
 * @type {import('./templateSetFetcher.js').TemplateSet|null}
 */
let templateSet = null
// テンプレートの指定があれば、設定を読むたび（＝コンテンツルートを開くたび）に、
// 置き場の最新のテンプレート一式に置き換えてから設定を合わせる。
// 指定はあるのに置き場を特定できない・置き場に届かないときは、テンプレートなしで黙って進めず誤りにする。
// （blog.json 自体が読めないときは、上のとおり従来の動きのまま: 記録だけ残して既定の設定で進む。
//   このときはテンプレートの指定も読めないので、テンプレートなしになる）
const templateDesignation = readTemplateDesignation(siteConfig)
if (templateDesignation) {
  templateSet = await refreshTemplateSet(
    templateDesignation,
    defaultTemplateSetLocation(rootDir),
    { contentRoot: rootDir },
  )
}
Object.assign(config, templateSet ? compose(siteConfig, templateSet.config) : siteConfig)

/**
 * テンプレートの置き場が手元のファイルシステムにあるときの、その場所（絶対パス）。
 * 開発サーバーが、置き場の変更を見張るのに使う。指定が無い・手元に無い置き場では null。
 * @type {string|null}
 */
const templateSourceLocation = templateDesignation
  ? localLocation(templateDesignation, { contentRoot: rootDir })
  : null

export { templateSet, templateSourceLocation }
export default config
