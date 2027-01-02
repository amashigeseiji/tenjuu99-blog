"use strict"
import config from './config.js'

// 正規表現をモジュールレベルでキャッシュ
// 先頭の BOM（U+FEFF）と空白だけの行は読み飛ばす
// 開始と終了は対にする（--- には ---、<!-- には -->）。終了区切りは行頭にあるものだけを認識する
// 開始行ですでに閉じている <!-- ... --> は、ただのコメントなので開始区切りにしない
const FRONTMATTER_REGEXP = /^\uFEFF?(?:[^\S\n]*\n)*(?:---(?<yaml>[\s\S]*?)\n---|<!--(?![^\n]*-->)(?<html>[\s\S]*?)\n-->)/
const METADATA_KEY_REGEXP = /^([a-zA-Z\d_-]+):/

/**
 * `url` を `/` で始まる文字列に揃える。`full_url` と `__output` はこの `url` から導出される。
 *
 * フロントマターの値は書き方によって数値や null などになるが、`url` は後続の処理が
 * 文字列を前提にしているので、ここで揃える（`url: 123` でビルドが止まらないようにする）。
 * - 数値・真偽値は文字列にする
 * - null / undefined・配列・オブジェクト・空文字は指定なしとみなし、デフォルト値にする
 * - `/` で始まらなければ先頭に `/` を補う
 * @param {unknown} url - フロントマターをマージした後の `url`
 * @param {string} defaultUrl - デフォルトの `url`（`/${name}`）
 * @returns {string} `/` で始まる `url`
 */
const normalizeUrl = (url, defaultUrl) => {
  if (typeof url === 'number' || typeof url === 'boolean') {
    url = String(url)
  }
  if (typeof url !== 'string' || url === '') {
    return defaultUrl
  }
  return url.startsWith('/') ? url : `/${url}`
}

// @vocab: ページ
// @vocab: フロントマター
// @test: tests/ssg-core/pageData.test.js
/**
 * ファイルのパスと内容から、ページ情報を組み立てる
 * @param {string} filename - ページディレクトリからの相対パス（例: `post/1.md`）
 * @param {string} content - ファイルの内容
 * @returns {Object<string, unknown>} ページ情報
 */
const makePageData = (filename, content) => {
  const { name, ext } = splitFilename(filename)
  return parse(content, name, ext)
}

/**
 * ファイルのパスを、拡張子を除いた部分と拡張子に分ける。
 * 拡張子は、ファイル名部分（最後の `/` より後ろ）の最後のドットより後ろ。
 * ディレクトリ名やファイル名の途中のドットでは切らない
 * @param {string} filename - ページディレクトリからの相対パス
 * @returns {{ name: string, ext: string | undefined }} ファイル名部分にドットがなければ `ext` は undefined
 */
const splitFilename = (filename) => {
  const dotIndex = filename.lastIndexOf('.')
  if (dotIndex <= filename.lastIndexOf('/')) {
    return { name: filename, ext: undefined }
  }
  return { name: filename.slice(0, dotIndex), ext: filename.slice(dotIndex + 1) }
}

// @vocab: フロントマター
// @test: tests/ssg-core/pageData.test.js
/**
 * 記事の文字列をフロントマター部と本文に切り分ける
 *
 * ファイル先頭の BOM（U+FEFF）と空白だけの行は読み飛ばしてから開始区切りを探す。
 * フロントマターが見つかった場合、読み飛ばした BOM・空行は本文に含めない。
 * 終了区切りは行頭にあるものだけを認識し、開始区切りと対になるもの
 * （`---` には `---`、`<!--` には `-->`）で終わる。
 * 開始行の中ですでに `-->` で閉じている `<!--` は、フロントマターの開始として扱わない。
 * @param {string} content - 記事の文字列
 * @returns {{variables: string, body: string} | null} フロントマター部（区切りを除く）と本文。フロントマターがなければ null
 */
const splitFrontmatter = (content) => {
  const matched = content.match(FRONTMATTER_REGEXP)
  if (!matched) {
    return null
  }
  return {
    variables: matched.groups.yaml ?? matched.groups.html,
    body: content.slice(matched[0].length),
  }
}

