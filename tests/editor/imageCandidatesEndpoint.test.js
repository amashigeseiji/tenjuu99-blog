import { describe, it } from 'node:test'
import assert from 'node:assert'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import nodePath from 'node:path'
import { collectImageCandidates, get, path } from '../../packages/editor/server/get_image_candidates.js'

describe('画像候補エンドポイント は サイトにある画像の一覧を返すことができる', () => {
  it('置き場所の画像を、階層をたどって、本文に書く宛先つきで挙げる', (t) => {
    const dir = mkdtempSync(nodePath.join(tmpdir(), 'image-candidates-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    mkdirSync(nodePath.join(dir, 'book'))
    writeFileSync(nodePath.join(dir, 'shiba.jpeg'), '')
    writeFileSync(nodePath.join(dir, 'book', 'cover.png'), '')
    writeFileSync(nodePath.join(dir, 'memo.txt'), '')
    assert.deepStrictEqual(collectImageCandidates(dir), [
      { path: 'book/cover.png', url: '/image/book/cover.png' },
      { path: 'shiba.jpeg', url: '/image/shiba.jpeg' },
    ])
  })
  it('置き場所が無ければ、空の一覧を返す', () => {
    assert.deepStrictEqual(collectImageCandidates('/no/such/dir'), [])
  })
  it('/get_image_candidates は images を持つJSONを応答する', async () => {
    assert.strictEqual(path, '/get_image_candidates')
    const res = { writeHead(status) { res.statusCode = status }, end(str) { res.body = JSON.parse(str) } }
    assert.strictEqual(await get({ url: path }, res), true)
    assert.strictEqual(res.statusCode, 200)
    assert.ok(Array.isArray(res.body.images))
  })
})
