import { describe, it } from 'node:test'
import assert from 'node:assert'
import { setImmediate as tick } from 'node:timers/promises'
import { createCompletionController, createFieldCompletion } from '../../packages/editor/js/completionController.js'
import { initNotationResponder } from '../../packages/editor/js/notationResponder.js'
import { createFakeTextarea, keydown } from './fixtures/fakeTextarea.js'

/** 並べた候補と選択位置を覚えるだけの、補完ウィンドウの代わり */
const createFakeWindow = () => {
  const win = {
    shown: null,
    index: 0,
    pick: null,
    show(candidates) { win.shown = candidates; win.index = 0 },
    hide() { win.shown = null },
    isOpen: () => win.shown !== null,
    move(delta) { win.index = (win.index + delta + win.shown.length) % win.shown.length },
    current: () => win.shown?.[win.index] ?? null,
    onPick(listener) { win.pick = listener },
  }
  return win
}

const images = ['shiba-inu.jpeg', 'sunset.png', 'book/cover.png']
const articles = [{ label: 'はじめに', detail: 'post/1', value: '/post/1' }]

const setup = ({ imageCandidates, afterController } = {}) => {
  const textarea = createFakeTextarea('')
  const win = createFakeWindow()
  const applied = []
  const targets = {
    image: {
      candidates: imageCandidates ?? (async (query) => images.filter(p => p.includes(query)).map(p => ({ label: p, value: `/image/${p}` }))),
      notation: (c) => `![](${c.value})`,
    },
    article: {
      candidates: async (query) => articles.filter(a => a.label.includes(query)),
      notation: (c) => `[${c.label}](${c.value})`,
    },
  }
  createCompletionController({
    textarea, window: win, targets,
    apply: (_textarea, rewrite) => {
      applied.push(rewrite)
      textarea.setRangeText(rewrite.insert, rewrite.from, rewrite.to)
    },
  })
  // 補完コントローラーのあとに配線する装置（記法応答器など）があれば、ここで配線する
  afterController?.(textarea, applied)
  /** カーソルを動かす（動かしたキーが離された、という打鍵つき） */
  const moveCursor = async (position) => {
    textarea.selectionStart = textarea.selectionEnd = position
    textarea.dispatchEvent(new Event('keyup'))
    await tick()
  }
  /** 本文の末尾に打ち足す */
  const type = async (text, init = {}) => {
    textarea.value += text
    textarea.selectionStart = textarea.selectionEnd = textarea.value.length
    textarea.dispatchEvent(Object.assign(new Event('input'), { isComposing: false }, init))
    await tick()
  }
  const press = (key, init) => {
    const event = keydown(key, init)
    textarea.dispatchEvent(event)
    return event
  }
  return { textarea, win, applied, type, press, moveCursor }
}