// @vocab: フロントマター
// @vocab: ページ
const parse = (content, name, ext) => {
  const matched = splitFrontmatter(content)
  const markdownReplaced = matched ? matched.body : content
  const fullUrl = (data) => {
    const base = data.url_base + (data.relative_path ?? '')
    let url = data.url
    url = url.replace(/\/index$/, '/')
    if (data.ext !== 'html') {
      url = url + '.' + data.ext
    }
    return base + encodeURI(url)
  }
  const metaDataDefault = Object.assign({
    name,
    title: name,
    url: `/${name}`,
    description: '',
    og_description: '',
    published: '1970-01-01',
    preview: false,
    index: true,
    noindex: false,
    lang: 'ja',
    distribute: true,
    site_name: config.site_name,
    url_base: config.url_base,
    markdown: markdownReplaced,
    markdown_not_parsed: markdownReplaced,
    relative_path: config.relative_path || '',
    template: 'default.html',
    ext: 'html',
    __output: `/${name}.html`,
    __filetype: ext,
  }, config)
  if (!matched) {
    metaDataDefault.full_url = fullUrl(metaDataDefault)
    return metaDataDefault
  }
  const metaData = parseMetaData(matched.variables)
  const metaDataMerged = Object.assign(metaDataDefault, metaData)
  metaDataMerged.url = normalizeUrl(metaDataMerged.url, `/${name}`)
  if (metaDataMerged.preview) {
    metaDataMerged.index = false
    metaDataMerged.noindex = true
    metaDataMerged.url = '/preview' + metaDataMerged.url
  }
  metaDataMerged.full_url = fullUrl(metaDataMerged)
  metaDataMerged['__output'] = name === 'index'
    ? '/index.html'
    : metaDataMerged.url.endsWith('/')
      ? `${metaDataMerged.url}index.html`
      : `${metaDataMerged.url}.${metaDataMerged.ext}`

  return metaDataMerged
}

// YAML リストの項目（インデントはあってもなくてもよい）
const YAML_LIST_ITEM_REGEXP = /^\s*-\s+(.+)/
const CONFIG_REFERENCE_REGEXP = /^config\.([a-zA-Z\d_-]+)$/

/**
 * 文字列の指定位置にある `"` が、バックスラッシュでエスケープされていないかを調べる
 * @param {string} str - 調べる文字列
 * @param {number} index - `"` の位置
 * @returns {boolean} エスケープされていなければ true
 */
const isUnescapedQuoteAt = (str, index) => {
  if (str[index] !== '"') {
    return false
  }
  let backslashes = 0
  for (let i = index - 1; i >= 0 && str[i] === '\\'; i--) {
    backslashes++
  }
  return backslashes % 2 === 0
}

/**
 * 文字列の指定位置以降に、エスケープされていない `"` があるかを調べる
 * @param {string} str - 調べる文字列
 * @param {number} from - 調べ始める位置
 * @returns {boolean} エスケープされていない `"` があれば true
 */
const hasUnescapedQuote = (str, from) => {
  for (let i = from; i < str.length; i++) {
    if (isUnescapedQuoteAt(str, i)) {
      return true
    }
  }
  return false
}

/**
 * ダブルクォートの複数行文字列が終わる行を探す
 * @param {string[]} lines - フロントマターの全行
 * @param {number} from - 探し始める行の位置
 * @returns {number} 末尾（trim 後）がエスケープされていない `"` である最初の行の位置。なければ -1
 */
const findMultilineStringEnd = (lines, from) => {
  for (let i = from; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (isUnescapedQuoteAt(trimmed, trimmed.length - 1)) {
      return i
    }
  }
  return -1
}

/**
 * 複数行にわたるダブルクォート文字列を値に変換する
 *
 * 生の改行などの制御文字をエスケープに置き換えて JSON として読む（エスケープの解釈を1行の値と揃える）。
 * JSON として読めなければ、外側の `"` を1組だけ外した文字列にする。
 * @param {string} raw - 開始の `"` から終了の `"` までを改行でつないだ文字列
 * @returns {unknown} 変換した値
 */
const parseMultilineString = (raw) => {
  // CRLF で書かれた値も LF で書いた値と同じになるよう、先に改行を揃える
  const trimmed = raw.replace(/\r\n/g, '\n').trim()
  const escapeControl = (char) => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')
  // バックスラッシュは次の1文字と組で読む。組の相手が改行などの制御文字なら、
  // バックスラッシュそのものと制御文字として残す（置き換えたエスケープと結合させない）
  const escaped = trimmed.replace(/\\([\s\S])|[\u0000-\u001f]/g, (matched, next) => {
    if (next === undefined) {
      return escapeControl(matched)
    }
    return /[\u0000-\u001f]/.test(next) ? '\\\\' + escapeControl(next) : matched
  })
  try {
    return JSON.parse(escaped)
  } catch (e) {
    return trimmed.slice(1, -1)
  }
}

/**
 * 値がシングルクォートで囲まれているか（先頭と末尾の両方が `'` か）を調べる
 *
 * 囲まれている値は、その1組を外した中身をそのまま文字列として扱う。途中の `'` は見ない。
 * @param {string} value - フロントマターに書かれた値（JSON として読めなかったもの）
 * @returns {boolean} 先頭と末尾の両方が `'` で、長さが2以上なら true
 */
const isSingleQuoted = (value) => {
  return value.length >= 2 && value.startsWith("'") && value.endsWith("'")
}

