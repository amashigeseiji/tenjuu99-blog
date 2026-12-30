import { describe, it } from 'node:test'
import assert from 'node:assert'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import nodePath from 'node:path'
import { setPublishedReferredBy, getPublishedReferredBy } from '../../packages/editor/server/imageLedger.js'

// ツリー全体は plans/sync-operations/test-tree.md を参照。
// ルート（同期）と publishing コンテキストのノードは tests/publishing/sync.test.js にある。

describe('非公開にするは公開済みの記事をリモートから取り除き、原稿を手元に残せる', () => {
  it('リモートからの除去を公開手段に委ね、結果を返す', async () => {
    const { unpublish } = await import('../../packages/editor/server/changeReflector.js')
    const removed = []
    const means = { remove: async (files) => { removed.push(...files); return { success: true } } }
    const result = await unpublish(['src/pages/post/a.md'], means)
    assert.deepStrictEqual(result, { success: true })
    assert.deepStrictEqual(removed, ['src/pages/post/a.md'])
  })

  it('除去は一操作一場所: ローカルの原稿には関与しない', async () => {
    const { unpublish } = await import('../../packages/editor/server/changeReflector.js')
    const dir = mkdtempSync(nodePath.join(tmpdir(), 'unpublish-'))
    const manuscript = nodePath.join(dir, 'a.md')
    writeFileSync(manuscript, '原稿')
    const means = { remove: async () => ({ success: true }) }
    await unpublish([manuscript], means)
    assert.ok(existsSync(manuscript), '原稿は手元に残る')
  })

  it('公開手段が除去に失敗したときは失敗として伝わる', async () => {
    const { unpublish } = await import('../../packages/editor/server/changeReflector.js')
    const means = { remove: async () => ({ success: false, error: '反映に失敗しました' }) }
    const result = await unpublish(['src/pages/post/a.md'], means)
    assert.strictEqual(result.success, false)
    assert.ok(result.error)
  })

  describe('非公開にするは記事の非公開の成功後に画像公開同期器を呼び出せる', () => {
    it('最後の参照だった画像も道連れにリモートから取り除く', async () => {
      const { handleUnpublish } = await import('../../packages/editor/server/unpublish.js')
      const dir = mkdtempSync(nodePath.join(tmpdir(), 'unpublish-syncer-'))
      const srcDir = nodePath.join(dir, 'src')
      mkdirSync(srcDir, { recursive: true })
      const ledgerPath = nodePath.join(srcDir, 'image-library.json')
      setPublishedReferredBy(ledgerPath, 'image/post/cat.jpg', ['post/hello.md'])
      const removed = []
      const means = {
        remoteState: { existsInRemote: async () => true, diffFromRemote: async () => '' },
        remove: async (files) => { removed.push(...files); return { success: true } }
      }
      await handleUnpublish({ filePath: 'post/hello.md', srcDir, ledgerPath }, means)
      assert.deepStrictEqual(getPublishedReferredBy(ledgerPath, 'image/post/cat.jpg'), [])
      assert.ok(removed.includes(`${srcDir}/image/post/cat.jpg`))
    })

    it('反映（除去）に失敗したときは画像公開同期器を呼び出さない', async () => {
      const { handleUnpublish } = await import('../../packages/editor/server/unpublish.js')
      const dir = mkdtempSync(nodePath.join(tmpdir(), 'unpublish-syncer-fail-'))
      const srcDir = nodePath.join(dir, 'src')
      mkdirSync(srcDir, { recursive: true })
      const ledgerPath = nodePath.join(srcDir, 'image-library.json')
      setPublishedReferredBy(ledgerPath, 'image/post/cat.jpg', ['post/hello.md'])
      const means = {
        remoteState: { existsInRemote: async () => true, diffFromRemote: async () => '' },
        remove: async () => ({ success: false, error: '反映に失敗しました' })
      }
      await handleUnpublish({ filePath: 'post/hello.md', srcDir, ledgerPath }, means)
      assert.deepStrictEqual(getPublishedReferredBy(ledgerPath, 'image/post/cat.jpg'), ['post/hello.md'])
    })

    it('エディタを経ずに公開された記事（台帳に記録がない）がまだ参照している画像は、道連れにしない', async () => {
      const { handlePublish } = await import('../../packages/editor/server/publish.js')
      const { handleUnpublish } = await import('../../packages/editor/server/unpublish.js')
      const dir = mkdtempSync(nodePath.join(tmpdir(), 'unpublish-unrecorded-referrer-'))
      const srcDir = nodePath.join(dir, 'src')
      mkdirSync(nodePath.join(srcDir, 'pages', 'post'), { recursive: true })
      mkdirSync(nodePath.join(srcDir, 'image', 'post'), { recursive: true })
      const ledgerPath = nodePath.join(srcDir, 'image-library.json')
      const content = '本文\n![猫](/image/post/cat.jpg)'
      const articleA = `${srcDir}/pages/post/a.md`
      const articleB = `${srcDir}/pages/post/b.md`
      const image = `${srcDir}/image/post/cat.jpg`
      writeFileSync(image, 'x')
      writeFileSync(articleA, content)
      writeFileSync(articleB, content)
      // 記事 A と画像は、エディタを経ずにすでにリモートに在る（台帳には何も記録されていない）
      const remoteFiles = new Set([articleA, image])
      const means = {
        remoteState: { existsInRemote: async (f) => remoteFiles.has(f), diffFromRemote: async () => '' },
        reflect: async (files) => { files.forEach(f => remoteFiles.add(f)); return { success: true } },
        remove: async (files) => { files.forEach(f => remoteFiles.delete(f)); return { success: true } },
      }

      await handlePublish({ filePath: 'post/b.md', fileContent: content, srcDir, ledgerPath }, means)
      const result = await handleUnpublish({ filePath: 'post/b.md', srcDir, ledgerPath }, means)

      assert.strictEqual(result.success, true)
      assert.strictEqual(remoteFiles.has(articleB), false, '記事 B はリモートから取り除かれる')
      assert.strictEqual(remoteFiles.has(image), true, '記事 A が参照している画像はリモートに残る')
      assert.deepStrictEqual(getPublishedReferredBy(ledgerPath, 'image/post/cat.jpg'), ['post/a.md'])
    })

    it('参照している記事の公開状態を確認できず判断を保留した画像は、warning として伝える（非公開そのものは成功）', async () => {
      const { handleUnpublish } = await import('../../packages/editor/server/unpublish.js')
      const dir = mkdtempSync(nodePath.join(tmpdir(), 'unpublish-deferred-'))
      const srcDir = nodePath.join(dir, 'src')
      mkdirSync(nodePath.join(srcDir, 'pages', 'post'), { recursive: true })
      const ledgerPath = nodePath.join(srcDir, 'image-library.json')
      writeFileSync(`${srcDir}/pages/post/a.md`, '![猫](/image/post/cat.jpg)')
      setPublishedReferredBy(ledgerPath, 'image/post/cat.jpg', ['post/b.md'])
      const removed = []
      const means = {
        remoteState: {
          existsInRemote: async (f) => {
            if (f.endsWith('post/a.md')) throw new Error('リモートを参照できません')
            return true
          },
          diffFromRemote: async () => '',
        },
        remove: async (files) => { removed.push(...files); return { success: true } },
      }
      const result = await handleUnpublish({ filePath: 'post/b.md', srcDir, ledgerPath }, means)
      assert.strictEqual(result.success, true)
      assert.match(result.warning, /image\/post\/cat\.jpg/)
      assert.deepStrictEqual(removed, [`${srcDir}/pages/post/b.md`])
    })

    it('台帳パスを渡さないときは、渡された srcDir から導く', async () => {
      const { handleUnpublish } = await import('../../packages/editor/server/unpublish.js')
      const dir = mkdtempSync(nodePath.join(tmpdir(), 'unpublish-syncer-default-ledger-'))
      const srcDir = nodePath.join(dir, 'src')
      mkdirSync(srcDir, { recursive: true })
      const ledgerPath = nodePath.join(srcDir, 'image-library.json')
      setPublishedReferredBy(ledgerPath, 'image/post/cat.jpg', ['post/hello.md'])
      const means = {
        remoteState: { existsInRemote: async () => true, diffFromRemote: async () => '' },
        remove: async () => ({ success: true })
      }
      await handleUnpublish({ filePath: 'post/hello.md', srcDir }, means)
      assert.deepStrictEqual(getPublishedReferredBy(ledgerPath, 'image/post/cat.jpg'), [])
    })
  })
})

