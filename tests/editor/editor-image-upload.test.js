import { describe, it } from 'node:test'
import assert from 'node:assert'
import { resolveImagePath, resolveLibraryImagePath, createConverter, writeImageFile, handleImageUpload } from '../../packages/editor/server/image_upload.js'
import { insertImageMarkdown } from '../../packages/editor/js/image_upload.js'
import { uploadImage, addLibraryImage } from '../../packages/editor/js/imageUploader.js'
import { initDropReceiver } from '../../packages/editor/js/dropReceiver.js'
import { getAddedAt } from '../../packages/editor/server/imageLedger.js'
import { distributeImages } from '../../lib/imageDistributor.js'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// ─── ルートテスト（全ツリー green になるまで green にしない） ───────────────────────────────────────────────

describe('画像自動変換器は image_converter 設定に従い手動変換なしで画像を自動変換できる', () => {
  it('"sharp" 設定で変換器が解決されアップロードとビルドの両方で変換が動作する', async () => {
    // アップロード側: sharp ビルトインが解決される
    const { fn, ext } = await createConverter('sharp')
    assert.strictEqual(ext, 'webp')
    assert.strictEqual(typeof fn, 'function')

    // ビルド側: distributeImages が変換してdistに書き込む
    const tmpSrc = fs.mkdtempSync(path.join(os.tmpdir(), 'dist-root-src-'))
    const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'dist-root-dist-'))
    fs.writeFileSync(path.join(tmpSrc, 'photo.jpg'), Buffer.from('fake-image'))
    await distributeImages(tmpSrc, tmpDist, { fn: async (buf) => Buffer.from('converted'), ext: 'webp' })
    assert.ok(fs.existsSync(path.join(tmpDist, 'photo.webp')))
    fs.rmSync(tmpSrc, { recursive: true })
    fs.rmSync(tmpDist, { recursive: true })
  })
})

// ルートテスト
describe('インライン画像挿入 は ドラッグ&ドロップで本文への画像参照挿入ができる', () => {
  it('画像をアップロードするとMarkdown参照URLが得られ本文へ挿入できる', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inline-image-test-'))
    const imageData = Buffer.from('fake-image-data').toString('base64')
    // コンバーターなし: 元のファイル名・拡張子のまま保存
    const { markdownUrl } = await handleImageUpload(
      { imageData, imageFilename: 'photo.jpg', mdFile: 'book/painting/claude-monet.md' },
      { converterFn: (buf) => buf, outputExt: null, baseDir: tmpDir }
    )
    // クライアント側: 受け取ったURLをカーソル位置に挿入
    const content = 'ここに画像を挿入します'
    const result = insertImageMarkdown(content, 5, markdownUrl)
    assert.strictEqual(markdownUrl, '/image/book/painting/claude-monet/photo.jpg')
    assert.ok(result.includes('![](/image/book/painting/claude-monet/photo.jpg)'))
    assert.ok(fs.existsSync(path.join(tmpDir, 'image/book/painting/claude-monet/photo.jpg')))
    fs.rmSync(tmpDir, { recursive: true })
  })
})

// ─── ドロップレシーバー ───────────────────────────────────────────────

const makeFakeTextarea = () => {
  const listeners = {}
  return {
    value: '',
    selectionStart: 0,
    selectionEnd: 0,
    addEventListener(ev, fn) { listeners[ev] = fn },
    listeners,
  }
}

