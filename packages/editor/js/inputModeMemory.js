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
 * ブラウザが保存を拒んでいるときは、保存先（localStorage）を取り出すこと自体が断られるので、
 * 取り出すのも、読み書きのたびに、失敗を受け止められるところで行う。
 * @param {Pick<Storage, 'getItem'|'setItem'>} [storage] 省略したときは、ブラウザの localStorage
 * @returns {{ recall: () => InputMode, remember: (mode: InputMode) => void }}
 */
export function createInputModeMemory(storage) {
  /** 保存先を答える。取り出せなければ例外になる（使い手の try が受け止める） */
  const storageOf = () => storage ?? localStorage
  return {
    recall() {
      try {
        const mode = storageOf().getItem(STORAGE_KEY)
        return MODES.includes(mode) ? mode : 'textarea'
      } catch {
        return 'textarea'
      }
    },
    remember(mode) {
      try {
        storageOf().setItem(STORAGE_KEY, mode)
      } catch {
        // 覚えられなくても、書く邪魔はしない
      }
    },
  }
}
