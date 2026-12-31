import { describe, it } from 'node:test'
import assert from 'node:assert'
import { EventEmitter } from 'node:events'
import { serveLinkScreen, reopenContentRoot } from '../../lib/github-link/standbyServer.js'

/** 決めた答えを返すつなぐ画面エンドポイント */
const fakeEndpoint = {
  answer: async (method, path) => {
    if (method === 'GET' && path === '/github-link') return { status: 200, contentType: 'text/html; charset=utf-8', body: '<h1>GitHub につなぐ</h1>' }
    if (method === 'POST' && path === '/github-link/start') return { status: 200, contentType: 'application/json', body: '{"state":"waiting"}' }
    return null
  },
}

/** スタンバイサーバーを空いているポートで立てる */
const listen = async (deps) => {
  const server = serveLinkScreen(deps)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  return { server, base, close: () => new Promise(resolve => server.listening ? server.close(resolve) : resolve()) }
}

describe('スタンバイサーバーは、編集画面の代わりに、つなぐ画面を出せる', () => {
  it('つなぐ画面への問い合わせを、つなぐ画面エンドポイントに取り次ぐ', async () => {
    const { base, close } = await listen({ endpoint: fakeEndpoint, reopen: () => {} })
    try {
      const page = await fetch(`${base}/github-link`)
      assert.strictEqual(page.status, 200)
      assert.match(await page.text(), /GitHub につなぐ/)
      const started = await fetch(`${base}/github-link/start`, { method: 'POST' })
      assert.deepStrictEqual(await started.json(), { state: 'waiting' })
    } finally { await close() }
  })

  it('編集画面を開こうとしたら、つなぐ画面に案内する（開こうとした場所を覚えておく）', async () => {
    const { base, close } = await listen({ endpoint: fakeEndpoint, reopen: () => {} })
    try {
      const res = await fetch(`${base}/editor.html?md=post/a.md`, { redirect: 'manual' })
      assert.strictEqual(res.status, 302)
      assert.strictEqual(res.headers.get('location'), `/github-link?return=${encodeURIComponent('/editor.html?md=post/a.md')}`)
    } finally { await close() }
  })

  it('画面を開く以外の問い合わせ（保存・公開など）には、いまは応じられないと答える', async () => {
    const { base, close } = await listen({ endpoint: fakeEndpoint, reopen: () => {} })
    try {
      const res = await fetch(`${base}/publish`, { method: 'POST', body: '{}' })
      assert.strictEqual(res.status, 503)
    } finally { await close() }
  })
})

describe('スタンバイサーバーは、つながったら、コンテンツルートを開き直せる', () => {
  it('開き直しを頼まれたら、応じてから待ち受けをやめ、コンテンツルートを開き直す', async () => {
    let reopened = 0
    let listeningAtReopen = null
    const { server, base, close } = await listen({
      endpoint: fakeEndpoint,
      reopen: () => { reopened++; listeningAtReopen = server.listening },
    })
    try {
      const closed = new Promise(resolve => server.once('close', resolve))
      const res = await fetch(`${base}/github-link/reopen`, { method: 'POST' })
      assert.strictEqual(res.status, 202)
      assert.deepStrictEqual(await res.json(), { reopening: true })
      await closed
      await new Promise(resolve => setImmediate(resolve))
      assert.strictEqual(reopened, 1)
      assert.strictEqual(listeningAtReopen, false, '開き直す前に、同じ入口を空けている')
    } finally { await close() }
  })

  it('開き直しを続けて二度頼まれても、開き直すのは一度だけ', async () => {
    let reopened = 0
    const { server, base, close } = await listen({ endpoint: fakeEndpoint, reopen: () => { reopened++ } })
    try {
      const closed = new Promise(resolve => server.once('close', resolve))
      const answers = await Promise.allSettled([
        fetch(`${base}/github-link/reopen`, { method: 'POST' }),
        fetch(`${base}/github-link/reopen`, { method: 'POST' }),
      ])
      assert.ok(answers.some(a => a.status === 'fulfilled' && a.value.status === 202))
      await closed
      await new Promise(resolve => setImmediate(resolve))
      assert.strictEqual(reopened, 1)
    } finally { await close() }
  })

  it('開き直しは、同じコンテンツルートを、起動したときと同じやり方でもう一度開く', () => {
    const spawned = []
    const child = new EventEmitter()
    child.kill = (signal) => { child.killedWith = signal }
    const proc = new EventEmitter()
    Object.assign(proc, {
      execPath: '/app/node', execArgv: ['--import', '/app/resolver.mjs'], argv: ['/app/node', '/app/bin/server'],
      cwd: () => '/content-root', env: { PORT: '8000' }, exit: (code) => { proc.exitedWith = code },
    })
    const spawn = (command, args, options) => { spawned.push({ command, args, options }); return child }

    reopenContentRoot({ spawn, process: proc })

    assert.strictEqual(spawned.length, 1)
    assert.strictEqual(spawned[0].command, '/app/node')
    assert.deepStrictEqual(spawned[0].args, ['--import', '/app/resolver.mjs', '/app/bin/server'])
    assert.strictEqual(spawned[0].options.cwd, '/content-root')
    assert.deepStrictEqual(spawned[0].options.env, { PORT: '8000' })
    assert.strictEqual(spawned[0].options.stdio, 'inherit', '開き直したあとの出力も、同じ場所に残る')
  })

  it('開き直したあとは、止める合図を取り次ぎ、開き直した側が終わったら一緒に終わる', () => {
    const child = new EventEmitter()
    child.kill = (signal) => { child.killedWith = signal }
    const proc = new EventEmitter()
    Object.assign(proc, { execPath: 'node', execArgv: [], argv: ['node', 'server'], cwd: () => '/', env: {}, exit: (code) => { proc.exitedWith = code } })
    reopenContentRoot({ spawn: () => child, process: proc })

    proc.emit('SIGTERM')
    assert.strictEqual(child.killedWith, 'SIGTERM')
    child.emit('exit', 1, null)
    assert.strictEqual(proc.exitedWith, 1)
  })
})
