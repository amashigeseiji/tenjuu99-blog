/**
 * 大きさを変えられる領域。'sidebar' がサイドバーの幅、'preview' がプレビューの幅、
 * 'form' がフォームモードのフォーム領域（項目の欄の並び）の高さ。
 * @typedef {'sidebar'|'preview'|'form'} PaneName
 */

/**
 * 領域の大きさの決まり。
 * @typedef {{ property: string, unit: 'px'|'%', min: number, max: number, step: number }} PaneSpec
 */

const STORAGE_KEY = 'editor-pane-sizes'

/**
 * 領域ごとの決まり。大きさは CSS のカスタムプロパティとして画面に渡す。
 * - サイドバーの幅は px。プレビューの幅とフォーム領域の高さは、入れ物に対する割合（%）で持ち、
 *   ウィンドウの大きさが変わっても比率が保たれるようにする
 * - フォーム領域の高さは 0 まで縮められる（閉じた状態）。上限は、本文の欄の最小の高さ（30%）を残すところまで
 * @type {Record<PaneName, PaneSpec>}
 */
const PANE_SPECS = {
  sidebar: { property: '--sidebar-width', unit: 'px', min: 160, max: 800, step: 16 },
  preview: { property: '--preview-width', unit: '%', min: 15, max: 85, step: 2 },
  form: { property: '--frontmatter-form-height', unit: '%', min: 0, max: 70, step: 2 },
}

/** サイドバーの幅が画面の幅に占めてよい割合の上限 */
const SIDEBAR_MAX_VIEWPORT_RATIO = 0.7

/**
 * @test tests/editor/paneResizer.test.js
 * 領域の大きさを、その領域の決まりの範囲に収める。
 * サイドバーの幅は、画面の幅の7割も超えない（編集領域が画面の外へ押し出されないように）。
 * @param {PaneName} pane
 * @param {number} size
 * @param {{ viewportWidth?: number }} [options]
 * @returns {number} 範囲に収めた大きさ（小数第1位まで）
 */
export function clampPaneSize(pane, size, { viewportWidth = Infinity } = {}) {
  const spec = PANE_SPECS[pane]
  const max = pane === 'sidebar'
    ? Math.max(spec.min, Math.min(spec.max, viewportWidth * SIDEBAR_MAX_VIEWPORT_RATIO))
    : spec.max
  return Math.round(Math.min(max, Math.max(spec.min, size)) * 10) / 10
}

/**
 * @test tests/editor/paneResizer.test.js
 * 作成者が変えた領域の大きさを覚えておき、次に開くときに答える。
 * 覚えていない領域、知らない領域、数字でない値は答えない。
 * 保存先が使えないときは、何も覚えていないものとして扱い、書く邪魔をしない
 * （保存先を取り出すこと自体が断られる場合があるので、取り出すのも読み書きのたびに行う）。
 * @param {Pick<Storage, 'getItem'|'setItem'>} [storage] 省略したときは、ブラウザの localStorage
 * @returns {{ recall: () => Partial<Record<PaneName, number>>,
 *             remember: (pane: PaneName, size: number) => void,
 *             forget: (pane: PaneName) => void }}
 */
export function createPaneSizeMemory(storage) {
  /** 保存先を答える。取り出せなければ例外になる（使い手の try が受け止める） */
  const storageOf = () => storage ?? localStorage

  const recall = () => {
    try {
      const saved = JSON.parse(storageOf().getItem(STORAGE_KEY) || '{}')
      /** @type {Partial<Record<PaneName, number>>} */
      const sizes = {}
      for (const pane of Object.keys(PANE_SPECS)) {
        if (typeof saved?.[pane] === 'number' && Number.isFinite(saved[pane])) sizes[pane] = saved[pane]
      }
      return sizes
    } catch {
      return {}
    }
  }

  const store = (sizes) => {
    try {
      storageOf().setItem(STORAGE_KEY, JSON.stringify(sizes))
    } catch {
      // 覚えられなくても、書く邪魔はしない
    }
  }

  return {
    recall,
    remember(pane, size) {
      store({ ...recall(), [pane]: size })
    },
    forget(pane) {
      const sizes = recall()
      delete sizes[pane]
      store(sizes)
    },
  }
}

/**
 * @test tests/editor/paneResizer.test.js
 * 領域の境目（つまみ）を配線し、作成者が領域の大きさを変えられるようにする。
 * - 境目をドラッグすると、ポインタの位置に合わせて大きさが変わり、離したときに覚える
 * - 境目にフォーカスして矢印キーを押すと、一段ずつ変わる
 * - 境目をダブルクリックすると、もとの大きさに戻り、覚えた大きさを忘れる
 * - 覚えている大きさがあれば、開いたときにその大きさで出す
 * - ウィンドウの大きさが変わったら、作成者が決めたサイドバーの幅を、いまの画面の幅に収めて出しなおす
 *   （広い画面で決めた幅のままウィンドウを狭めて、編集領域が画面の外へ出ないように）。
 *   覚えている幅は書き換えないので、ウィンドウを広げれば、決めた幅に戻る
 * - フォーム領域を閉じているあいだ（高さ 0）は、中の欄をフォーカスの対象から外す
 *   （見えない欄に Tab キーで入らないように）。境目そのものはフォーカスを受ける
 * ドラッグのあいだは main に `pane-resizing` を付ける（CSS が、大きさの変化のアニメーションと文字の選択を止める）。
 * ポインタはつまみが捕まえたままにするので、プレビューの iframe の上を通っても動きを取りこぼさない。
 * @param {{ doc?: Document, win?: Pick<Window, 'innerWidth'> & Partial<Pick<Window, 'addEventListener'>>,
 *           memory?: ReturnType<typeof createPaneSizeMemory> }} [options]
 */