describe('ドロップレシーバーはテキストエリアへの画像ドロップを受け付けできる', () => {
  describe('ドロップレシーバーはドラッグ中のデフォルト動作をキャンセルできる', () => {
    it('dragover でデフォルト動作がキャンセルされる', () => {
      const textarea = makeFakeTextarea()
      initDropReceiver(textarea, () => 'a.md', () => {}, null, async () => null)
      let prevented = false
      textarea.listeners.dragover({ preventDefault: () => { prevented = true } })
      assert.strictEqual(prevented, true)
    })
  })
  describe('ドロップレシーバーはドロップされたファイルリストから画像ファイルを取り出せる', () => {
    it('画像ファイルだけがアップロードされ、Markdown参照がカーソル位置に挿入される', async () => {
      const textarea = makeFakeTextarea()
      textarea.value = 'ここに挿入'
      textarea.selectionStart = 3
      const uploaded = []
      const upload = async (file, mdFile) => {
        uploaded.push({ name: file.name, mdFile })
        return `/image/a/${file.name}`
      }
      let updated = false
      let cancelled = false
      initDropReceiver(textarea, () => 'a.md', () => { updated = true }, () => { cancelled = true }, upload)
      await textarea.listeners.drop({
        preventDefault: () => {},
        dataTransfer: { files: [
          { type: 'image/png', name: 'photo.png' },
          { type: 'text/plain', name: 'memo.txt' },
        ] },
      })
      assert.deepStrictEqual(uploaded, [{ name: 'photo.png', mdFile: 'a.md' }])
      assert.strictEqual(textarea.value, 'ここに![](/image/a/photo.png)挿入')
      assert.strictEqual(textarea.selectionStart, 3 + '![](/image/a/photo.png)'.length)
      assert.strictEqual(updated, true)
      assert.strictEqual(cancelled, true)
    })
  })
  describe('ドロップレシーバーは、追加の途中でテキストエリアの相手が変わったとき、画像を入れずに、行き場の無くなった画像のパスを渡すことができる', () => {
    const dropOne = { preventDefault: () => {}, dataTransfer: { files: [{ type: 'image/png', name: 'photo.png' }] } }

    it('追加の途中で別の記事を開いたら、開いた記事には入れず、更新もしない。置き場はドロップしたときの記事のもの', async () => {
      const textarea = makeFakeTextarea()
      textarea.value = '記事Aの本文'
      let mdFile = 'a.md'
      const uploaded = []
      const upload = async (file, target) => {
        uploaded.push(target)
        // 追加を待っているあいだに、別の記事が開かれる
        mdFile = 'b.md'
        textarea.value = '記事Bの本文'
        return `/image/a/${file.name}`
      }
      let updated = false
      const orphaned = []
      initDropReceiver(textarea, () => mdFile, () => { updated = true }, null, upload, { onOrphaned: (paths) => orphaned.push(...paths) })
      await textarea.listeners.drop(dropOne)
      assert.deepStrictEqual(uploaded, ['a.md'])
      assert.strictEqual(textarea.value, '記事Bの本文')
      assert.strictEqual(updated, false)
      assert.deepStrictEqual(orphaned, ['/image/a/photo.png'])
    })
    it('まとめてドロップした途中で使われなくなっても、先に入った画像は、入った時点で更新に回っている', async () => {
      const textarea = makeFakeTextarea()
      textarea.value = ''
      let active = true
      const updates = []
      const upload = async (file) => {
        // 2枚目の追加を待っているあいだに、入力モードが切り替わる
        if (file.name === 'second.png') active = false
        return `/image/a/${file.name}`
      }
      const orphaned = []
      initDropReceiver(textarea, () => 'a.md', () => updates.push({ active, value: textarea.value }), null, upload,
        { isActive: () => active, onOrphaned: (paths) => orphaned.push(...paths) })
      await textarea.listeners.drop({ preventDefault: () => {}, dataTransfer: { files: [
        { type: 'image/png', name: 'first.png' }, { type: 'image/png', name: 'second.png' },
      ] } })
      assert.deepStrictEqual(updates, [{ active: true, value: '![](/image/a/first.png)' }])
      assert.deepStrictEqual(orphaned, ['/image/a/second.png'])
    })
    it('追加の途中でテキストエリアが使われなくなったら（入力モードの切り替え）、入れずに渡す', async () => {
      const textarea = makeFakeTextarea()
      textarea.value = '本文'
      let active = true
      const upload = async (file) => { active = false; return `/image/a/${file.name}` }
      const orphaned = []
      initDropReceiver(textarea, () => 'a.md', () => {}, null, upload, { isActive: () => active, onOrphaned: (paths) => orphaned.push(...paths) })
      await textarea.listeners.drop(dropOne)
      assert.strictEqual(textarea.value, '本文')
      assert.deepStrictEqual(orphaned, ['/image/a/photo.png'])
    })
  })
})