describe('補完コントローラー は 本文の打鍵に合わせて、補完ウィンドウを出し、補完候補を絞り込み、選ばれたものを本文に入れることができる', () => {
  it('画像の記法を打ち始めると、サイトの画像を並べた補完ウィンドウを出す', async () => {
    const { win, type } = setup()
    await type('本文 ![')
    assert.deepStrictEqual(win.shown.map(c => c.label), images)
  })
  it('リンクの記法を打ち始めると、記事を並べた補完ウィンドウを出す', async () => {
    const { win, type } = setup()
    await type('[')
    assert.deepStrictEqual(win.shown.map(c => c.label), ['はじめに'])
  })
  it('続けて打った文字で補完候補を絞り込み、合うものが無くなれば閉じる', async () => {
    const { win, type } = setup()
    await type('![s')
    assert.deepStrictEqual(win.shown.map(c => c.label), ['shiba-inu.jpeg', 'sunset.png'])
    await type('hi')
    assert.deepStrictEqual(win.shown.map(c => c.label), ['shiba-inu.jpeg'])
    await type('zzz')
    assert.strictEqual(win.isOpen(), false)
  })
  it('上下で選び、Enter で決めると、打ちかけの記法が選んだ候補の記法に置き換わる', async () => {
    const { textarea, win, applied, type, press } = setup()
    await type('本文 ![s')
    press('ArrowDown')
    const enter = press('Enter')
    assert.deepStrictEqual(applied, [{ from: 3, to: 6, insert: '![](/image/sunset.png)' }])
    assert.strictEqual(textarea.value, '本文 ![](/image/sunset.png)')
    assert.strictEqual(enter.defaultPrevented, true, '決める改行は本文に入れない')
    assert.strictEqual(win.isOpen(), false)
  })
  it('Tab やクリックでも決められる', async () => {
    const first = setup()
    await first.type('[は')
    first.press('Tab')
    assert.strictEqual(first.textarea.value, '[はじめに](/post/1)')

    const second = setup()
    await second.type('![')
    second.win.pick(second.win.shown[2])
    assert.strictEqual(second.textarea.value, '![](/image/book/cover.png)')
  })
  it('選ばずに打ち続けるキーには触らない', async () => {
    const { applied, type, press } = setup()
    await type('![s')
    for (const key of ['a', 'Backspace', 'ArrowLeft', ' ']) {
      assert.strictEqual(press(key).defaultPrevented, false, key)
    }
    assert.deepStrictEqual(applied, [])
  })
  it('補完ウィンドウが出ていないときは、改行にも上下にも触らない', async () => {
    const { type, press } = setup()
    await type('普通の文')
    assert.strictEqual(press('Enter').defaultPrevented, false)
    assert.strictEqual(press('ArrowDown').defaultPrevented, false)
  })
  it('Escape で閉じると、その記法を打っているあいだは出しなおさない。次の記法ではまた出す', async () => {
    const { win, type, press } = setup()
    await type('![s')
    press('Escape')
    assert.strictEqual(win.isOpen(), false)
    await type('h')
    assert.strictEqual(win.isOpen(), false)
    await type('](自分で打つ.png) ![')
    assert.strictEqual(win.isOpen(), true)
  })
  it('記法を閉じる・本文から離れると、補完ウィンドウを閉じる', async () => {
    const { textarea, win, type } = setup()
    await type('![s')
    await type(']')
    assert.strictEqual(win.isOpen(), false)
    await type(' ![')
    textarea.dispatchEvent(new Event('blur'))
    assert.strictEqual(win.isOpen(), false)
  })
  it('カーソルを記法の外へ動かされたら、補完ウィンドウを閉じる', async () => {
    const { win, type, moveCursor } = setup()
    await type('本文 ![s')
    await moveCursor(1)
    assert.strictEqual(win.isOpen(), false)
  })
  it('カーソルを記法の中で動かされたら、動いた先までの文字で絞り込みなおす', async () => {
    const { textarea, win, type, press, moveCursor } = setup()
    await type('![shi')
    assert.deepStrictEqual(win.shown.map(c => c.label), ['shiba-inu.jpeg'])
    await moveCursor(3)
    assert.deepStrictEqual(win.shown.map(c => c.label), ['shiba-inu.jpeg', 'sunset.png'])
    press('Enter')
    assert.strictEqual(textarea.value, '![](/image/shiba-inu.jpeg)hi', '置き換わるのはカーソルの手前まで')
  })
  it('決める時点でカーソルが記法から離れていたら、本文に触らず閉じる', async () => {
    const { textarea, win, applied, type, press } = setup()
    await type('本文 ![s')
    // 打鍵が離されるより前に（読みなおしが走る前に）決める操作が来た場合
    textarea.selectionStart = textarea.selectionEnd = 1
    press('Enter')
    assert.deepStrictEqual(applied, [])
    assert.strictEqual(textarea.value, '本文 ![s')
    assert.strictEqual(win.isOpen(), false)
  })
  it('候補が届く前に次の打鍵があったら、古い打鍵の候補は並べない', async () => {
    const pending = []
    const { textarea, win } = setup({
      imageCandidates: (query) => new Promise(resolve => pending.push({ query, resolve })),
    })
    const typeWithoutWaiting = (text) => {
      textarea.value += text
      textarea.selectionStart = textarea.selectionEnd = textarea.value.length
      textarea.dispatchEvent(Object.assign(new Event('input'), { isComposing: false }))
    }
    typeWithoutWaiting('![s')
    typeWithoutWaiting('u')
    assert.deepStrictEqual(pending.map(p => p.query), ['s', 'su'])
    // あとの打鍵の候補が先に届き、古い打鍵の候補が遅れて届く
    pending[1].resolve([{ label: 'sunset.png', value: '/image/sunset.png' }])
    await tick()
    pending[0].resolve([{ label: 'shiba-inu.jpeg', value: '/image/shiba-inu.jpeg' }])
    await tick()
    assert.deepStrictEqual(win.shown.map(c => c.label), ['sunset.png'])
  })
  it('絞り込みなおした候補が届くまでは、前の候補を決められない（改行も本文に入れない）', async () => {
    const pending = []
    const { textarea, win, applied, press } = setup({
      imageCandidates: (query) => new Promise(resolve => pending.push({ query, resolve })),
      afterController: (textarea) => initNotationResponder(textarea),
    })
    const typeWithoutWaiting = (text) => {
      textarea.value += text
      textarea.selectionStart = textarea.selectionEnd = textarea.value.length
      textarea.dispatchEvent(Object.assign(new Event('input'), { isComposing: false }))
    }
    typeWithoutWaiting('![s')
    pending[0].resolve([{ label: 'shiba-inu.jpeg', value: '/image/shiba-inu.jpeg' }])
    await tick()
    typeWithoutWaiting('un')
    // `sun` の候補が届く前に決めようとしても、`s` のときの候補は入らない
    const enter = press('Enter')
    assert.deepStrictEqual(applied, [])
    assert.strictEqual(textarea.value, '![sun')
    assert.strictEqual(enter.defaultPrevented, true)
    win.pick(win.current())
    assert.deepStrictEqual(applied, [])
    // 届いたあとは、届いた候補を決められる
    pending[1].resolve([{ label: 'sunset.png', value: '/image/sunset.png' }])
    await tick()
    press('Enter')
    assert.strictEqual(textarea.value, '![](/image/sunset.png)')
  })
  it('候補が届く前にカーソルが記法の外へ動いていたら、補完ウィンドウを出さない', async () => {
    const pending = []
    const { textarea, win } = setup({
      imageCandidates: (query) => new Promise(resolve => pending.push({ query, resolve })),
    })
    textarea.value = '本文 ![s'
    textarea.selectionStart = textarea.selectionEnd = textarea.value.length
    textarea.dispatchEvent(Object.assign(new Event('input'), { isComposing: false }))
    // 補完ウィンドウがまだ出ていないので、カーソルの移動では読みなおしが走らない
    textarea.selectionStart = textarea.selectionEnd = 1
    textarea.dispatchEvent(new Event('keyup'))
    pending[0].resolve([{ label: 'shiba-inu.jpeg', value: '/image/shiba-inu.jpeg' }])
    await tick()
    assert.strictEqual(win.isOpen(), false)
  })
  it('修飾キーつきの打鍵や、ほかの装置が既に引き受けた打鍵には触らない', async () => {
    const { win, applied, type, press } = setup()
    await type('![s')
    assert.strictEqual(press('ArrowDown', { shiftKey: true }).defaultPrevented, false)
    assert.strictEqual(win.index, 0)
    assert.strictEqual(press('Tab', { shiftKey: true }).defaultPrevented, false)
    assert.strictEqual(press('Enter', { metaKey: true }).defaultPrevented, false)
    assert.strictEqual(press('Enter', { ctrlKey: true }).defaultPrevented, false)
    assert.strictEqual(press('ArrowUp', { altKey: true }).defaultPrevented, false)
    assert.deepStrictEqual(applied, [])
    assert.strictEqual(win.isOpen(), true)
  })
  it('候補を取り寄せられないときは、補完ウィンドウを出さず、書く邪魔をしない', async (t) => {
    t.mock.method(console, 'log', () => {})
    const { win, type, press } = setup({ imageCandidates: async () => { throw new Error('届かない') } })
    await type('![s')
    assert.strictEqual(win.isOpen(), false)
    assert.strictEqual(press('Enter').defaultPrevented, false)
  })
  it('リストの行で候補を決める改行は補完が引き受け、続きの用意は書き足されない', async () => {
    const { textarea, applied, type, press } = setup({
      afterController: (textarea, applied) => initNotationResponder(textarea, { apply: (_t, rewrite) => applied.push(rewrite) }),
    })
    await type('- 写真 ![sun')
    press('Enter')
    assert.strictEqual(textarea.value, '- 写真 ![](/image/sunset.png)')
    assert.strictEqual(applied.length, 1, '本文への書き換えは補完の1回だけ')
    // 補完が終わったあとの改行は、続きの用意が引き受ける
    textarea.selectionStart = textarea.selectionEnd = textarea.value.length
    press('Enter')
    assert.deepStrictEqual(applied[1], { from: textarea.value.length, to: textarea.value.length, insert: '\n- ' })
  })
  it('変換中の打鍵には応じず、変換が確定したところで応じる', async () => {
    const { textarea, win, type } = setup()
    await type('![', { isComposing: true })
    assert.strictEqual(win.isOpen(), false)
    textarea.dispatchEvent(new Event('compositionend'))
    await tick()
    assert.strictEqual(win.isOpen(), true)
  })
})

