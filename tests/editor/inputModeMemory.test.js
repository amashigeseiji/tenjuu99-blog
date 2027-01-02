import { describe, it } from 'node:test'
import assert from 'node:assert'
import { createInputModeMemory } from '../../packages/editor/js/inputModeMemory.js'

/** 覚えたものを手元に持つだけの、保存先の代わり */
const createFakeStorage = () => {
  const items = new Map()
  return { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, String(value)) }
}

describe('入力モード記憶器は、最後に使った入力モードを覚えておき、次に開くときに答えることができる', () => {
  it('まだ何も覚えていなければ、テキストエリアモードと答える', () => {
    assert.strictEqual(createInputModeMemory(createFakeStorage()).recall(), 'textarea')
  })
  it('覚えた入力モードを、開きなおしたあとでも答える', () => {
    const storage = createFakeStorage()
    createInputModeMemory(storage).remember('form')
    assert.strictEqual(createInputModeMemory(storage).recall(), 'form')
  })
  it('知らない値が残っていたら、テキストエリアモードと答える', () => {
    const storage = createFakeStorage()
    storage.setItem('editor-input-mode', 'unknown')
    assert.strictEqual(createInputModeMemory(storage).recall(), 'textarea')
  })
  it('保存先を取り出すこと自体が断られても（ブラウザが保存を拒んでいるとき）、テキストエリアモードと答え、書く邪魔をしない', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError') } })
    try {
      const memory = createInputModeMemory()
      memory.remember('form')
      assert.strictEqual(memory.recall(), 'textarea')
    } finally {
      if (original) Object.defineProperty(globalThis, 'localStorage', original)
      else delete globalThis.localStorage
    }
  })
  it('保存先が使えなくても、書く邪魔をしない', () => {
    const broken = { getItem() { throw new Error('使えない') }, setItem() { throw new Error('使えない') } }
    const memory = createInputModeMemory(broken)
    memory.remember('form')
    assert.strictEqual(memory.recall(), 'textarea')
  })
})
