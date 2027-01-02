/**
 * 入力モード。'textarea' がテキストエリアモード、'form' がフォームモード。
 * @typedef {'textarea'|'form'} InputMode
 */

const STORAGE_KEY = 'editor-input-mode'
const MODES = ['textarea', 'form']

/**
 * @vocab 入力モード記憶器
 * @test tests/editor/inputModeMemory.test.js
 * 最後に使った #入力モード を覚えておき、次に開くときに答える。
 * まだ覚えていない、または保存先が使えないときは、テキストエリアモードと答える。
 * @param {Pick<Storage, 'getItem'|'setItem'>} [storage]
 * @returns {{ recall: () => InputMode, remember: (mode: InputMode) => void }}
 */
export function createInputModeMemory(storage = localStorage) {
  return {
    recall() {
      try {
        const mode = storage.getItem(STORAGE_KEY)
        return MODES.includes(mode) ? mode : 'textarea'
      } catch {
        return 'textarea'
      }
    },
    remember(mode) {
      try {
        storage.setItem(STORAGE_KEY, mode)
      } catch {
        // 覚えられなくても、書く邪魔はしない
      }
    },
  }
}
