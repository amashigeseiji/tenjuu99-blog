import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert'
import fs from 'node:fs'
import os from 'node:os'
import nodePath from 'node:path'
import { placeCredential } from '../../lib/publishing/credentialStore.js'
import { readCredential, createCredentialProvider, defaultCredentialLocation } from '../../lib/publishing/credential.js'

describe('認証情報ストアは、認証情報を手元だけの置き場所に置ける', () => {
  let contentRoot
  let location
  beforeEach(() => {
    contentRoot = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'credential-store-'))
    location = defaultCredentialLocation(contentRoot)
  })
  afterEach(() => fs.rmSync(contentRoot, { recursive: true, force: true }))

  it('置き場所が無いところから置ける（手で用意するものが無い）', () => {
    placeCredential(location, 'github', { token: 'gho_abc' })
    assert.deepStrictEqual(readCredential(location, 'github'), { token: 'gho_abc' })
  })

  it('置いたものは、認証情報提供者が次に読むときから使われる', async () => {
    const provider = createCredentialProvider({ location, means: 'github' })
    assert.strictEqual(await provider(), null)
    placeCredential(location, 'github', { token: 'gho_abc' })
    assert.deepStrictEqual(await provider(), { token: 'gho_abc' })
  })

  it('置き直すと、前のものと入れ替わる（通らなくなったときのやり直し）', () => {
    placeCredential(location, 'github', { token: 'old' })
    placeCredential(location, 'github', { token: 'new' })
    assert.deepStrictEqual(readCredential(location, 'github'), { token: 'new' })
  })

  it('ほかの手段の認証情報は、そのまま残す', () => {
    fs.mkdirSync(nodePath.dirname(location), { recursive: true })
    fs.writeFileSync(location, JSON.stringify({ other: { token: 'keep' } }))
    placeCredential(location, 'github', { token: 'gho_abc' })
    assert.deepStrictEqual(readCredential(location, 'other'), { token: 'keep' })
  })

  it('置き場所の中身が壊れていても、置ける', () => {
    fs.mkdirSync(nodePath.dirname(location), { recursive: true })
    fs.writeFileSync(location, '{ broken')
    placeCredential(location, 'github', { token: 'gho_abc' })
    assert.deepStrictEqual(readCredential(location, 'github'), { token: 'gho_abc' })
  })

  it('置いたものは、このマシンの本人にしか読めない', { skip: process.platform === 'win32' }, () => {
    placeCredential(location, 'github', { token: 'gho_abc' })
    assert.strictEqual(fs.statSync(location).mode & 0o077, 0)
  })

  it('コンテンツルートの中の、手元だけに残る場所（原稿の範囲の外）にだけ書く', () => {
    placeCredential(location, 'github', { token: 'gho_abc' })
    assert.deepStrictEqual(fs.readdirSync(contentRoot), ['.blog'])
  })
})
