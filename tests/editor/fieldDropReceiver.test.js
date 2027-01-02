import { describe, it } from 'node:test'
import assert from 'node:assert'
import { initFieldDropReceiver } from '../../packages/editor/js/dropReceiver.js'
import { createFakeElement } from './fixtures/fakeElement.js'

/** ドロップできる場所（項目の欄）の代わり。入れられたパスと、出された知らせを覚えておく */
const makeDrop = (multiple) => {
  const drop = { area: createFakeElement(), multiple, paths: [], notes: [] }
  drop.put = (path) => drop.paths.push(path)
  drop.note = (message) => drop.notes.push(message)
  return drop
}
const png = (name) => ({ type: 'image/png', name })
/** ドラッグ・ドロップのイベントを、欄の上で起こす。ドロップでは、受け取りの処理が済むのを待てるものを返す */
const fire = (area, type, init = {}) => {
  const event = Object.assign(new Event(type, { cancelable: true }), init)
  area.dispatchEvent(event)
  return event
}
/** 受け取りの処理（サイトへの追加）が済むまで待つ */
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

describe('ドロップレシーバーは、項目の欄にドロップされた画像のパスを、その欄に入れることができる', () => {
  it('ドロップされた画像をサイトに追加し、返ってきたパスを欄に入れる', async () => {
    const drop = makeDrop(true)
    const uploaded = []
    let cancelled = false
    initFieldDropReceiver(drop, () => 'book/a.md', {
      upload: async (file, mdFile) => { uploaded.push({ name: file.name, mdFile }); return `/image/book/a/${file.name}` },
      cancelPendingDebounce: () => { cancelled = true },
    })
    const event = fire(drop.area, 'drop', { dataTransfer: { files: [png('cover.png'), { type: 'text/plain', name: 'memo.txt' }] } })
    await settle()
    assert.strictEqual(event.defaultPrevented, true)
    assert.deepStrictEqual(uploaded, [{ name: 'cover.png', mdFile: 'book/a.md' }])
    assert.deepStrictEqual(drop.paths, ['/image/book/a/cover.png'])
    assert.strictEqual(cancelled, true)
  })
  it('値が1つの項目には、まとめてドロップされても、最初の1枚だけを追加して入れる', async () => {
    const drop = makeDrop(false)
    const uploaded = []
    initFieldDropReceiver(drop, () => 'a.md', { upload: async (file) => { uploaded.push(file.name); return `/image/a/${file.name}` } })
    fire(drop.area, 'drop', { dataTransfer: { files: [png('1.png'), png('2.png')] } })
    await settle()
    assert.deepStrictEqual(uploaded, ['1.png'])
    assert.deepStrictEqual(drop.paths, ['/image/a/1.png'])
  })
})

describe('ドロップレシーバーは、項目の欄にドロップされた画像のパスを、その欄に入れることができる（境目）', () => {
  it('ファイルでないもの（文字など）のドロップには、手を出さない', async () => {
    const drop = makeDrop(true)
    let cancelled = false
    initFieldDropReceiver(drop, () => 'a.md', { upload: async () => '/image/a/x.png', cancelPendingDebounce: () => { cancelled = true } })
    const event = fire(drop.area, 'drop', { dataTransfer: { files: [], types: ['text/plain'] } })
    await settle()
    assert.strictEqual(event.defaultPrevented, false)
    assert.strictEqual(cancelled, false)
    assert.deepStrictEqual(drop.paths, [])
    assert.deepStrictEqual(drop.notes, [])
  })
  it('追加の途中で欄が使われなくなったら、欄には入れず、行き場の無くなった画像のパスを渡す', async () => {
    const drop = makeDrop(true)
    let active = true
    const orphaned = []
    initFieldDropReceiver(drop, () => 'a.md', {
      upload: async (file) => { if (file.name === '2.png') active = false; return `/image/a/${file.name}` },
      isActive: () => active,
      onOrphaned: (paths) => orphaned.push(paths),
    })
    fire(drop.area, 'drop', { dataTransfer: { files: [png('1.png'), png('2.png'), png('3.png')] } })
    await settle()
    assert.deepStrictEqual(drop.paths, ['/image/a/1.png'])
    assert.deepStrictEqual(orphaned, [['/image/a/2.png', '/image/a/3.png']])
  })
})

