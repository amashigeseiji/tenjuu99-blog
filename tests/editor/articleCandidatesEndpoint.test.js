import { describe, it } from 'node:test'
import assert from 'node:assert'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import nodePath from 'node:path'
import { collectArticleCandidates, get, path } from '../../packages/editor/server/get_article_candidates.js'

/** 記事を置いた一時的な置き場所を作る */
const makePageDir = (t, files) => {
  const dir = mkdtempSync(nodePath.join(tmpdir(), 'article-candidates-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(nodePath.dirname(nodePath.join(dir, name)), { recursive: true })
    writeFileSync(nodePath.join(dir, name), content)
  }
  return dir
}

describe('記事候補エンドポイント は 記事の題名とリンク先の一覧を返すことができる', () => {
  it('記事ごとに、題名・パス・サイト上の宛先を挙げる', (t) => {
    const dir = makePageDir(t, {
      'post/1.md': '---\ntitle: はじめに\n---\n本文',
      'book/index.md': '---\ntitle: 本の一覧\n---\n',
      'rss.md': '---\next: xml\n---\n',
      'cover.png': '記事でないファイル',
    })
    assert.deepStrictEqual(collectArticleCandidates(dir), [
      { title: '本の一覧', path: 'book/index', url: '/book/' },
      { title: 'はじめに', path: 'post/1', url: '/post/1' },
      { title: 'rss', path: 'rss', url: '/rss.xml' },
    ])
  })
  it('HTML 以外の index は、末尾 `/` にせず拡張子つきの宛先で挙げる', (t) => {
    const dir = makePageDir(t, { 'feed/index.md': '---\ntitle: フィード\next: xml\n---\n' })
    assert.deepStrictEqual(collectArticleCandidates(dir), [
      { title: 'フィード', path: 'feed/index', url: '/feed/index.xml' },
    ])
  })
  it('題名の無い記事は、パスを題名の代わりにする', (t) => {
    const dir = makePageDir(t, { 'post/untitled.md': '題名を書いていない記事' })
    assert.deepStrictEqual(collectArticleCandidates(dir), [
      { title: 'post/untitled', path: 'post/untitled', url: '/post/untitled' },
    ])
  })
  it('書き換えたばかりの題名や、増えたばかりの記事も挙がる', (t) => {
    const dir = makePageDir(t, { 'a.md': '---\ntitle: 古い題名\n---\n' })
    assert.deepStrictEqual(collectArticleCandidates(dir).map(a => a.title), ['古い題名'])
    writeFileSync(nodePath.join(dir, 'a.md'), '---\ntitle: 新しい題名\n---\n')
    writeFileSync(nodePath.join(dir, 'b.md'), '---\ntitle: 増えた記事\n---\n')
    assert.deepStrictEqual(collectArticleCandidates(dir).map(a => a.title), ['新しい題名', '増えた記事'])
  })
  it('サイトに出さない記事は挙げない', (t) => {
    const dir = makePageDir(t, { 'hidden.md': '---\ntitle: 出さない\ndistribute: false\n---\n' })
    assert.deepStrictEqual(collectArticleCandidates(dir), [])
  })
  it('/get_article_candidates は articles を持つJSONを応答する', async () => {
    assert.strictEqual(path, '/get_article_candidates')
    const res = { writeHead(status) { res.statusCode = status }, end(str) { res.body = JSON.parse(str) } }
    assert.strictEqual(await get({ url: path }, res), true)
    assert.strictEqual(res.statusCode, 200)
    assert.ok(Array.isArray(res.body.articles))
  })
})
