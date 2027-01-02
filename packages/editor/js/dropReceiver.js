import { insertImageMarkdown } from './image_upload.js'
import { uploadImage } from './imageUploader.js'

/** ドロップされたもののうち、画像ファイルだけを、ドロップした順に取り出す */
const imageFilesOf = (e) => [...(e.dataTransfer?.files ?? [])].filter(f => f.type.startsWith('image/'))

/**
 * 画像を1枚ずつ順に #画像アップローダー でサイトに追加し、追加できるたびに、返ってきた画像のパスを渡す。
 * 1枚ずつ待つので、追加にかかる時間が画像ごとに違っても、渡す順は files の順になる。
 * 追加できなかった画像（断られた、通信に失敗した）は飛ばし、原因をコンソールに残す。
 * @param {File[]} files
 * @param {string} mdFile 画像の置き場を決める記事のパス
 * @param {typeof uploadImage} upload
 * @param {(path: string, file: File) => void} onAdded
 * @returns {Promise<string[]>} 追加できなかった画像のファイル名
 */
export const addImagesInOrder = async (files, mdFile, upload, onAdded) => {
  /** @type {string[]} */
  const failed = []
  for (const file of files) {
    const path = await upload(file, mdFile).catch((error) => {
      console.error(`画像をサイトに追加できませんでした: ${file.name}`, error)
      return null
    })
    if (path) onAdded(path, file)
    else failed.push(file.name)
  }
  return failed
}

/**
 * @vocab ドロップレシーバー
 * @vocab ドロップレシーバー拡張
 * @test tests/editor/editor-image-upload.test.js
 * @test tests/editor/auto-preview.test.js
 * テキストエリアへの画像ドロップを受け付け、#画像アップローダー で送信した結果の
 * Markdown 参照を #Markdown挿入器 でカーソル位置に挿入する。
 * 追加の途中でテキストエリアの相手が変わったとき（別の記事を開いた、入力モードを切り替えた）は、
 * 画像を入れず、行き場の無くなった画像の Markdown 参照 URL を onOrphaned に渡す
 * （開いた先の記事に画像が入って、そのまま自動保存されるのを防ぐ）。画像の置き場は、ドロップしたときの記事のもの。
 * @param {HTMLTextAreaElement} textarea
 * @param {() => string} getMdFile
 * @param {() => void} onUpdate 挿入後の更新（プレビュー更新、全文への反映）。画像を1枚入れるたびに呼ぶ
 * @param {() => void} [cancelPendingDebounce] ドロップ時に保留中の自動更新を取り消す
 * @param {typeof uploadImage} [upload]
 * @param {{ isActive?: () => boolean, onOrphaned?: (paths: string[]) => void }} [options]
 *   isActive は、テキストエリアがいまも書き換えを受けられるか（出ている入力モードのものか）を答えるもの
 */
export const initDropReceiver = (textarea, getMdFile, onUpdate, cancelPendingDebounce, upload = uploadImage, options = {}) => {
  const { isActive = () => true, onOrphaned = () => {} } = options
  textarea.addEventListener('dragover', (e) => {
    e.preventDefault()
  })
  textarea.addEventListener('drop', async (e) => {
    e.preventDefault()
    if (cancelPendingDebounce) cancelPendingDebounce()
    // 追加の途中で別の記事に切り替わっても、置き場はドロップしたときの記事のものにする
    const mdFile = getMdFile()
    /** @type {string[]} */
    const orphaned = []
    await addImagesInOrder(imageFilesOf(e), mdFile, upload, (markdownUrl) => {
      if (getMdFile() !== mdFile || !isActive()) {
        orphaned.push(markdownUrl)
        return
      }
      const start = textarea.selectionStart
      const content = textarea.value
      const next = insertImageMarkdown(content, start, markdownUrl)
      textarea.value = next
      textarea.selectionStart = textarea.selectionEnd = start + (next.length - content.length)
      // 1枚入れるたびに更新に回す。まとめて最後に回すと、残りの追加を待つあいだに入力モードが
      // 切り替わったとき、先に入った画像が全文に届かないまま失われる
      if (onUpdate) onUpdate()
    })
    if (orphaned.length > 0) onOrphaned(orphaned)
  })
}

