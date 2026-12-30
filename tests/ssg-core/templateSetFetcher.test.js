import { describe, it } from 'node:test'
import assert from 'node:assert'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fetch, refresh, open, shouldStop, defaultTemplateSetLocation } from '../../lib/templateSetFetcher.js'
import { createFakeGitHubSource } from './fixtures/fakeGitHubSource.js'

/**
 * パス → 内容 の表をディレクトリに書く。
 * @param {string} dir
 * @param {Record<string, string>} files
 * @returns {void}
 */
const writeFiles = (dir, files) => {
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    fs.writeFileSync(path.join(dir, name), content)
  }
}

/**
 * 置き場と、原稿だけを持つコンテンツルートを並べて作る。
 * @param {Record<string, string>} sourceFiles
 * @returns {{ parent: string, source: string, contentRoot: string, designation: { means: 'local', path: string } }}
 */
const setup = (sourceFiles) => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'fetcher-'))
  const source = path.join(parent, 'look')
  const contentRoot = path.join(parent, 'site')
  writeFiles(source, sourceFiles)
  writeFiles(contentRoot, { 'blog.json': '{"template_source":{"path":"../look"}}', 'src/pages/index.md': '# hi' })
  return { parent, source, contentRoot, designation: { means: 'local', path: '../look' } }
}

describe('テンプレート取り寄せ器は、指定された置き場のテンプレート一式を、作成者の持ち物の外に取り寄せられる', () => {
  it('置き場の資材と、テンプレートに結びついた設定が、テンプレート一式として手に入る', async () => {
    const { parent, contentRoot, designation } = setup({
      'template/default.html': 'maker',
      'blog.json': '{"helper":"tool.js"}',
    })
    const destination = defaultTemplateSetLocation(contentRoot)

    const set = await fetch(designation, destination, { contentRoot })

    assert.strictEqual(set.dir, destination)
    assert.strictEqual(fs.readFileSync(path.join(set.dir, 'template/default.html'), 'utf8'), 'maker')
    assert.deepStrictEqual(set.config, { helper: 'tool.js' })
    fs.rmSync(parent, { recursive: true })
  })

  it('置き場に設定が無いテンプレート一式は、空の設定になる', async () => {
    const { parent, contentRoot, designation } = setup({ 'template/default.html': 'maker' })
    const set = await fetch(designation, defaultTemplateSetLocation(contentRoot), { contentRoot })
    assert.deepStrictEqual(set.config, {})
    fs.rmSync(parent, { recursive: true })
  })

  it('取り寄せても、原稿の範囲にテンプレートのファイルは増えない', async () => {
    const { parent, contentRoot, designation } = setup({ 'template/default.html': 'maker', 'css/main.css': 'body{}' })
    const srcDir = path.join(contentRoot, 'src')
    const before = fs.readdirSync(srcDir, { recursive: true }).sort()

    const destination = defaultTemplateSetLocation(contentRoot)
    await fetch(designation, destination, { contentRoot })

    assert.deepStrictEqual(fs.readdirSync(srcDir, { recursive: true }).sort(), before)
    assert.ok(path.relative(srcDir, destination).startsWith('..'), '取り寄せ先は原稿の範囲の外')
    fs.rmSync(parent, { recursive: true })
  })
})

