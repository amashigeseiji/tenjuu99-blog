import { read as readSiteConfig, LOCAL_OVERRIDE_FILE } from './siteConfigReader.js'
import { read as readTemplateDesignation } from './templateDesignationReader.js'
import { localLocation } from './templateSourceReader.js'
import { open as openTemplateSet, defaultTemplateSetLocation } from './templateSetFetcher.js'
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
/**
 * サイト固有の設定（コンテンツルートの blog.json に、手元の上書き .blog/local.json を重ねたもの）。
 * 手元の上書きが効いているときは、どの項目が上書きされているかを記録に出す
 * （手元だけ動きが違う理由を、あとから辿れるようにするため）。
 */
const { siteConfig, overriddenKeys } = readSiteConfig(rootDir)
if (overriddenKeys.length > 0) {
  console.log(`手元の上書き（${LOCAL_OVERRIDE_FILE}）を重ねています: ${overriddenKeys.join(', ')}`)
}

/**
 * 取り寄せたテンプレート一式。テンプレートの指定が無いコンテンツルートでは null
 * （これまでどおり、原稿と同じ場所のテンプレートを使う）。
 * @vocab テンプレート一式
 * @type {import('./templateSetFetcher.js').TemplateSet|null}
 */
let templateSet = null
/**
 * コンテンツルートを開いたとき（＝この設定を読んだとき）のテンプレートの取り寄せ状態。
 * 開いているあいだは変わらない（置き場に届くようになっても、開き直すまでそのまま）。
 * テンプレートの指定が無いコンテンツルートでは null。
 * @vocab テンプレートの取り寄せ状態
 * @type {import('./templateSetFetcher.js').TemplateSetAvailability|null}
 */
let templateSetAvailability = null
// テンプレートの指定があれば、設定を読むたび（＝コンテンツルートを開くたび）に、
// 置き場の最新のテンプレート一式に置き換えてから設定を合わせる。
// 置き場に届かないとき、ここでは止まらない: 前に取り寄せた一式があればそれを使う（前のまま）。
// 無ければテンプレート一式は無い（なし）。どちらになったかと届かない理由は templateSetAvailability で分かる。
// その先をどうするかは使う側が決める（bin/server は「なし」なら開かずに止まり、「前のまま」なら開いて理由を画面に出す。
// bin/generate は最新でなければ止まる）。
// 指定はあるのに置き場を特定できない（指定が壊れている）ときは、これまでどおり誤りにする。
// （blog.json 自体が読めないときは、上のとおり従来の動きのまま: 記録だけ残して既定の設定で進む。
//   このときはテンプレートの指定も読めないので、テンプレートなしになる）
const templateDesignation = readTemplateDesignation(siteConfig)
if (templateDesignation) {
  const opened = await openTemplateSet(
    templateDesignation,
    defaultTemplateSetLocation(rootDir),
    { contentRoot: rootDir },
  )
  templateSet = opened.templateSet
  templateSetAvailability = opened.availability
  if (templateSetAvailability.state === 'previous') {
    console.log(`テンプレートの置き場に届きませんでした（前に取り寄せた一式を使います）: ${templateSetAvailability.detail}`)
  }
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

export { templateSet, templateSetAvailability, templateSourceLocation }
export default config