/**
 * 項目の欄の、画像をドロップできる場所。 #フォーム描画器 が、画像の型の項目の欄に添えて返す。
 * area がドロップを受ける要素、multiple が値を何枚も並べる項目か、put が画像のパスを欄に入れる操作
 * （ #値が複数ある項目 では並びの末尾に足す）、note がその項目の欄に知らせを出す操作（空の文字で消す）。
 * @typedef {{ area: HTMLElement, multiple: boolean, put: (path: string) => void, note: (message: string) => void }} FieldDropArea
 */

/** ドラッグで運ばれているものが、ファイルか */
const carriesFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files')

/**
 * @vocab ドロップレシーバー
 * @test tests/editor/fieldDropReceiver.test.js
 * 画像の型の項目の欄への画像ドロップを受け付け、 #画像アップローダー でサイトに追加して、返ってきた画像のパスを欄に入れる。
 * 画像の置き場は、本文へのドロップと同じ（編集中の記事のパスから決まる）。
 * - まとめてドロップされた画像は、1枚ずつ順に追加し、ドロップした順に欄に入れる。
 *   追加の途中で続けてドロップされた分は、前の分が済んでから順に追加する
 * - 値が1つの項目には、最初の1枚だけを追加して入れる
 * - ファイルを欄の上に運んでいるあいだは、欄に目印（data-dropping）を付ける
 * - ファイルでないもの（文字など）のドロップには、手を出さない
 * - サイトに追加できなかった画像は欄に入れず、その画像の名前を欄に知らせる
 * - 追加の途中で欄が使われなくなったとき（別の記事や入力モードへの切り替え）は、欄には入れず、
 *   行き場の無くなった画像のパスを onOrphaned に渡す
 * @param {FieldDropArea} drop
 * @param {() => string} getMdFile
 * @param {{ upload?: typeof uploadImage, cancelPendingDebounce?: () => void,
 *           isActive?: () => boolean, onOrphaned?: (paths: string[]) => void }} [options]
 *   cancelPendingDebounce は、ドロップ時に保留中の自動更新を取り消すもの（画像が入った時点の内容で更新しなおすため）。
 *   isActive は、欄がいまも書き換えを受けられるかを答えるもの
 */
export const initFieldDropReceiver = (drop, getMdFile, options = {}) => {
  const { upload = uploadImage, cancelPendingDebounce, isActive = () => true, onOrphaned = () => {} } = options
  const { area } = drop
  /** 追加の済んでいないドロップの数と、そのあいだに追加できなかった画像の名前 */
  let pending = 0
  /** @type {string[]} */
  let failed = []
  /** 前のドロップの追加が済むのを待つための列 */
  let queue = Promise.resolve()

  /**
   * ドロップ1回分の画像を、順に追加して欄に入れる。
   * @param {File[]} files
   * @param {string} mdFile
   */
  const receive = async (files, mdFile) => {
    /** @type {string[]} */
    const orphaned = []
    failed.push(...await addImagesInOrder(files, mdFile, upload, (path) => {
      if (isActive()) drop.put(path)
      else orphaned.push(path)
    }))
    pending -= 1
    if (orphaned.length > 0) onOrphaned(orphaned)
    drop.note(failed.length > 0 ? `サイトに追加できなかった画像があります: ${failed.join('、')}` : '')
  }

  area.addEventListener('dragover', (e) => {
    if (!carriesFiles(e)) return
    e.preventDefault()
    area.dataset.dropping = 'true'
  })
  area.addEventListener('dragleave', (e) => {
    // 欄の中の部品へ移っただけのときは、まだ欄の上にいる
    if (e.relatedTarget && area.contains(e.relatedTarget)) return
    delete area.dataset.dropping
  })
  area.addEventListener('drop', (e) => {
    delete area.dataset.dropping
    if ((e.dataTransfer?.files?.length ?? 0) === 0) return
    e.preventDefault()
    if (cancelPendingDebounce) cancelPendingDebounce()
    const images = imageFilesOf(e)
    const files = drop.multiple ? images : images.slice(0, 1)
    // 追加の途中で別の記事に切り替わっても、置き場はドロップしたときの記事のものにする
    const mdFile = getMdFile()
    // 前の知らせは、追加の済んでいないドロップが無くなってから入れ替える
    if (pending === 0) failed = []
    pending += 1
    queue = queue.then(() => receive(files, mdFile))
  })
}