describe('テンプレート取り寄せ器は、開くたびに、置き場の最新のテンプレート一式に置き換えられる', () => {
  it('置き場が更新されたあとで置き換えると、更新後の内容になる', async () => {
    const { parent, source, contentRoot, designation } = setup({ 'template/default.html': 'v1', 'blog.json': '{"helper":"a.js"}' })
    const destination = defaultTemplateSetLocation(contentRoot)
    await refresh(designation, destination, { contentRoot })

    writeFiles(source, { 'template/default.html': 'v2', 'blog.json': '{"helper":"b.js"}' })
    const set = await refresh(designation, destination, { contentRoot })

    assert.strictEqual(fs.readFileSync(path.join(destination, 'template/default.html'), 'utf8'), 'v2')
    assert.deepStrictEqual(set.config, { helper: 'b.js' })
    fs.rmSync(parent, { recursive: true })
  })

  it('置き場から消えたファイルは、取り寄せ先にも残らない', async () => {
    const { parent, source, contentRoot, designation } = setup({ 'template/default.html': 'v1', 'template/old.html': 'old' })
    const destination = defaultTemplateSetLocation(contentRoot)
    await refresh(designation, destination, { contentRoot })

    fs.rmSync(path.join(source, 'template/old.html'))
    await refresh(designation, destination, { contentRoot })

    assert.ok(!fs.existsSync(path.join(destination, 'template/old.html')))
    assert.ok(fs.existsSync(path.join(destination, 'template/default.html')))
    fs.rmSync(parent, { recursive: true })
  })

  it('置き場を読めなかったときは、前に取り寄せたテンプレート一式がそのまま残る', async () => {
    const { parent, source, contentRoot, designation } = setup({ 'template/default.html': 'v1' })
    const destination = defaultTemplateSetLocation(contentRoot)
    await refresh(designation, destination, { contentRoot })

    fs.rmSync(source, { recursive: true })
    await assert.rejects(refresh(designation, destination, { contentRoot }))

    assert.strictEqual(fs.readFileSync(path.join(destination, 'template/default.html'), 'utf8'), 'v1')
    assert.ok(!fs.existsSync(`${destination}.incoming`))
    fs.rmSync(parent, { recursive: true })
  })

  it('取り寄せた設定が壊れているときは、入れ替えずに、前に取り寄せたテンプレート一式がそのまま残る', async () => {
    const { parent, source, contentRoot, designation } = setup({ 'template/default.html': 'v1', 'blog.json': '{"helper":"a.js"}' })
    const destination = defaultTemplateSetLocation(contentRoot)
    await refresh(designation, destination, { contentRoot })

    writeFiles(source, { 'template/default.html': 'v2', 'blog.json': '{"helper":' })
    await assert.rejects(refresh(designation, destination, { contentRoot }))

    assert.strictEqual(fs.readFileSync(path.join(destination, 'template/default.html'), 'utf8'), 'v1')
    assert.strictEqual(fs.readFileSync(path.join(destination, 'blog.json'), 'utf8'), '{"helper":"a.js"}')
    assert.ok(!fs.existsSync(`${destination}.incoming`))
    fs.rmSync(parent, { recursive: true })
  })

  describe('版のある置き場（GitHub）では、版が変わっていなければ取り直さない', () => {
    /**
     * GitHub の置き場を指定したコンテンツルートを作る。
     * @param {Record<string, string>} files
     */
    const setupGitHub = (files) => {
      const contentRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fetcher-gh-'))
      const source = createFakeGitHubSource(files)
      const options = { contentRoot, fetch: source.fetch, credentialProvider: async () => ({ token: 't' }) }
      return { contentRoot, source, options, destination: defaultTemplateSetLocation(contentRoot) }
    }
    const blobCalls = (source) => source.calls.filter(c => c.path.startsWith('blobs/'))

    it('版が変わっていなければ、版を一度確かめるだけで、前に取り寄せた一式をそのまま使う', async () => {
      const { contentRoot, source, options, destination } = setupGitHub({ 'template/default.html': 'v1', 'blog.json': '{"helper":"a.js"}' })
      await refresh(source.designation(), destination, options)
      source.calls.length = 0

      const set = await refresh(source.designation(), destination, options)

      assert.deepStrictEqual(source.calls.map(c => c.path), ['ref/heads/main'])
      assert.strictEqual(fs.readFileSync(path.join(set.dir, 'template/default.html'), 'utf8'), 'v1')
      assert.deepStrictEqual(set.config, { helper: 'a.js' })
      fs.rmSync(contentRoot, { recursive: true })
    })

    it('版が進んでいれば、最新の内容に置き換える', async () => {
      const { contentRoot, source, options, destination } = setupGitHub({ 'template/default.html': 'v1', 'template/old.html': 'old' })
      await refresh(source.designation(), destination, options)

      source.update({ 'template/default.html': 'v2' })
      await refresh(source.designation(), destination, options)

      assert.strictEqual(fs.readFileSync(path.join(destination, 'template/default.html'), 'utf8'), 'v2')
      assert.ok(!fs.existsSync(path.join(destination, 'template/old.html')))
      fs.rmSync(contentRoot, { recursive: true })
    })

    it('テンプレートの指定が変わっていれば、版が同じでも取り直す', async () => {
      const { contentRoot, source, options, destination } = setupGitHub({ 'template/default.html': 'v1' })
      await refresh(source.designation('main'), destination, options)
      source.calls.length = 0

      await refresh(source.designation('release'), destination, options)

      assert.ok(blobCalls(source).length > 0)
      fs.rmSync(contentRoot, { recursive: true })
    })

    it('取り寄せ先が失われていれば、版が同じでも取り直す', async () => {
      const { contentRoot, source, options, destination } = setupGitHub({ 'template/default.html': 'v1' })
      await refresh(source.designation(), destination, options)
      fs.rmSync(destination, { recursive: true })

      await refresh(source.designation(), destination, options)

      assert.strictEqual(fs.readFileSync(path.join(destination, 'template/default.html'), 'utf8'), 'v1')
      fs.rmSync(contentRoot, { recursive: true })
    })
  })
})