describe('ドロップレシーバーは、画像をドロップできる場所であることを、ドラッグのあいだ示すことができる', () => {
  it('ファイルを欄の上に運んでいるあいだだけ、欄に目印が付く', () => {
    const drop = makeDrop(true)
    initFieldDropReceiver(drop, () => 'a.md', { upload: async () => null })
    const over = fire(drop.area, 'dragover', { dataTransfer: { types: ['Files'] } })
    assert.strictEqual(over.defaultPrevented, true)
    assert.strictEqual(drop.area.dataset.dropping, 'true')
    fire(drop.area, 'dragleave', { relatedTarget: null })
    assert.strictEqual(drop.area.dataset.dropping, undefined)
  })
  it('欄の中の部品へ移っただけでは、目印は消えない', () => {
    const drop = makeDrop(true)
    drop.area.contains = (node) => node === 'inside'
    initFieldDropReceiver(drop, () => 'a.md', { upload: async () => null })
    fire(drop.area, 'dragover', { dataTransfer: { types: ['Files'] } })
    fire(drop.area, 'dragleave', { relatedTarget: 'inside' })
    assert.strictEqual(drop.area.dataset.dropping, 'true')
  })
  it('ドロップしたら、目印は消える', async () => {
    const drop = makeDrop(true)
    initFieldDropReceiver(drop, () => 'a.md', { upload: async () => null })
    fire(drop.area, 'dragover', { dataTransfer: { types: ['Files'] } })
    fire(drop.area, 'drop', { dataTransfer: { files: [] } })
    await settle()
    assert.strictEqual(drop.area.dataset.dropping, undefined)
  })
  it('ファイルでないもの（文字など）を運んでいるあいだは、何もしない', () => {
    const drop = makeDrop(true)
    initFieldDropReceiver(drop, () => 'a.md', { upload: async () => null })
    const over = fire(drop.area, 'dragover', { dataTransfer: { types: ['text/plain'] } })
    assert.strictEqual(over.defaultPrevented, false)
    assert.strictEqual(drop.area.dataset.dropping, undefined)
  })
})

describe('ドロップレシーバーは、サイトに追加できなかった画像があったことを、作成者に示すことができる', () => {
  it('追加できなかった画像は欄に入れず、その画像の名前を知らせる', async () => {
    const drop = makeDrop(true)
    initFieldDropReceiver(drop, () => 'a.md', {
      upload: async (file) => {
        if (file.name === 'big.png') return null
        if (file.name === 'broken.png') throw new Error('network')
        return `/image/a/${file.name}`
      },
    })
    fire(drop.area, 'drop', { dataTransfer: { files: [png('ok.png'), png('big.png'), png('broken.png')] } })
    await settle()
    assert.deepStrictEqual(drop.paths, ['/image/a/ok.png'])
    assert.match(drop.notes.at(-1), /big\.png.*broken\.png/)
  })
  it('すべて追加できたときは、前の知らせを消す', async () => {
    const drop = makeDrop(true)
    initFieldDropReceiver(drop, () => 'a.md', { upload: async (file) => `/image/a/${file.name}` })
    fire(drop.area, 'drop', { dataTransfer: { files: [png('ok.png')] } })
    await settle()
    assert.strictEqual(drop.notes.at(-1), '')
  })
})

describe('ドロップレシーバーは、まとめてドロップされた画像を、ドロップした順に並びの末尾へ足すことができる', () => {
  it('追加にかかる時間が画像ごとに違っても、ドロップした順に足す', async () => {
    const drop = makeDrop(true)
    const delays = { 'cover.png': 20, 'p1.png': 0, 'p2.png': 5 }
    initFieldDropReceiver(drop, () => 'book/a.md', {
      upload: (file) => new Promise(resolve => setTimeout(() => resolve(`/image/book/a/${file.name}`), delays[file.name])),
    })
    fire(drop.area, 'drop', { dataTransfer: { files: [png('cover.png'), png('p1.png'), png('p2.png')] } })
    await new Promise(resolve => setTimeout(resolve, 80))
    assert.deepStrictEqual(drop.paths, ['/image/book/a/cover.png', '/image/book/a/p1.png', '/image/book/a/p2.png'])
  })
  it('追加の途中で続けてドロップされた分は、前の分が済んでから足す', async () => {
    const drop = makeDrop(true)
    const delays = { 'slow.png': 20, 'fast.png': 0 }
    initFieldDropReceiver(drop, () => 'a.md', {
      upload: (file) => new Promise(resolve => setTimeout(() => resolve(`/image/a/${file.name}`), delays[file.name])),
    })
    fire(drop.area, 'drop', { dataTransfer: { files: [png('slow.png')] } })
    fire(drop.area, 'drop', { dataTransfer: { files: [png('fast.png')] } })
    await new Promise(resolve => setTimeout(resolve, 80))
    assert.deepStrictEqual(drop.paths, ['/image/a/slow.png', '/image/a/fast.png'])
  })
  it('続けてドロップしたうちの、先の分の追加できなかった知らせは、後の分が済んでも残る', async () => {
    const drop = makeDrop(true)
    initFieldDropReceiver(drop, () => 'a.md', { upload: async (file) => file.name === 'bad.png' ? null : `/image/a/${file.name}` })
    fire(drop.area, 'drop', { dataTransfer: { files: [png('bad.png')] } })
    fire(drop.area, 'drop', { dataTransfer: { files: [png('ok.png')] } })
    await settle()
    assert.match(drop.notes.at(-1), /bad\.png/)
  })
})