// ─── 画像アップローダー ───────────────────────────────────────────────

describe('画像アップローダーは画像ファイルをサーバーに送信してMarkdown参照URLを受け取れる', () => {
  const fakeFile = (name) => ({ name, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer })

  it('記事に紐づくアップロードでは mdFile を添えて送信し、Markdown参照URLを受け取る', async () => {
    let captured
    const fetchFn = async (url, opts) => {
      captured = { url, body: JSON.parse(opts.body) }
      return { ok: true, json: async () => ({ markdownUrl: '/image/a/photo.png' }) }
    }
    const markdownUrl = await uploadImage(fakeFile('photo.png'), 'a.md', fetchFn)
    assert.strictEqual(markdownUrl, '/image/a/photo.png')
    assert.strictEqual(captured.url, '/upload-image')
    assert.strictEqual(captured.body.imageFilename, 'photo.png')
    assert.strictEqual(captured.body.mdFile, 'a.md')
    assert.strictEqual(captured.body.imageData, Buffer.from([1, 2, 3]).toString('base64'))
  })

  it('チャンク境界をまたぐサイズのファイルでも base64 が正しく組み立てられる', async () => {
    const bytes = new Uint8Array(0x8000 * 2 + 5).map((_, i) => i % 256)
    const bigFile = { name: 'big.png', arrayBuffer: async () => bytes.buffer }
    let captured
    const fetchFn = async (url, opts) => {
      captured = JSON.parse(opts.body)
      return { ok: true, json: async () => ({ markdownUrl: '/image/a/big.png' }) }
    }
    await uploadImage(bigFile, 'a.md', fetchFn)
    assert.strictEqual(captured.imageData, Buffer.from(bytes).toString('base64'))
  })

  it('失敗応答では null を返す', async () => {
    const fetchFn = async () => ({ ok: false, json: async () => ({ message: 'ng' }) })
    assert.strictEqual(await uploadImage(fakeFile('photo.png'), 'a.md', fetchFn), null)
  })

  it('記事に紐づかない追加では配置パスを imageFilename として送り、mdFile を送らない', async () => {
    let captured
    const fetchFn = async (url, opts) => {
      captured = { url, body: JSON.parse(opts.body) }
      return { ok: true, json: async () => ({ imagePath: 'icons/photo.png' }) }
    }
    const result = await addLibraryImage(fakeFile('photo.png'), 'icons/photo.png', fetchFn)
    assert.deepStrictEqual(result, { ok: true, imagePath: 'icons/photo.png' })
    assert.strictEqual(captured.body.imageFilename, 'icons/photo.png')
    assert.strictEqual('mdFile' in captured.body, false)
  })

  it('記事に紐づかない追加の失敗応答では、失敗の旨とメッセージを返す', async () => {
    const fetchFn = async () => ({ ok: false, json: async () => ({ message: '既に存在します' }) })
    const result = await addLibraryImage(fakeFile('photo.png'), 'icons/photo.png', fetchFn)
    assert.deepStrictEqual(result, { ok: false, message: '既に存在します' })
  })
})

// ─── アップロードエンドポイント ───────────────────────────────────────────────