/**
 * 指定位置以降で最初の、空白だけでない行を返す
 * @param {string[]} lines - フロントマターの全行
 * @param {number} from - 探し始める行の位置
 * @returns {string} 最初の空白だけでない行。なければ空文字
 */
const nextNonBlankLine = (lines, from) => {
  for (let i = from; i < lines.length; i++) {
    if (lines[i].trim() !== '') {
      return lines[i]
    }
  }
  return ''
}

/**
 * 複数行に分けて書かれた JSON の配列・オブジェクトを読む
 *
 * 次の行を1行ずつ足しながら JSON として読み直し、読めた時点で確定する。
 * 読めないまま次のキーの行かフロントマターの末尾に来たら諦める。
 * @param {string[]} lines - フロントマターの全行
 * @param {number} start - 値が始まる行の位置
 * @param {string} firstValue - 値が始まる行の値（`[` か `{` で始まる）
 * @returns {{value: unknown, endIndex: number}|null} 読めた値と最後に読んだ行の位置。読めなければ null
 */
const readMultilineJson = (lines, start, firstValue) => {
  let joined = firstValue
  for (let i = start + 1; i < lines.length; i++) {
    if (METADATA_KEY_REGEXP.test(lines[i])) {
      return null
    }
    joined += '\n' + lines[i]
    try {
      return { value: JSON.parse(joined), endIndex: i }
    } catch (e) {
      // まだ閉じていない。次の行を足して読み直す
    }
  }
  return null
}

/**
 * `config.<キー>` の形の値を設定値に置き換える
 *
 * 値全体が `config.<キー>`（キーは英数字・`_`・`-` のみ）に一致し、
 * 設定オブジェクトがそのキーを自身のプロパティとして持つときだけ置き換える。
 * @param {string} value - フロントマターに書かれた値
 * @returns {unknown} 設定値。設定参照でなければ元の文字列
 */
const resolveConfigReference = (value) => {
  const match = value.match(CONFIG_REFERENCE_REGEXP)
  if (match && Object.hasOwn(config, match[1])) {
    return config[match[1]]
  }
  return value
}

// @vocab: フロントマター
// @test: tests/ssg-core/pageData.test.js
/**
 * フロントマターの中身を1行ずつ読み、キーと値のオブジェクトにする
 * @param {string} data - 区切りを除いたフロントマターの中身
 * @returns {Object<string, unknown>} フィールドの値
 */
const parseMetaData = (data) => {
  const metaData = {}
  let isYamlArray = false
  let key, value
  const lines = data.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (isYamlArray) {
      if (line.trim() === '') {
        // 項目の間の空行ではリストを終わらせない
        continue
      }
      const itemMatch = line.match(YAML_LIST_ITEM_REGEXP)
      if (itemMatch) {
        const rawItem = itemMatch[1].trim()
        let item
        try {
          item = JSON.parse(rawItem)
        } catch (e) {
          item = isSingleQuoted(rawItem) ? rawItem.slice(1, -1) : rawItem
        }
        metaData[key].push(item)
        continue
      } else {
        isYamlArray = false
      }
    }
    const match = line.match(METADATA_KEY_REGEXP)
    if (!match) {
      continue
    }
    key = match[1]
    value = line.slice(line.indexOf(':') + 1).trim()
    if (value === '' && YAML_LIST_ITEM_REGEXP.test(nextNonBlankLine(lines, i + 1))) {
      metaData[key] = []
      isYamlArray = true
      continue
    }
    try {
      value = JSON.parse(value)
    } catch (e) {
      if (value.startsWith('"') && !hasUnescapedQuote(value, 1)) {
        // 複数行文字列の開始。閉じられないまま末尾に達したら、この行だけの文字列として残す
        const endIndex = findMultilineStringEnd(lines, i + 1)
        if (endIndex !== -1) {
          value = parseMultilineString([value, ...lines.slice(i + 1, endIndex + 1)].join('\n'))
          i = endIndex
        }
      } else if (value.startsWith('[') || value.startsWith('{')) {
        // 複数行の JSON。読めないまま次のキーか末尾に来たら、この行だけの文字列として残す
        const multiline = readMultilineJson(lines, i, value)
        if (multiline) {
          value = multiline.value
          i = multiline.endIndex
        }
      } else if (isSingleQuoted(value)) {
        value = value.slice(1, -1)
      } else {
        value = resolveConfigReference(value)
      }
    }
    metaData[key] = value
  }
  return metaData
}

// @vocab: フロントマター解析器
// @test: tests/ssg-core/pageData.test.js
/**
 * 記事の文字列から frontmatter 部を解析し、フィールドの値を取り出す
 * @param {string} content - frontmatter を含む記事の文字列
 * @returns {Object<string, unknown>} frontmatter のフィールド値（frontmatter がなければ空オブジェクト）
 */
export const parseFrontmatter = (content) => {
  const matched = splitFrontmatter(content)
  return matched ? parseMetaData(matched.variables) : {}
}

export default makePageData
