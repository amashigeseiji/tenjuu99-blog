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

// @vocab: フロントマター
// @test: tests/ssg-core/pageData.test.js
const parseMetaData = (data) => {
  const metaData = {}
  let isStringContinue = false
  let isYamlArray = false
  let key, value
  const lines = data.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (isYamlArray) {
      const itemMatch = line.match(/^\s+-\s+(.+)/)
      if (itemMatch) {
        const rawItem = itemMatch[1].trim()
        let item
        try {
          item = JSON.parse(rawItem)
        } catch (e) {
          item = rawItem.replace(/^'|'$/g, '')
        }
        metaData[key].push(item)
        continue
      } else {
        isYamlArray = false
      }
    }
    if (!isStringContinue) {
      const match = line.match(METADATA_KEY_REGEXP)
      if (match) {
        key = match[1]
        value = line.slice(line.indexOf(':') + 1).trim()
        const nextLine = lines[i + 1] || ''
        if (value === '' && nextLine.match(/^\s+-\s+/)) {
          metaData[key] = []
          isYamlArray = true
          continue
        }
        try {
          value = JSON.parse(value)
        } catch (e) {
          if (value.startsWith('config.')) {
            const envName = value.split('.').pop()
            value = config[envName]
          }
        }
        metaData[key] = value
        if (typeof value === 'string' && value.indexOf('"') === 0) {
          isStringContinue = true
        }
      }
    } else if (key) {
      metaData[key] = `${metaData[key]}\n${line}`
      if (line.trim().match(/"$/)) {
        isStringContinue = false
        metaData[key] = metaData[key].trim().replace(/^"([^"]+)"$/i, '$1')
      }
    }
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
