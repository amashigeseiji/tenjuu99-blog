import { describe, it } from 'node:test'
import assert from 'node:assert'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import nodePath from 'node:path'
import { createFakeGitHub, setupBareRemote } from './fixtures/fakeGitHub.js'

/** ファイルを（必要なら親ディレクトリごと）書く */
function writeFile(root, relPath, content) {
  const abs = nodePath.join(root, relPath)
  mkdirSync(nodePath.dirname(abs), { recursive: true })
  writeFileSync(abs, content)
}

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf-8' })
}

/** リポジトリ（bare でもよい）の最新の版に付いた説明の全文 */
function lastMessage(repo, ref = 'HEAD') {
  return git(repo, 'log', '-1', '--format=%B', ref).trim()
}

describe('変更の説明は、どのファイルをどう操作したかを、1行目に主となるファイル・本文に残りのファイルとして書ける', () => {
  it('変更が一つなら「ファイル名 操作」の1行だけになる', async () => {
    const { describeChanges } = await import('../../lib/publishing/changeDescription.js')
    assert.strictEqual(describeChanges([{ path: 'src/pages/post/a.md', kind: 'published' }]), 'src/pages/post/a.md published')
    assert.strictEqual(describeChanges([{ path: 'src/pages/post/a.md', kind: 'updated' }]), 'src/pages/post/a.md updated')
    assert.strictEqual(describeChanges([{ path: 'src/pages/post/a.md', kind: 'removed' }]), 'src/pages/post/a.md removed')
  })
  it('変更が複数なら、先頭を1行目に、残りを空行のあとの本文に1行ずつ書く', async () => {
    const { describeChanges } = await import('../../lib/publishing/changeDescription.js')
    const message = describeChanges([
      { path: 'src/pages/post/a.md', kind: 'updated' },
      { path: 'src/image/post/a.png', kind: 'published' },
      { path: 'src/image/post/b.png', kind: 'updated' },
    ])
    assert.strictEqual(message, 'src/pages/post/a.md updated\n\nsrc/image/post/a.png published\nsrc/image/post/b.png updated')
  })
})

describe('git公開手段は反映・除去のたびに、対象のファイルとその操作をリモートの履歴に残せる', () => {
  function setupGitRepo() {
    const dir = mkdtempSync(nodePath.join(tmpdir(), 'change-desc-git-'))
    const remoteDir = nodePath.join(dir, 'remote.git')
    git(dir, 'init', '--bare', '-b', 'main', remoteDir)
    const repo = nodePath.join(dir, 'machine-a')
    git(dir, 'clone', '--quiet', remoteDir, repo)
    git(repo, 'config', 'user.email', 'test@example.com')
    git(repo, 'config', 'user.name', 'test')
    git(repo, 'config', 'commit.gpgsign', 'false')
    writeFileSync(nodePath.join(repo, '.gitkeep'), '')
    git(repo, 'add', '.gitkeep')
    git(repo, 'commit', '-q', '-m', 'init')
    git(repo, 'push', '-q', '-u', 'origin', 'main')
    return repo
  }
  const meansFor = async (repo) => {
    const { createGitPublicationMeans } = await import('../../lib/publishing/gitPublicationMeans.js')
    return await createGitPublicationMeans(repo)
  }

  it('初めて届ける記事は published、参照画像は本文に書く（指定の順に並び、画像が先頭に来ない）', async () => {
    const repo = setupGitRepo()
    writeFile(repo, 'src/pages/post/hello.md', '# hello\n')
    writeFile(repo, 'src/image/post/a.png', Buffer.from([1, 2, 3]))
    const means = await meansFor(repo)
    assert.deepStrictEqual(await means.reflect(['src/pages/post/hello.md', 'src/image/post/a.png']), { success: true })
    assert.strictEqual(lastMessage(repo, 'origin/main'), 'src/pages/post/hello.md published\n\nsrc/image/post/a.png published')
  })
  it('届いている記事を変えて届けると updated。内容の変わらない画像は書かない', async () => {
    const repo = setupGitRepo()
    writeFile(repo, 'src/pages/post/hello.md', '# hello\n')
    writeFile(repo, 'src/image/post/a.png', Buffer.from([1, 2, 3]))
    const means = await meansFor(repo)
    await means.reflect(['src/pages/post/hello.md', 'src/image/post/a.png'])
    writeFile(repo, 'src/pages/post/hello.md', '# hello 2\n')
    await means.reflect(['src/pages/post/hello.md', 'src/image/post/a.png'])
    assert.strictEqual(lastMessage(repo, 'origin/main'), 'src/pages/post/hello.md updated')
  })
  it('取り除くと removed', async () => {
    const repo = setupGitRepo()
    writeFile(repo, 'src/pages/post/hello.md', '# hello\n')
    const means = await meansFor(repo)
    await means.reflect(['src/pages/post/hello.md'])
    assert.deepStrictEqual(await means.remove(['src/pages/post/hello.md']), { success: true })
    assert.strictEqual(lastMessage(repo, 'origin/main'), 'src/pages/post/hello.md removed')
  })
  it('日本語や空白を含むファイル名も、そのままの名前で書く', async () => {
    const repo = setupGitRepo()
    writeFile(repo, 'src/pages/post/はじめ まして.md', '# hello\n')
    const means = await meansFor(repo)
    await means.reflect(['src/pages/post/はじめ まして.md'])
    assert.strictEqual(lastMessage(repo, 'origin/main'), 'src/pages/post/はじめ まして.md published')
  })
})

