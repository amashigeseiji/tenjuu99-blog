import { describe, it } from 'node:test'
import assert from 'node:assert'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { read, currentVersion, localLocation, unreachableReason } from '../../lib/templateSourceReader.js'
import { createFakeGitHubSource } from './fixtures/fakeGitHubSource.js'

/**
 * パス → 内容 の表からディレクトリを作る。
 * @param {string} prefix
 * @param {Record<string, string>} files
 * @returns {string}
 */
const makeDir = (prefix, files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    fs.writeFileSync(path.join(dir, name), content)
  }
  return dir
}

/**
 * ディレクトリの中身を パス → 内容 の表にする（置き場が変わっていないことの比較用）。
 * @param {string} dir
 * @returns {Record<string, string>}
 */
const snapshot = (dir) => Object.fromEntries(
  fs.readdirSync(dir, { recursive: true })
    .filter(f => fs.statSync(path.join(dir, f)).isFile())
    .sort()
    .map(f => [f, fs.readFileSync(path.join(dir, f), 'utf8')])
)

describe('置き場読み取り口は、置き場の内容を書き換えずに読める', () => {
  it('手元のファイルシステム上の置き場の内容を、写し先に同じ配置で読み出す', async () => {
    const source = makeDir('source-', { 'template/default.html': 'maker', 'css/main.css': 'body{}', 'blog.json': '{"helper":"tool.js"}' })
    const contentRoot = makeDir('root-', {})
    const destination = path.join(contentRoot, 'out')

    await read({ means: 'local', path: source }, destination, { contentRoot })

    assert.deepStrictEqual(snapshot(destination), snapshot(source))
    for (const d of [source, contentRoot]) fs.rmSync(d, { recursive: true })
  })

  it('手元の置き場の相対指定は、コンテンツルートを基準に読む', async () => {
    const parent = makeDir('parent-', { 'look/template/default.html': 'maker', 'site/blog.json': '{}' })
    const contentRoot = path.join(parent, 'site')

    await read({ means: 'local', path: '../look' }, path.join(contentRoot, 'out'), { contentRoot })

    assert.strictEqual(fs.readFileSync(path.join(contentRoot, 'out/template/default.html'), 'utf8'), 'maker')
    fs.rmSync(parent, { recursive: true })
  })

  it('手元の置き場を読んでも、置き場の内容は変わらない', async () => {
    const source = makeDir('source-', { 'template/default.html': 'maker', '.git/HEAD': 'ref: refs/heads/main' })
    const contentRoot = makeDir('root-', {})
    const before = snapshot(source)

    await read({ means: 'local', path: source }, path.join(contentRoot, 'out'), { contentRoot })

    assert.deepStrictEqual(snapshot(source), before)
    assert.ok(!fs.existsSync(path.join(contentRoot, 'out/.git')), '置き場の管理用の領域は写さない')
    for (const d of [source, contentRoot]) fs.rmSync(d, { recursive: true })
  })

  it('手元の置き場が見つからないときは、誤りにする', async () => {
    const contentRoot = makeDir('root-', {})
    await assert.rejects(
      read({ means: 'local', path: './no-such' }, path.join(contentRoot, 'out'), { contentRoot }),
      /置き場が見つかりません/,
    )
    fs.rmSync(contentRoot, { recursive: true })
  })

  it('GitHub の置き場の内容を、写し先に同じ配置で読み出す', async () => {
    const files = { 'template/default.html': 'maker', 'helper/tool.js': 'export const tool = () => 1' }
    const source = createFakeGitHubSource(files)
    const contentRoot = makeDir('root-', {})
    const destination = path.join(contentRoot, 'out')

    await read(
      source.designation(),
      destination,
      { contentRoot, fetch: source.fetch, credentialProvider: async () => ({ token: 't' }) },
    )

    assert.deepStrictEqual(snapshot(destination), files)
    fs.rmSync(contentRoot, { recursive: true })
  })

  it('GitHub の置き場には、読む通信しか送らない', async () => {
    const source = createFakeGitHubSource({ 'template/default.html': 'maker' })
    const contentRoot = makeDir('root-', {})

    await read(
      source.designation(),
      path.join(contentRoot, 'out'),
      { contentRoot, fetch: source.fetch, credentialProvider: async () => ({ token: 't' }) },
    )

    assert.ok(source.calls.length > 0)
    assert.ok(source.calls.every(c => c.method === 'GET'), JSON.stringify(source.calls))
    fs.rmSync(contentRoot, { recursive: true })
  })

  it('GitHub の置き場を読むと、読んだ内容の版が分かる', async () => {
    const source = createFakeGitHubSource({ 'template/default.html': 'maker' })
    const contentRoot = makeDir('root-', {})
    const options = { contentRoot, fetch: source.fetch, credentialProvider: async () => ({ token: 't' }) }

    const version = await read(source.designation(), path.join(contentRoot, 'out'), options)

    assert.strictEqual(version, source.version())
    fs.rmSync(contentRoot, { recursive: true })
  })

  it('GitHub の置き場のいまの版は、内容を読まずに一度の通信で確かめられる', async () => {
    const source = createFakeGitHubSource({ 'template/default.html': 'maker', 'css/main.css': 'body{}' })
    const contentRoot = makeDir('root-', {})
    const options = { contentRoot, fetch: source.fetch, credentialProvider: async () => ({ token: 't' }) }

    const before = await currentVersion(source.designation(), options)
    source.update({ 'template/default.html': 'maker v2' })
    const after = await currentVersion(source.designation(), options)

    assert.strictEqual(before, 'commit1')
    assert.strictEqual(after, 'commit2')
    assert.strictEqual(source.calls.length, 2)
    assert.ok(source.calls.every(c => c.method === 'GET' && c.path.startsWith('ref/')), JSON.stringify(source.calls))
    fs.rmSync(contentRoot, { recursive: true })
  })

  it('手元の置き場には版が無い（読むたびに内容を読む）', async () => {
    const source = makeDir('source-', { 'template/default.html': 'maker' })
    const contentRoot = makeDir('root-', {})

    assert.strictEqual(await currentVersion({ means: 'local', path: source }, { contentRoot }), null)
    assert.strictEqual(await read({ means: 'local', path: source }, path.join(contentRoot, 'out'), { contentRoot }), null)
    for (const d of [source, contentRoot]) fs.rmSync(d, { recursive: true })
  })

  it('手元の置き場の場所が分かる（相対指定はコンテンツルートを基準にする）', () => {
    const contentRoot = path.join(os.tmpdir(), 'content-root')

    assert.strictEqual(localLocation({ means: 'local', path: '../look' }, { contentRoot }), path.join(os.tmpdir(), 'look'))
    assert.strictEqual(localLocation({ means: 'local', path: '/abs/look' }, { contentRoot }), '/abs/look')
  })

  it('手元に無い置き場（GitHub）には、手元の場所が無い', () => {
    const designation = { means: 'github', github: { owner: 'o', repo: 'r' } }

    assert.strictEqual(localLocation(designation, { contentRoot: os.tmpdir() }), null)
  })
})