describe('アップロードエンドポイントは画像を受け取り保存してMarkdown参照URLを返せる', () => {
  it('コンバーターなしのとき元の拡張子でファイルを保存しMarkdown参照URLを返す', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-test-'))
    const imageData = Buffer.from('fake-image-data').toString('base64')
    const result = await handleImageUpload(
      { imageData, imageFilename: 'photo.jpg', mdFile: 'book/test.md' },
      { converterFn: (buf) => buf, outputExt: null, baseDir: tmpDir }
    )
    assert.strictEqual(result.markdownUrl, '/image/book/test/photo.jpg')
    assert.ok(fs.existsSync(path.join(tmpDir, 'image/book/test/photo.jpg')))
    fs.rmSync(tmpDir, { recursive: true })
  })
  it('outputExt を指定したとき指定した拡張子でファイルを保存する', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-test-'))
    const imageData = Buffer.from('fake-image-data').toString('base64')
    const result = await handleImageUpload(
      { imageData, imageFilename: 'photo.jpg', mdFile: 'book/test.md' },
      { converterFn: (buf) => buf, outputExt: 'webp', baseDir: tmpDir }
    )
    assert.strictEqual(result.markdownUrl, '/image/book/test/photo.webp')
    assert.ok(fs.existsSync(path.join(tmpDir, 'image/book/test/photo.webp')))
    fs.rmSync(tmpDir, { recursive: true })
  })
  describe('コンバーターファクトリーは設定から画像コンバーターを生成できる', () => {
    it('設定なしのとき { fn, ext: null } を返す', async () => {
      const { fn, ext } = await createConverter()
      assert.strictEqual(typeof fn, 'function')
      assert.strictEqual(ext, null)
    })
    it('ドライバー関数を渡したとき { fn, ext: null } を返す', async () => {
      const mockDriver = async (buf) => buf
      const { fn, ext } = await createConverter(mockDriver)
      assert.strictEqual(typeof fn, 'function')
      assert.strictEqual(ext, null)
    })
  })
  describe('画像コンバーターは画像をWeb向けフォーマットに変換できる', () => {
    describe('画像コンバーターはドライバー未設定時に画像をそのまま通過させられる', () => {
      it('変換なしで同じバッファを返す', async () => {
        const { fn } = await createConverter()
        const buffer = Buffer.from('test-image-data')
        const result = await fn(buffer)
        assert.strictEqual(result, buffer)
      })
    })
    describe('画像コンバーターは変換ドライバーを通じて画像を変換できる', () => {
      it('ドライバー関数の変換結果を返す', async () => {
        const mockDriver = async (buf) => Buffer.from('converted')
        const { fn } = await createConverter(mockDriver)
        const result = await fn(Buffer.from('original'))
        assert.strictEqual(result.toString(), 'converted')
      })
    })
  })
  describe('パスリゾルバーは編集中ファイルパスから保存先パスとMarkdown参照URLを決定できる', () => {
    it('outputExt なしのとき元の拡張子を保持する', () => {
      const result = resolveImagePath('book/painting/claude-monet.md', 'photo.jpg')
      assert.deepStrictEqual(result, {
        saveSubPath: 'image/book/painting/claude-monet/photo.jpg',
        markdownUrl: '/image/book/painting/claude-monet/photo.jpg'
      })
    })
    it('outputExt を指定したとき指定した拡張子に変換する', () => {
      const result = resolveImagePath('book/painting/claude-monet.md', 'photo.jpg', 'webp')
      assert.deepStrictEqual(result, {
        saveSubPath: 'image/book/painting/claude-monet/photo.webp',
        markdownUrl: '/image/book/painting/claude-monet/photo.webp'
      })
    })
    it('ルートレベルのMDファイルパスでも動作する', () => {
      const result = resolveImagePath('index.md', 'image.png')
      assert.deepStrictEqual(result, {
        saveSubPath: 'image/index/image.png',
        markdownUrl: '/image/index/image.png'
      })
    })
    it('複数の拡張子を持つ画像ファイル名は最後の拡張子のみ対象とする', () => {
      const result = resolveImagePath('posts/entry.md', 'my.photo.jpeg', 'webp')
      assert.deepStrictEqual(result, {
        saveSubPath: 'image/posts/entry/my.photo.webp',
        markdownUrl: '/image/posts/entry/my.photo.webp'
      })
    })
    it('mdFilePath に .. が含まれる場合はエラーになる', () => {
      assert.throws(() => resolveImagePath('../../etc/passwd.md', 'photo.jpg'), /不正な mdFilePath/)
    })
    it('imageFilename にディレクトリパスが含まれる場合は basename のみを使用する', () => {
      const result = resolveImagePath('posts/entry.md', '../../../etc/malice.jpg')
      assert.deepStrictEqual(result, {
        saveSubPath: 'image/posts/entry/malice.jpg',
        markdownUrl: '/image/posts/entry/malice.jpg'
      })
    })
  })
  describe('ファイルライターは変換後の画像データを保存先パスに書き込める', () => {
    it('指定パスにデータを書き込み、中間ディレクトリが存在しなければ作成する', () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'image-upload-test-'))
      const saveSubPath = 'image/book/painting/photo.webp'
      const data = Buffer.from('webp-data')
      writeImageFile(saveSubPath, data, tmpDir)
      const written = fs.readFileSync(path.join(tmpDir, saveSubPath))
      assert.strictEqual(written.toString(), 'webp-data')
      fs.rmSync(tmpDir, { recursive: true })
    })
    it('saveSubPath に .. が含まれ baseDir 外を指す場合はエラーになる', () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'image-upload-test-'))
      assert.throws(
        () => writeImageFile('../../etc/malice.txt', Buffer.from('data'), tmpDir),
        /保存先パスが許可ディレクトリ外です/
      )
      fs.rmSync(tmpDir, { recursive: true })
    })
  })
})

