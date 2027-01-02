/**
 * 画面なしのテストで要素の代わりに使う、最小限の要素。
 * イベントの受け渡し（親への伝わりを含む）と、属性・子要素・値の保持だけを行う。
 * @param {string} [tag]
 * @returns {EventTarget & Record<string, any>}
 */
export function createFakeElement(tag = 'div') {
  const el = new EventTarget()
  const dispatchOwn = el.dispatchEvent.bind(el)
  Object.assign(el, {
    tag, children: [], attributes: {}, dataset: {}, style: {},
    hidden: false, textContent: '', className: '', value: '', parent: null,
    focused: false,
    focus() { el.focused = true },
    contains(node) { return node === el || el.children.some(child => child.contains?.(node)) },
    setAttribute(name, value) { el.attributes[name] = String(value) },
    getAttribute(name) { return el.attributes[name] ?? null },
    append(...nodes) { nodes.forEach(node => { node.parent = el }); el.children.push(...nodes) },
    replaceChildren(...nodes) { nodes.forEach(node => { node.parent = el }); el.children = nodes },
    getBoundingClientRect: () => ({ left: 10, top: 20, bottom: 40 }),
    // 子で起きたイベントは親にも届く（bubbles のものだけ）
    dispatchEvent(event) {
      const result = dispatchOwn(event)
      if (event.bubbles && el.parent) el.parent.dispatchEvent(event)
      return result
    },
  })
  return el
}

/**
 * 要素を作るだけの、最小限の文書。
 * @returns {{ createElement: typeof createFakeElement }}
 */
export function createFakeDoc() {
  return { createElement: createFakeElement }
}