describe('削除するは未公開の記事をローカルから取り除ける', () => {
  it('記事のファイルをローカルから取り除く', async () => {
    const { deleteArticle } = await import('../../packages/editor/server/deleteArticle.js')
    const dir = mkdtempSync(nodePath.join(tmpdir(), 'delete-'))
    const manuscript = nodePath.join(dir, 'a.md')
    writeFileSync(manuscript, '原稿')
    await deleteArticle(manuscript)
    assert.strictEqual(existsSync(manuscript), false)
  })

  it('存在しないファイルの削除は失敗として伝わる', async () => {
    const { deleteArticle } = await import('../../packages/editor/server/deleteArticle.js')
    const dir = mkdtempSync(nodePath.join(tmpdir(), 'delete-'))
    await assert.rejects(() => deleteArticle(nodePath.join(dir, 'missing.md')))
  })
})

describe('ファイルステータスコレクターは手元に無いがリモートにあるファイルも含めて記事の状態を収集できる', () => {
  const localMappings = [{ treePath: 'post/local.md', localPath: 'src/pages/post/local.md' }]
  const remoteState = {
    existsInRemote: async (p) => ['src/pages/post/local.md', 'src/pages/post/other.md'].includes(p),
    diffFromRemote: async () => '',
    listRemoteFiles: async () => ['src/pages/post/local.md', 'src/pages/post/other.md', 'README.md'],
  }

  it('手元に無いがリモートにあるファイルを リモートのみ として収集する', async () => {
    const { collectStatuses } = await import('../../packages/editor/server/sidebarStatusCollector.js')
    const statuses = await collectStatuses(localMappings, remoteState, { pagesPrefix: 'src/pages/' })
    assert.strictEqual(statuses['post/local.md'], 'published')
    assert.strictEqual(statuses['post/other.md'], 'remote-only')
  })

  it('原稿の置き場所の外にあるリモートのファイルは収集しない', async () => {
    const { collectStatuses } = await import('../../packages/editor/server/sidebarStatusCollector.js')
    const statuses = await collectStatuses(localMappings, remoteState, { pagesPrefix: 'src/pages/' })
    assert.ok(!Object.keys(statuses).some(k => k.includes('README')))
  })

  it('一覧が参照できないときはリモートのみの検出をあきらめ、手元の収集は続ける', async () => {
    const { collectStatuses } = await import('../../packages/editor/server/sidebarStatusCollector.js')
    const broken = {
      ...remoteState,
      listRemoteFiles: async () => { throw new Error('参照不能') },
    }
    const statuses = await collectStatuses(localMappings, broken, { pagesPrefix: 'src/pages/' })
    assert.deepStrictEqual(statuses, { 'post/local.md': 'published' })
  })
})