// ─── コンバーターファクトリー（ユーザー指定パス） ───────────────────────────────────────────────

// @vocab: コンバーターファクトリー
describe('コンバーターファクトリー は ユーザー指定パスからコンバーターモジュールを解決できる', () => {
  it('ユーザー指定の変換モジュールを読み込み変換と出力拡張子が機能する', async () => {
    // ルートテスト — ツリーが完成するまで green にしない
    const { fn, ext } = await createConverter('./tests/editor/fixtures/test-converter.js')
    assert.strictEqual(ext, 'webp')
    const result = await fn(Buffer.from('hello'))
    assert.ok(result.toString().startsWith('converted:'))
  })

  describe('コンバーターファクトリー は プロジェクトルートを起点に相対パスを解決できる', () => {
    describe('コンバーターファクトリー は モジュールの変換関数（デフォルトエクスポート）を返せる', () => {
      it('デフォルトエクスポートの関数が変換結果を返す', async () => {
        const { fn } = await createConverter('./tests/editor/fixtures/test-converter.js')
        const result = await fn(Buffer.from('hello'))
        assert.ok(result.toString().startsWith('converted:'))
      })
    })
    describe('コンバーターファクトリー は モジュールの出力拡張子（ext エクスポート）を返せる', () => {
      it('ext エクスポートの値を返す', async () => {
        const { ext } = await createConverter('./tests/editor/fixtures/test-converter.js')
        assert.strictEqual(ext, 'webp')
      })
    })
  })

  describe('コンバーターファクトリー は 指定パスのモジュールが存在しないときパススルーにフォールバックできる', () => {
    it('存在しないパスのとき fn は入力をそのまま返し ext は null になる', async () => {
      const buf = Buffer.from('test')
      const { fn, ext } = await createConverter('./nonexistent-path.js')
      assert.strictEqual(await fn(buf), buf)
      assert.strictEqual(ext, null)
    })
  })
})

// ─── コンバーターファクトリー（ビルトイン名） ───────────────────────────────────────────────