export function initPaneResizers({ doc = document, win = window, memory = createPaneSizeMemory() } = {}) {
  const main = doc.querySelector('main')
  const rootStyle = doc.documentElement.style
  const rectOf = (selector) => doc.querySelector(selector).getBoundingClientRect()
  const percent = (part, whole) => whole > 0 ? part / whole * 100 : 0
  /** @type {number|null} 作成者が決めたサイドバーの幅（決めていなければ null）。画面の幅に収める前の値 */
  let wantedSidebarWidth = null

  /**
   * フォーム領域を閉じているあいだだけ、中の欄をフォーカスの対象から外す。
   * @param {boolean} closed
   */
  const setFormClosed = (closed) => {
    const form = doc.querySelector('#frontmatterForm')
    if (form) form.inert = closed
  }

  /**
   * 領域の大きさを範囲に収めて画面に出す。
   * @param {PaneName} pane
   * @param {number} size
   * @returns {number} 画面に出した大きさ
   */
  const apply = (pane, size) => {
    const spec = PANE_SPECS[pane]
    const clamped = clampPaneSize(pane, size, { viewportWidth: win.innerWidth })
    rootStyle.setProperty(spec.property, `${clamped}${spec.unit}`)
    if (pane === 'sidebar') wantedSidebarWidth = clamped
    if (pane === 'form') setFormClosed(clamped === 0)
    return clamped
  }

  /**
   * 領域をもとの大きさに戻す。
   * @param {PaneName} pane
   */
  const reset = (pane) => {
    rootStyle.removeProperty(PANE_SPECS[pane].property)
    if (pane === 'sidebar') wantedSidebarWidth = null
    if (pane === 'form') setFormClosed(false)
  }

  /**
   * 領域ごとの、つまみ・ポインタの位置から大きさを求める方法・いまの大きさの測り方・
   * 矢印キーの向き（+1 が大きくする向き）。
   * @type {Record<PaneName, { handle: string, fromPointer: (e: PointerEvent) => number,
   *                           current: () => number, keys: Record<string, number> }>}
   */
  const panes = {
    sidebar: {
      handle: '#sidebarResizer',
      fromPointer: (e) => e.clientX - rectOf('.sidebar').left,
      current: () => rectOf('.sidebar').width,
      keys: { ArrowRight: 1, ArrowLeft: -1 },
    },
    preview: {
      handle: '#previewResizer',
      fromPointer: (e) => {
        const container = rectOf('.textareaAndPreview')
        return percent(container.right - e.clientX, container.width)
      },
      current: () => percent(rectOf('.preview').width, rectOf('.textareaAndPreview').width),
      keys: { ArrowLeft: 1, ArrowRight: -1 },
    },
    form: {
      handle: '#formResizer',
      fromPointer: (e) => {
        const container = rectOf('#formMode')
        return percent(e.clientY - container.top, container.height)
      },
      current: () => percent(rectOf('#frontmatterForm').height, rectOf('#formMode').height),
      keys: { ArrowDown: 1, ArrowUp: -1 },
    },
  }

  /**
   * 作成者が決めたサイドバーの幅を、いまの画面の幅に収めて出す。決めた幅そのものは保つ
   * （apply は画面に出した幅を「決めた幅」として控えるので、出したあとで戻す）。
   * @param {number} width 作成者が決めた幅
   */
  const showSidebarWithin = (width) => {
    apply('sidebar', width)
    wantedSidebarWidth = width
  }

  for (const [pane, size] of Object.entries(memory.recall())) {
    if (pane === 'sidebar') showSidebarWithin(size)
    else apply(pane, size)
  }

  win.addEventListener?.('resize', () => {
    if (wantedSidebarWidth !== null) showSidebarWithin(wantedSidebarWidth)
  })

  for (const [pane, { handle: selector, fromPointer, current, keys }] of Object.entries(panes)) {
    const handle = doc.querySelector(selector)
    if (!handle) continue
    let dragging = false
    /** @type {number|null} このドラッグで最後に画面に出した大きさ（動かしていなければ null） */
    let dragged = null

    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      handle.setPointerCapture(e.pointerId)
      dragging = true
      dragged = null
      main.classList.add('pane-resizing')
    })
    handle.addEventListener('pointermove', (e) => {
      if (!dragging) return
      dragged = apply(pane, fromPointer(e))
    })
    const finish = () => {
      if (!dragging) return
      dragging = false
      main.classList.remove('pane-resizing')
      if (dragged !== null) memory.remember(pane, dragged)
    }
    handle.addEventListener('pointerup', finish)
    handle.addEventListener('pointercancel', finish)
    handle.addEventListener('dblclick', () => {
      reset(pane)
      memory.forget(pane)
    })
    handle.addEventListener('keydown', (e) => {
      const direction = keys[e.key]
      if (!direction) return
      e.preventDefault()
      memory.remember(pane, apply(pane, current() + direction * PANE_SPECS[pane].step))
    })
  }
}