describe('公開可否判定器は記事の状態ごとに行える操作（公開・非公開・削除・取り込み）を見分けられる', () => {
  it('未公開の記事は公開と削除ができ、非公開にはできない', async () => {
    const { resolveOperations } = await import('../../packages/editor/js/publishAvailability.js')
    assert.deepStrictEqual(resolveOperations('new'), { publish: true, unpublish: false, delete: true, pull: false })
  })

  it('公開済みの記事は非公開にでき、削除は直接はできない', async () => {
    const { resolveOperations } = await import('../../packages/editor/js/publishAvailability.js')
    assert.deepStrictEqual(resolveOperations('published'), { publish: false, unpublish: true, delete: false, pull: false })
  })

  it('更新ありの記事は公開（更新）と非公開ができる', async () => {
    const { resolveOperations } = await import('../../packages/editor/js/publishAvailability.js')
    assert.deepStrictEqual(resolveOperations('modified'), { publish: true, unpublish: true, delete: false, pull: false })
  })

  it('リモートのみの記事は取り込みとリモートからの除去ができる', async () => {
    const { resolveOperations } = await import('../../packages/editor/js/publishAvailability.js')
    assert.deepStrictEqual(resolveOperations('remote-only'), { publish: false, unpublish: true, delete: false, pull: true })
  })

  it('状態不明ではどの操作も行えない', async () => {
    const { resolveOperations } = await import('../../packages/editor/js/publishAvailability.js')
    assert.deepStrictEqual(resolveOperations('unknown'), { publish: false, unpublish: false, delete: false, pull: false })
  })
})