describe('コンバーターファクトリー は ビルトイン名からビルトインコンバーターを解決できる', () => {
  it('"sharp" を指定したとき変換関数と出力拡張子 "webp" が得られる', async () => {
    const { fn, ext } = await createConverter('sharp')
    assert.strictEqual(ext, 'webp')
    assert.strictEqual(typeof fn, 'function')
  })

  describe('コンバーターファクトリー は "sharp" 指定でビルトインsharpコンバーターを読み込める', () => {
    it('"sharp" を指定したとき ext が "webp" になる（パススルーでなく sharp が解決された証拠）', async () => {
      const { ext } = await createConverter('sharp')
      assert.strictEqual(ext, 'webp')
    })
  })

  describe('コンバーターファクトリー は ビルトインコンバーターが利用不可のときパススルーにフォールバックできる', () => {
    it('存在しないビルトイン名のとき fn は入力をそのまま返し ext は null になる', async () => {
      const buf = Buffer.from('test')
      const { fn, ext } = await createConverter('nonexistent-builtin')
      assert.strictEqual(await fn(buf), buf)
      assert.strictEqual(ext, null)
    })
  })
})

// ─── Markdown挿入器 ───────────────────────────────────────────────

describe('Markdown挿入器 は 空白や括弧を含む名前の画像でも、記法を壊さない宛先で画像参照を挿入できる', () => {
  it('空白や括弧を含むパスは、記法を壊さない宛先に直して挿入する', () => {
    const result = insertImageMarkdown('前後', 1, '/image/post/my photo (1).png')
    assert.strictEqual(result, '前![](/image/post/my%20photo%20%281%29.png)後')
  })
  it('記法を壊さないパスは、今までどおりそのまま挿入する', () => {
    const result = insertImageMarkdown('前後', 1, '/image/post/photo.jpg')
    assert.strictEqual(result, '前![](/image/post/photo.jpg)後')
  })
})

describe('Markdown挿入器はカーソル位置に画像参照を挿入できる', () => {
  it('カーソル位置に ![](url) 形式の画像参照を挿入する', () => {
    const result = insertImageMarkdown('前の文章後の文章', 5, '/image/photo.jpg')
    assert.strictEqual(result, '前の文章後![](/image/photo.jpg)の文章')
  })
  it('カーソルが先頭のとき文章の先頭に挿入される', () => {
    const result = insertImageMarkdown('文章', 0, '/image/photo.jpg')
    assert.strictEqual(result, '![](/image/photo.jpg)文章')
  })
  it('カーソルが末尾のとき文章の末尾に挿入される', () => {
    const result = insertImageMarkdown('文章', 2, '/image/photo.jpg')
    assert.strictEqual(result, '文章![](/image/photo.jpg)')
  })
})

// ─── 画像ライブラリからの画像追加（US-04） ───────────────────────────────────────────────