describe('置き場読み取り口は、読めなかったわけを、届かない理由の種類として伝えられる', () => {
  /**
   * GitHub の置き場を読もうとして出た誤りを受け取る。
   * @param {{ fetch: typeof fetch, token?: string|null }} how
   * @returns {Promise<unknown>}
   */
  const failureOf = async ({ fetch, token = 't' }) => {
    const contentRoot = makeDir('root-', {})
    const source = createFakeGitHubSource({ 'template/default.html': 'maker' })
    try {
      await read(source.designation(), path.join(contentRoot, 'out'), {
        contentRoot, fetch, credentialProvider: async () => (token ? { token } : null),
      })
      return null
    } catch (e) {
      return e
    } finally {
      fs.rmSync(contentRoot, { recursive: true })
    }
  }
  const respond = (status, message) => async () => new Response(JSON.stringify({ message }), { status })

  it('通信できなかったときは「通信できない」', async () => {
    const error = await failureOf({ fetch: async () => { throw new Error('ENOTFOUND') } })
    assert.strictEqual(unreachableReason(error), 'offline')
  })

  it('認証情報が無いときは「認証情報が無い」', async () => {
    const error = await failureOf({ fetch: respond(200, ''), token: null })
    assert.strictEqual(unreachableReason(error), 'noCredential')
  })

  it('認証情報が通らないときは「認証情報が通らない」', async () => {
    const error = await failureOf({ fetch: respond(401, 'Bad credentials') })
    assert.strictEqual(unreachableReason(error), 'unauthorized')
  })

  it('GitHub の置き場が見つからないときは「置き場が見つからない」', async () => {
    const error = await failureOf({ fetch: respond(404, 'Not Found') })
    assert.strictEqual(unreachableReason(error), 'notFound')
  })

  it('手元の置き場が見つからないときも「置き場が見つからない」', async () => {
    const contentRoot = makeDir('root-', {})
    const error = await read({ means: 'local', path: './no-such' }, path.join(contentRoot, 'out'), { contentRoot }).catch(e => e)
    assert.strictEqual(unreachableReason(error), 'notFound')
    fs.rmSync(contentRoot, { recursive: true })
  })

  it('置き場が応じたが読めなかったときは「その他」', async () => {
    const error = await failureOf({ fetch: respond(500, 'boom') })
    assert.strictEqual(unreachableReason(error), 'other')
  })

  it('置き場に届かないこと以外の誤りには、理由を付けない', () => {
    assert.strictEqual(unreachableReason(new TypeError('x is not a function')), null)
  })
})
