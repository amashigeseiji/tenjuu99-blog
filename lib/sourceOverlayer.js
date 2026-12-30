import fs from 'node:fs'

/**
 * @vocab ソース重ね合わせ器
 * @test tests/ssg-core/sourceOverlayer.test.js
 * @param {import('./templateSetFetcher.js').TemplateSet} templateSet 取り寄せたテンプレート一式
 * @param {string} stagingDir ビルドの材料を集める場所
 * @returns {void}
 */
export function overlay(templateSet, stagingDir) {
  fs.cpSync(templateSet.dir, stagingDir, { recursive: true, force: true })
}
