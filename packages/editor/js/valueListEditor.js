/**
 * @vocab 値の並び編集器
 * @test tests/editor/valueListEditor.test.js
 * #値が複数ある項目 の値の並びを持ち、値を足す・外す・順番を入れ替える操作を受けて書き換える。
 * 書き換えるたびに、onChange で登録された使い手（欄の並びを出しなおす #フォーム描画器 、
 * 全文に反映する #全文同期器 ）に、新しい並びを知らせる。
 * 足す欄に入っている値は commit で並びの最後に足し、足す欄を空に戻す。
 * 足す欄で #補完 の候補が選ばれたときも、使い手が commit を呼べば、入った値がそのまま並びに足される。
 * @param {{ values: string[], addInput: { value: string } }} deps values は最初の並び、addInput は足す欄
 * @returns {{ values: () => string[], add: (value: string) => void, remove: (index: number) => void,
 *             move: (index: number, delta: -1|1) => void, commit: () => void,
 *             onChange: (listener: (values: string[]) => void) => void }}
 *   move は、index の値を delta（-1 が前、1 が後ろ）の隣の値と入れ替える
 */
export function createValueListEditor({ values: initialValues, addInput }) {
  let values = [...initialValues]
  /** @type {((values: string[]) => void)[]} */
  const listeners = []

  const change = (next) => {
    values = next
    listeners.forEach(listener => listener([...values]))
  }

  const add = (value) => change([...values, value])

  return {
    values: () => [...values],
    add,
    remove(index) {
      if (index < 0 || index >= values.length) return
      change(values.filter((_, i) => i !== index))
    },
    move(index, delta) {
      const to = index + delta
      if (index < 0 || index >= values.length || to < 0 || to >= values.length) return
      const next = [...values]
      ;[next[index], next[to]] = [next[to], next[index]]
      change(next)
    },
    commit() {
      const value = addInput.value.trim()
      if (value === '') return
      addInput.value = ''
      add(value)
    },
    onChange(listener) { listeners.push(listener) },
  }
}