describe('テンプレート取り寄せ器は、置き場に届かないとき、止まらずに、取り寄せ状態を届かない理由つきで返せる', () => {
  it('置き場に届いたときは「最新」で、理由は無い', async () => {
    const { parent, contentRoot, designation } = setup({ 'template/default.html': 'v1' })
    const destination = defaultTemplateSetLocation(contentRoot)

    const opened = await open(designation, destination, { contentRoot })

    assert.deepStrictEqual(opened.availability, { state: 'latest', reason: null })
    assert.strictEqual(fs.readFileSync(path.join(opened.templateSet.dir, 'template/default.html'), 'utf8'), 'v1')
    fs.rmSync(parent, { recursive: true })
  })

  it('届かないとき、前に取り寄せた一式があれば「前のまま」で、その一式と理由を返す', async () => {
    const { parent, source, contentRoot, designation } = setup({ 'template/default.html': 'v1', 'blog.json': '{"helper":"tool.js"}' })
    const destination = defaultTemplateSetLocation(contentRoot)
    await open(designation, destination, { contentRoot })

    fs.rmSync(source, { recursive: true })
    const opened = await open(designation, destination, { contentRoot })

    assert.deepStrictEqual([opened.availability.state, opened.availability.reason], ['previous', 'notFound'])
    assert.strictEqual(fs.readFileSync(path.join(opened.templateSet.dir, 'template/default.html'), 'utf8'), 'v1')
    assert.deepStrictEqual(opened.templateSet.config, { helper: 'tool.js' })
    fs.rmSync(parent, { recursive: true })
  })

  it('届かないとき、前に取り寄せた一式が無ければ「なし」で、一式は無く、理由を返す', async () => {
    const { parent, source, contentRoot, designation } = setup({ 'template/default.html': 'v1' })
    fs.rmSync(source, { recursive: true })

    const opened = await open(designation, defaultTemplateSetLocation(contentRoot), { contentRoot })

    assert.deepStrictEqual([opened.availability.state, opened.availability.reason], ['none', 'notFound'])
    assert.strictEqual(opened.templateSet, null)
    fs.rmSync(parent, { recursive: true })
  })

  it('前に取り寄せた一式が別の指定のものなら、使わずに「なし」にする', async () => {
    const { parent, contentRoot, designation } = setup({ 'template/default.html': 'v1' })
    const destination = defaultTemplateSetLocation(contentRoot)
    await open(designation, destination, { contentRoot })

    const opened = await open({ means: 'local', path: '../another' }, destination, { contentRoot })

    assert.deepStrictEqual([opened.availability.state, opened.availability.reason], ['none', 'notFound'])
    assert.strictEqual(opened.templateSet, null)
    fs.rmSync(parent, { recursive: true })
  })

  it('版のある置き場（GitHub）と通信できないときも、前に取り寄せた一式で「前のまま」になる', async () => {
    const contentRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fetcher-gh-'))
    const source = createFakeGitHubSource({ 'template/default.html': 'v1' })
    const destination = defaultTemplateSetLocation(contentRoot)
    const credentialProvider = async () => ({ token: 't' })
    await open(source.designation(), destination, { contentRoot, fetch: source.fetch, credentialProvider })

    const offline = async () => { throw new Error('ENOTFOUND') }
    const opened = await open(source.designation(), destination, { contentRoot, fetch: offline, credentialProvider })

    assert.deepStrictEqual([opened.availability.state, opened.availability.reason], ['previous', 'offline'])
    assert.strictEqual(fs.readFileSync(path.join(opened.templateSet.dir, 'template/default.html'), 'utf8'), 'v1')
    fs.rmSync(contentRoot, { recursive: true })
  })

  it('取り寄せた設定が壊れているとき、前に取り寄せた一式があれば「前のまま」で、理由は「その他」', async () => {
    const { parent, source, contentRoot, designation } = setup({ 'template/default.html': 'v1', 'blog.json': '{"helper":"tool.js"}' })
    const destination = defaultTemplateSetLocation(contentRoot)
    await open(designation, destination, { contentRoot })

    writeFiles(source, { 'template/default.html': 'v2', 'blog.json': '{"helper":' })
    const opened = await open(designation, destination, { contentRoot })

    assert.deepStrictEqual([opened.availability.state, opened.availability.reason], ['previous', 'other'])
    assert.strictEqual(fs.readFileSync(path.join(opened.templateSet.dir, 'template/default.html'), 'utf8'), 'v1')
    assert.deepStrictEqual(opened.templateSet.config, { helper: 'tool.js' })
    fs.rmSync(parent, { recursive: true })
  })

  it('取り寄せた設定が壊れているとき、前に取り寄せた一式が無ければ「なし」で、理由は「その他」', async () => {
    const { parent, contentRoot, designation } = setup({ 'template/default.html': 'v1', 'blog.json': '{"helper":' })
    const destination = defaultTemplateSetLocation(contentRoot)

    const opened = await open(designation, destination, { contentRoot })

    assert.deepStrictEqual([opened.availability.state, opened.availability.reason], ['none', 'other'])
    assert.strictEqual(opened.templateSet, null)
    assert.ok(!fs.existsSync(destination))
    fs.rmSync(parent, { recursive: true })
  })

  it('置き場に届かないこと以外の誤りは、そのまま誤りにする', async () => {
    const { parent, contentRoot } = setup({ 'template/default.html': 'v1' })
    await assert.rejects(open({ means: 'unknown-means' }, defaultTemplateSetLocation(contentRoot), { contentRoot }))
    fs.rmSync(parent, { recursive: true })
  })
})

describe('テンプレート取り寄せ器は、取り寄せ状態から、開くこと・ビルドすることを止めるべきかを答えられる', () => {
  const latest = { state: 'latest', reason: null }
  const previous = { state: 'previous', reason: 'offline' }
  const none = { state: 'none', reason: 'noCredential' }

  it('開くとき: 一式が無い（なし）ときだけ止める。前のままなら開ける', () => {
    assert.strictEqual(shouldStop('open', latest), false)
    assert.strictEqual(shouldStop('open', previous), false)
    assert.strictEqual(shouldStop('open', none), true)
  })

  it('ビルドするとき: 最新でなければ止める（古い・テンプレートなしのサイトを黙って作らない）', () => {
    assert.strictEqual(shouldStop('build', latest), false)
    assert.strictEqual(shouldStop('build', previous), true)
    assert.strictEqual(shouldStop('build', none), true)
  })

  it('テンプレートの指定が無いコンテンツルート（取り寄せ状態が無い）では、どちらも止めない', () => {
    assert.strictEqual(shouldStop('open', null), false)
    assert.strictEqual(shouldStop('build', null), false)
  })

  it('知らない使い方を聞かれたら、誤りにする', () => {
    assert.throws(() => shouldStop('publish', latest))
  })
})
