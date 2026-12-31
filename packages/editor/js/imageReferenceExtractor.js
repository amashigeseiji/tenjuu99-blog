
/**
 * @vocab: 画像参照
 * @test: tests/editor/imageReference.test.js
 * @typedef {string} ImageReference 記事が参照する画像のローカルパス（本文・frontmatter いずれの経路も同じ形）
 */

import { decodeDestination } from './destinationEncoder.js'

const MARKDOWN_IMAGE_REGEXP = /!\[.*?\]\(([^\s)]+)/g
const IMG_TAG_REGEXP = /<img\s[^>]*?src=["']([^"']+)["']/gi

const SCHEME_REGEXP = /^[a-zA-Z][a-zA-Z\d+.-]*:/

/**
 * @param {string} url
 * @returns {boolean} スキーム付きURL（http:, data:, blob: 等）でもプロトコル相対URL（//〜）でもなければ true
 */
export const isLocalPath = (url) => !SCHEME_REGEXP.test(url) && !url.startsWith('//')

/**
 * @vocab: 画像参照抽出器
 * @test tests/editor/publish.test.js
 * @test tests/editor/imageReference.test.js
 * @param {string} markdownContent - Markdown テキスト
 * @returns {ImageReference[]} 本文画像参照（Markdown 画像記法・img タグ）のローカル画像パスの配列。#宛先エンコーダー で直された宛先は、もとのパスに戻して返す
 */
export function extractImageReferences(markdownContent) {
  const paths = []
  for (const regex of [MARKDOWN_IMAGE_REGEXP, IMG_TAG_REGEXP]) {
    let match
    while ((match = regex.exec(markdownContent)) !== null) {
      const url = match[1]
      if (isLocalPath(url)) {
        // 本文には記法を壊さない形に直した宛先が書かれていることがある。照らす相手は画像のパスなので、戻して返す
        paths.push(decodeDestination(url))
      }
    }
  }
  return paths
}
