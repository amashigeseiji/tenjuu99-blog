import nodePath from 'node:path'
import config from '@tenjuu99/blog/lib/config.js'
import { rootDir } from '@tenjuu99/blog/lib/dir.js'
import { scanImages } from './imageScanner.js'
import { createJsonGetHandler } from './handlerFoundation.js'

export const path = '/get_image_candidates'

/**
 * @vocab 画像候補エンドポイント
 * @test tests/editor/imageCandidatesEndpoint.test.js
 * サイトにある画像の一覧を、本文に書くときの宛先つきで挙げる。
 * 公開状態の問い合わせはしない（補完は打鍵のたびに引かれるため、軽さを優先する）。
 * @param {string} imageDir 画像の置き場所
 * @returns {{ path: string, url: string }[]} path は置き場所からの相対パス
 */
export function collectImageCandidates(imageDir) {
  return scanImages(imageDir)
    .sort((a, b) => a.localeCompare(b))
    .map(imagePath => ({ path: imagePath, url: `/image/${imagePath}` }))
}

export const get = createJsonGetHandler('get_image_candidates', async () => {
  const imageDir = nodePath.join(rootDir, config.src_dir, 'image')
  return { body: { images: collectImageCandidates(imageDir) } }
})