// @vocab: 画像ライブラリ
describe('画像ライブラリ は 記事編集を経由せずに画像を追加できる', () => {
  it('配置パスを指定した追加で画像が src/image 配下に保存され、追加日時が記録され、保存パスが返る', async () => {
    // ルートテスト — ツリーが完成するまで green にしない
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-add-test-'))
    const ledgerPath = path.join(tmpDir, 'image-library.json')
    const imageData = Buffer.from('fake-image-data').toString('base64')
    const result = await handleImageUpload(
      { imageData, imageFilename: 'photos/2026/test.jpg' },
      { converterFn: (buf) => buf, outputExt: null, baseDir: tmpDir, ledgerPath }
    )
    assert.strictEqual(result.imagePath, 'image/photos/2026/test.jpg')
    assert.strictEqual(result.markdownUrl, '/image/photos/2026/test.jpg')
    assert.ok(fs.existsSync(path.join(tmpDir, 'image/photos/2026/test.jpg')))
    assert.ok(getAddedAt(ledgerPath, 'image/photos/2026/test.jpg'))
    fs.rmSync(tmpDir, { recursive: true })
  })

  describe('パスリゾルバー は 記事に紐づかない画像の保存先を、指定された配置パスから導出できる', () => {
    it('ディレクトリ階層を含む配置パスをそのまま image/ 配下に導出する', () => {
      const result = resolveLibraryImagePath('photos/2026/test.jpg')
      assert.deepStrictEqual(result, {
        saveSubPath: 'image/photos/2026/test.jpg',
        markdownUrl: '/image/photos/2026/test.jpg'
      })
    })
    it('ファイル名のみの配置パスは image/ 直下に導出する', () => {
      const result = resolveLibraryImagePath('test.jpg')
      assert.deepStrictEqual(result, {
        saveSubPath: 'image/test.jpg',
        markdownUrl: '/image/test.jpg'
      })
    })
    it('outputExt を指定したとき拡張子を差し替える', () => {
      const result = resolveLibraryImagePath('photos/test.jpg', 'webp')
      assert.deepStrictEqual(result, {
        saveSubPath: 'image/photos/test.webp',
        markdownUrl: '/image/photos/test.webp'
      })
    })
    it('配置パスが image/ の外を指す場合はエラーになる', () => {
      assert.throws(() => resolveLibraryImagePath('../secret.jpg'), /不正な配置パス/)
      assert.throws(() => resolveLibraryImagePath('photos/../../secret.jpg'), /不正な配置パス/)
      assert.throws(() => resolveLibraryImagePath('/etc/malice.jpg'), /不正な配置パス/)
    })
    it('冗長な区切りは正規化される', () => {
      const result = resolveLibraryImagePath('./photos//test.jpg')
      assert.deepStrictEqual(result, {
        saveSubPath: 'image/photos/test.jpg',
        markdownUrl: '/image/photos/test.jpg'
      })
    })
  })

  describe('アップロードエンドポイント は 記事に紐づかない画像の追加を受け付け、既存の画像を上書きせずに保存して追加日時を記録できる', () => {
    it('既存の画像と同名の配置パスのとき保存せずエラーになり、既存の画像は変更されない', async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-add-test-'))
      const existingPath = path.join(tmpDir, 'image/photos/test.jpg')
      fs.mkdirSync(path.dirname(existingPath), { recursive: true })
      fs.writeFileSync(existingPath, 'existing-data')
      const imageData = Buffer.from('new-data').toString('base64')
      await assert.rejects(
        handleImageUpload(
          { imageData, imageFilename: 'photos/test.jpg' },
          { converterFn: (buf) => buf, outputExt: null, baseDir: tmpDir }
        ),
        /同名のファイルが既に存在します/
      )
      assert.strictEqual(fs.readFileSync(existingPath, 'utf-8'), 'existing-data')
      fs.rmSync(tmpDir, { recursive: true })
    })
    it('outputExt があるとき重複判定は変換後の保存パスに対して行われる', async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-add-test-'))
      const existingPath = path.join(tmpDir, 'image/photos/test.webp')
      fs.mkdirSync(path.dirname(existingPath), { recursive: true })
      fs.writeFileSync(existingPath, 'existing-data')
      const imageData = Buffer.from('new-data').toString('base64')
      await assert.rejects(
        handleImageUpload(
          { imageData, imageFilename: 'photos/test.jpg' },
          { converterFn: (buf) => buf, outputExt: 'webp', baseDir: tmpDir }
        ),
        /同名のファイルが既に存在します/
      )
      fs.rmSync(tmpDir, { recursive: true })
    })
    it('記事に紐づく既存のアップロード（mdFile あり）の挙動は変わらない（上書き可）', async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-add-test-'))
      const imageData = Buffer.from('new-data').toString('base64')
      const first = await handleImageUpload(
        { imageData, imageFilename: 'photo.jpg', mdFile: 'book/test.md' },
        { converterFn: (buf) => buf, outputExt: null, baseDir: tmpDir }
      )
      const second = await handleImageUpload(
        { imageData, imageFilename: 'photo.jpg', mdFile: 'book/test.md' },
        { converterFn: (buf) => buf, outputExt: null, baseDir: tmpDir }
      )
      assert.strictEqual(first.markdownUrl, second.markdownUrl)
      fs.rmSync(tmpDir, { recursive: true })
    })
  })

  describe('新規作成UI は 画像ファイルを選んで配置パスを指定し、記事と同じ導線で画像を追加して表示対象にできる', () => {
    it('DOM配線のため自動テストなし（受け入れテスト・手動確認で検証）', () => {})
  })
})