describe('補完コントローラーは、項目の欄での打鍵に合わせて補完を進めることができる', () => {
  const setupFields = () => {
    const win = createFakeWindow()
    const targets = {
      image: {
        candidates: async (query) => images.filter(p => p.includes(query)).map(p => ({ label: p, value: `/image/${p}` })),
        notation: (c) => `![](${c.value})`,
        fieldValue: (c) => c.value,
      },
      article: { candidates: async () => articles, notation: (c) => `[${c.label}](${c.value})` },
    }
    const attach = createFieldCompletion({
      window: win, targets,
      apply: (input, rewrite) => input.setRangeText(rewrite.insert, rewrite.from, rewrite.to),
    })
    const field = (fieldType, options) => {
      const input = createFakeTextarea('')
      attach(input, fieldType, options)
      const type = async (text) => {
        input.value += text
        input.selectionStart = input.selectionEnd = input.value.length
        input.dispatchEvent(Object.assign(new Event('input'), { isComposing: false }))
        await tick()
      }
      const press = (key) => { const event = keydown(key); input.dispatchEvent(event); return event }
      return { input, type, press }
    }
    return { win, field }
  }

  it('型が画像の欄に打つと、欄の中身で絞り込んだ画像を補完ウィンドウに並べる', async () => {
    const { win, field } = setupFields()
    const cover = field('image')
    await cover.type('sun')
    assert.deepStrictEqual(win.shown.map(c => c.label), ['sunset.png'])
  })
  it('決めると、欄の中身が、記法ではなく画像のパスに置き換わる', async () => {
    const { win, field } = setupFields()
    const cover = field('image')
    await cover.type('sun')
    assert.strictEqual(cover.press('Enter').defaultPrevented, true)
    assert.strictEqual(cover.input.value, '/image/sunset.png')
    assert.strictEqual(win.isOpen(), false)
  })
  it('カーソルが欄の途中にあるときに決めても、カーソルの後ろの文字を残さず、欄の中身がまるごと置き換わる', async () => {
    const { field } = setupFields()
    const cover = field('image')
    cover.input.value = 'sun.png'
    cover.input.selectionStart = cover.input.selectionEnd = 3
    cover.input.dispatchEvent(Object.assign(new Event('input'), { isComposing: false }))
    await tick()
    cover.press('Enter')
    assert.strictEqual(cover.input.value, '/image/sunset.png')
  })
  it('欄が空のときは、補完ウィンドウを出さない', async () => {
    const { win, field } = setupFields()
    const cover = field('image')
    await cover.type('')
    assert.strictEqual(win.isOpen(), false)
  })
  it('同じ名前の補完対象が無い型の欄、欄に入れる値を持たない補完対象の欄では、補完は働かない', async () => {
    const { win, field } = setupFields()
    await field(null).type('sun')
    assert.strictEqual(win.isOpen(), false)
    await field('article').type('は')
    assert.strictEqual(win.isOpen(), false)
  })
  it('決めた候補が欄に入ったあとに、使い手へ知らせる（値の並びの足す欄が、入った値を並びに足すため）', async () => {
    const { field } = setupFields()
    const picked = []
    const add = field('image', { onPicked: (input) => picked.push(input.value) })
    await add.type('sun')
    add.press('Enter')
    assert.deepStrictEqual(picked, ['/image/sunset.png'])
  })
  it('補完ウィンドウを分け合う欄が複数あっても、クリックで決めた候補は、打っている欄に入る', async () => {
    const { win, field } = setupFields()
    const cover = field('image')
    const thumbnail = field('image')
    await cover.type('shiba')
    win.pick(win.shown[0])
    assert.strictEqual(cover.input.value, '/image/shiba-inu.jpeg')
    assert.strictEqual(thumbnail.input.value, '')
  })
})
