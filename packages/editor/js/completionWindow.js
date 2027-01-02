/** 一度に並べる補完候補の上限。これを超える分は、打ち進めて絞り込んでもらう */
const MAX_VISIBLE = 50

// カーソルの位置を測るために、テキストエリアと同じ組版の写しへ引き継ぐ書式
const MIRRORED_STYLES = [
  'boxSizing', 'width', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing',
  'lineHeight', 'textTransform', 'wordSpacing', 'textIndent', 'tabSize',
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
]

/**
 * テキストエリアのカーソルの、画面上の位置を測る。top はカーソルのある行の上端、bottom は下端。
 * テキストエリアと同じ組版の見えない写しを作り、カーソルまでの文字を流し込んで位置を得る。
 * @param {HTMLTextAreaElement} textarea
 * @param {Document} doc
 * @returns {{ left: number, top: number, bottom: number }}
 */
export function measureCaretPosition(textarea, doc) {
  const view = doc.defaultView
  const computed = view.getComputedStyle(textarea)
  const mirror = doc.createElement('div')
  for (const name of MIRRORED_STYLES) mirror.style[name] = computed[name]
  Object.assign(mirror.style, {
    position: 'absolute', visibility: 'hidden', top: '0', left: '-9999px',
    whiteSpace: 'pre-wrap', overflowWrap: 'break-word', overflow: 'hidden',
  })
  mirror.textContent = textarea.value.slice(0, textarea.selectionStart)
  const marker = doc.createElement('span')
  marker.textContent = '\u200b'
  mirror.append(marker)
  doc.body.append(mirror)
  const rect = textarea.getBoundingClientRect()
  const top = rect.top + marker.offsetTop - textarea.scrollTop
  const position = {
    left: rect.left + marker.offsetLeft - textarea.scrollLeft,
    top,
    bottom: top + marker.offsetHeight,
  }
  mirror.remove()
  return position
}

/**
 * 項目の欄の、画面上の位置を測る。補完ウィンドウは欄の左端の、すぐ下（収まらなければ上）に出す。
 * @param {Element} input
 * @returns {{ left: number, top: number, bottom: number }}
 */
export function measureFieldPosition(input) {
  const rect = input.getBoundingClientRect()
  return { left: rect.left, top: rect.top, bottom: rect.bottom }
}

/**
 * 補完ウィンドウを置く位置を決める。ふつうはカーソルのある行のすぐ下。
 * 下に収まらず上のほうが広いときは行の上に出し、右にはみ出すときは左へ寄せる。
 * @param {{ left: number, top: number, bottom: number }} caret カーソルの位置
 * @param {{ width: number, height: number }} size ウィンドウの大きさ
 * @param {{ width: number, height: number }} viewport 画面の大きさ
 * @returns {{ left: number, top: number }}
 */
export function resolveWindowPosition(caret, size, viewport) {
  const spaceBelow = viewport.height - caret.bottom
  const fitsBelow = size.height <= spaceBelow
  const top = fitsBelow || caret.top < spaceBelow ? caret.bottom : Math.max(0, caret.top - size.height)
  const left = Math.max(0, Math.min(caret.left, viewport.width - size.width))
  return { left, top }
}

/**
 * @vocab 補完ウィンドウ
 * @test tests/editor/completionWindow.test.js
 * 打っている場所（本文のカーソルの位置、または項目の欄のすぐ下）に #補完候補 を並べ、ひとつ選ばせる。
 * フォーカスは打っている場所から動かさない（選ばずに打ち続ける入力を妨げない）。
 * 置く位置は measure が決める。項目の欄で使うときは、欄の位置を測る measure を渡す。
 * 選ぶ手段は、キー操作（使い手が move / current を呼ぶ）とクリック（onPick）の2つ。
 * @param {{ doc: Document, textarea: HTMLTextAreaElement,
 *           measure?: typeof measureCaretPosition }} deps
 * @returns {{ show: (candidates: import('./completionCandidateSource.js').CompletionCandidate[]) => void,
 *             hide: () => void, isOpen: () => boolean, move: (delta: number) => void,
 *             current: () => import('./completionCandidateSource.js').CompletionCandidate|null,
 *             onPick: (listener: (candidate: import('./completionCandidateSource.js').CompletionCandidate) => void) => void }}
 */
export function createCompletionWindow({ doc, textarea, measure = measureCaretPosition }) {
  const el = doc.createElement('ul')
  el.className = 'completion-window'
  el.setAttribute('role', 'listbox')
  el.hidden = true
  doc.body.append(el)

  let shown = []
  let index = 0
  let pickListener = () => {}

  // 押した時点でフォーカスが本文から移らないようにする
  el.addEventListener('mousedown', (e) => e.preventDefault())

  const highlight = () => {
    shown.forEach((_, i) => {
      const item = el.children[i]
      const selected = i === index
      item.classList.toggle('selected', selected)
      item.setAttribute('aria-selected', String(selected))
      if (selected) item.scrollIntoView({ block: 'nearest' })
    })
  }

  const renderItem = (candidate) => {
    const item = doc.createElement('li')
    item.setAttribute('role', 'option')
    const label = doc.createElement('span')
    label.className = 'completion-label'
    label.textContent = candidate.label
    item.append(label)
    if (candidate.detail) {
      const detail = doc.createElement('span')
      detail.className = 'completion-detail'
      detail.textContent = candidate.detail
      item.append(detail)
    }
    item.addEventListener('click', () => pickListener(candidate))
    return item
  }

  return {
    show(candidates) {
      shown = candidates.slice(0, MAX_VISIBLE)
      index = 0
      el.replaceChildren(...shown.map(renderItem))
      el.hidden = false
      // 大きさは表示してからでないと測れないので、出してから置き場所を決める
      const { left, top } = resolveWindowPosition(
        measure(textarea, doc),
        { width: el.offsetWidth, height: el.offsetHeight },
        { width: doc.documentElement.clientWidth, height: doc.documentElement.clientHeight },
      )
      el.style.left = `${left}px`
      el.style.top = `${top}px`
      highlight()
    },
    hide() {
      shown = []
      el.hidden = true
      el.replaceChildren()
    },
    isOpen: () => !el.hidden,
    move(delta) {
      if (shown.length === 0) return
      index = (index + delta + shown.length) % shown.length
      highlight()
    },
    current: () => shown[index] ?? null,
    onPick(listener) { pickListener = listener },
  }
}