describe('GitHub公開手段は反映・除去のたびに、対象のファイルとその操作をリモートの履歴に残せる', () => {
  async function setupMeans({ seed = {} } = {}) {
    const { createGitHubConnection } = await import('../../lib/publishing/gitHubConnection.js')
    const { createGitHubPublicationMeans } = await import('../../lib/publishing/gitHubPublicationMeans.js')
    const { createSyncBase, defaultSyncBaseLocation } = await import('../../lib/publishing/syncBase.js')
    const remote = setupBareRemote()
    const machineA = remote.clone('machineA')
    const rootB = remote.contentRoot('machineB')
    for (const [rel, content] of Object.entries(seed)) {
      writeFile(machineA, rel, content)
      writeFile(rootB, rel, content)
    }
    if (Object.keys(seed).length > 0) {
      remote.git(machineA, 'add', '.')
      remote.git(machineA, 'commit', '-q', '-m', 'seed')
      remote.git(machineA, 'push', '-q')
    }
    const gh = createFakeGitHub({ bareDir: remote.bareDir, owner: 'o', repo: 'r', token: 'tok' })
    const connection = createGitHubConnection({ owner: 'o', repo: 'r', branch: 'main', credentialProvider: async () => ({ token: 'tok' }), fetch: gh.fetch })
    const syncBase = createSyncBase({ location: defaultSyncBaseLocation(rootB) })
    const means = await createGitHubPublicationMeans({ cwd: rootB, connection, syncBase })
    return { means, rootB, lastRemoteMessage: () => lastMessage(remote.bareDir, 'main') }
  }

  it('初めて届ける記事は published、参照画像は本文に書く', async () => {
    const { means, rootB, lastRemoteMessage } = await setupMeans()
    writeFile(rootB, 'src/pages/post/hello.md', '# hello\n')
    writeFile(rootB, 'src/image/post/a.png', Buffer.from([1, 2, 3]))
    assert.deepStrictEqual(await means.reflect(['src/pages/post/hello.md', 'src/image/post/a.png']), { success: true })
    assert.strictEqual(lastRemoteMessage(), 'src/pages/post/hello.md published\n\nsrc/image/post/a.png published')
  })
  it('届いている記事を変えて届けると updated。内容の変わらない画像は書かず、新しい画像は published と書く', async () => {
    const { means, rootB, lastRemoteMessage } = await setupMeans({
      seed: { 'src/pages/post/hello.md': '# hello\n', 'src/image/post/a.png': Buffer.from([1, 2, 3]) },
    })
    writeFile(rootB, 'src/pages/post/hello.md', '# hello 2\n')
    writeFile(rootB, 'src/image/post/b.png', Buffer.from([4, 5, 6]))
    await means.reflect(['src/pages/post/hello.md', 'src/image/post/a.png', 'src/image/post/b.png'])
    assert.strictEqual(lastRemoteMessage(), 'src/pages/post/hello.md updated\n\nsrc/image/post/b.png published')
  })
  it('取り除くと removed', async () => {
    const { means, lastRemoteMessage } = await setupMeans({ seed: { 'src/pages/post/hello.md': '# hello\n' } })
    assert.deepStrictEqual(await means.remove(['src/pages/post/hello.md']), { success: true })
    assert.strictEqual(lastRemoteMessage(), 'src/pages/post/hello.md removed')
  })
})
