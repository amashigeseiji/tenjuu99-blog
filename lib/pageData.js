"use strict"
import config from './config.js'

// 正規表現をモジュールレベルでキャッシュ
const FRONTMATTER_REGEXP = /^(<!|-)--(?<variables>[\s\S]*?)--(-|>)/
const METADATA_KEY_REGEXP = /^([a-zA-Z\d_-]+):/

// 文字列として扱うフィールド
const STRING_FIELDS = ['url', 'title', 'description', 'og_description', 'template', 'ext']
// 真偽値として扱うフィールド
const BOOLEAN_FIELDS = ['preview', 'index', 'noindex', 'distribute']

/**
 * フロントマターの値をマージしたページ情報について、文字列・真偽値のフィールドの型を揃える。
 * - 文字列のフィールド: 数値・真偽値は文字列にする。null / undefined はデフォルト値にする。
 *   配列・オブジェクトはそのまま残す（`url` だけは後続の処理が文字列を前提にするのでデフォルト値にする）
 * - 真偽値のフィールド: 文字列の true / false（大文字小文字・前後の空白は無視）を真偽値にする。
 *   それ以外の値はそのまま残す
 * @param {Object<string, unknown>} data - フロントマターの値をマージしたページ情報（書き換える）
 * @param {Object<string, unknown>} defaults - フロントマターをマージする前のデフォルト値
 * @returns {Object<string, unknown>} 型を揃えたページ情報（`data` と同じオブジェクト）
 */
const normalizeFieldTypes = (data, defaults) => {
  for (const field of STRING_FIELDS) {
    const value = data[field]
    if (value === null || value === undefined) {
      data[field] = defaults[field]
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      data[field] = String(value)
    }
  }
  if (typeof data.url !== 'string') {
    data.url = defaults.url
  }
  for (const field of BOOLEAN_FIELDS) {
    const value = data[field]
    if (typeof value !== 'string') {
      continue
    }
    const lowered = value.trim().toLowerCase()
    if (lowered === 'true') {
      data[field] = true
    } else if (lowered === 'false') {
      data[field] = false
    }
  }
  return data
}

/**
 * `url` を `/` で始まる形に揃える。`full_url` と `__output` はこの `url` から導出される。
 * 空文字の `url` は指定なしとみなし、デフォルト値にする
 * @param {string} url - 型を揃えた後の `url`
 * @param {string} defaultUrl - デフォルトの `url`（`/${name}`）
 * @returns {string} `/` で始まる `url`
 */
const normalizeUrl = (url, defaultUrl) => {
  if (url === '') {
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
// @vocab: ページ
const parse = (content, name, ext) => {
  const matched = content.match(FRONTMATTER_REGEXP)
  const markdownReplaced = content.replace(FRONTMATTER_REGEXP, '')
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
  const metaData = parseMetaData(matched.groups.variables)
  const metaDataMerged = normalizeFieldTypes(Object.assign({}, metaDataDefault, metaData), metaDataDefault)
  metaDataMerged.url = normalizeUrl(metaDataMerged.url, metaDataDefault.url)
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
  const matched = content.match(FRONTMATTER_REGEXP)
  return matched ? parseMetaData(matched.groups.variables) : {}
}

export default makePageData
