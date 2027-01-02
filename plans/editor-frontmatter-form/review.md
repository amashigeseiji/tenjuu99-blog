# コードレビュー: フロントマターフォーム（入力モード切り替え）

根拠はコード・テスト・diff のみ（設計資料・計画資料・ドキュメント類は読んでいない）。
`npm test` は 1087 件中 1083 pass / 0 fail / 4 skipped。受け入れテスト（`tests/acceptance/editor-frontmatter-form.spec.ts`）は Playwright が要るため実行していない。
以下の「不具合の疑い」はすべて静的に読んだ結果で、実際に動かして再現はしていない。

## 総評

全文を「項目の並び＋本文」に可逆に分け（`splitFrontmatterFields`）、書き換えた行だけ差し替えて組み立てなおす（`composeArticle`）、という中心の設計は明快で、テストもその不変条件（何も書き換えなければ 1 文字も変わらない）を直接押さえている。純粋な部分の品質は高い。

弱いのは、その純粋な部分を画面につなぐところである。

- 「全文のテキストエリアを書き換えたら `inputMode.refresh()` を呼ぶ」という約束事が `editor.js` に 3 箇所散っており、破るとデータを失う。しかもその経路を確かめるテストが無い
- 項目の欄の補完は、本文用の補完コントローラーに匿名のラムダを差し込んで成立させており、その帰結（Escape 後・決定後・値の途中での挙動）が名前もテストも持たない
- フロントマターの文法が `lib/pageData.js` と二重実装で、両者を突き合わせるテストが無い

## リスク・ネガティブな点（重い順）

### 1. 全文の入れ替えと `refresh()` の対が約束事になっている（データ喪失につながる）

`packages/editor/js/editor.js` で `textarea.value = ...` の直後に `inputMode.refresh()` を呼ぶ箇所が 3 つある（`showArticleInPlace`、`onArticleCreated`、削除の `onSuccess`）。`fullTextSynchronizer` は `start` 時点の `split` を握り続け、欄や本文への入力のたびに `fullTextarea.value = compose(session.split, ...)` で全文を**上書き**する。したがって、全文を入れ替えたのに `refresh()` を忘れた経路がひとつでもあると、フォームモードでの次の 1 打鍵で「前の記事のフロントマター＋本文」が新しい記事の全文に書き込まれ、自動保存でそのファイルに保存される。

- 今ある 3 箇所は揃っているが、揃っていることを保証する仕組みが無い（「全文を入れ替える」という操作に名前が無く、`textarea.value =` と `setCurrentFile` と `refresh` を毎回並べている）
- 受け入れテストのシナリオ 3「別の記事を開く」は `gotoWithRetry`（ページ全体の読み込み）で、サイドバーからのその場切り替え（`showArticleInPlace`）をフォームモードで通すテストが無い。最も危ない経路が未検査
- `let inputMode = { refresh: () => {} }` という仮置きを後で差し替える書き方も、この約束事を読み取りにくくしている

### 2. 項目の欄の補完の規則が匿名で、帰結が検査されていない

`createFieldCompletion`（`completionController.js`）は、欄の補完の文脈を `detect: (text, cursor) => cursor > 0 ? { target: kind, query: text.slice(0, cursor), from: 0 } : null` というラムダで与えている。本文用コントローラーの状態機械は「`from` が記法の始まりを指し、決めるとカーソルが記法の外へ出る」ことを前提にしているので、`from` が常に 0 であることから次が導かれる。

- **Escape 後は欄を空にするまで補完が戻らない**: `dismissedFrom = context.from`（= 0）が、`detect` が `null` を返す（カーソルが先頭）まで解除されない。意図かもしれないが、コメントにもテストにも無い
- **決めた直後に補完がもう一度走る**: `apply` → `input` → `update` で、入った値そのものが絞り込みの文字になる。画像で閉じるのは、値（`/image/...`）が候補のラベル（`image.path`）の部分文字列にならないという偶然による。値とラベルが一致しうる種類（`KINDS` に先に入れてある `category`・`template`）を足すと、決めた直後にウィンドウが開きなおすはず
- **値の途中で決めると後ろが残る**: 置き換える範囲は `[0, selectionStart)` で、カーソルより後ろはそのまま残る
- **既に入っている値からは絞り込めない**: `/image/a.png` や `"/image/a.png"`（引用符つき）を少し直しても、その文字列は `image.path` に含まれないので候補が出ない。空にして打ちなおす必要がある

テストは 5 件あるが、いずれも「空の欄に打つ → 決める」だけで、上の 4 つは通っていない。

### 3. フロントマターの文法の二重実装（`lib/pageData.js` との食い違いの余地）

`frontmatterFieldSplitter.js` は `lib/pageData.js` の読み方を写している（詳細は「重複」の節）。コメントに「合わせる」とあるだけで、突き合わせるテストが無い。すでに 1 点食い違いがある。

- `findValueEnd` の `![...value].some((_, i) => i > 0 && isUnescapedQuoteAt(value, i))` は、`[...value]` がコードポイント単位、`isUnescapedQuoteAt` が UTF-16 単位で数えるため、絵文字などサロゲートペアを含む値では末尾の数文字を調べない。たとえば `title: "🎉🎉🎉"x` は、`lib` 側（`hasUnescapedQuote`）では 1 行の値だが、こちらでは「閉じていない文字列の始まり」と読み、後ろに `"` で終わる行があればそこまでを 1 つの複数行項目（書き換え不可）にまとめてしまう。行そのものは保たれるので内容は失われないが、欄の出方が実際の解釈とずれる

### 4. 欄への入力が、握っている `split` の構造を変えうる

`rewriteLine` は欄の値をそのまま `name: value` と書く。欄に `"abc`（閉じない引用符）や `[` を打つと、サイト側の解釈ではその行が複数行の値の始まりになり、後続の項目を飲み込む。フォームは古い `split` のまま表示を続け、次に `refresh` / 切り替えをした時点で欄の並びが変わる。テキストエリアで同じことを書けるので新しい危険ではないが、「項目ごとの欄」という見た目が与える安全の期待とは合わない。検査も警告も無い。

### 5. 種類（kind）の扱い

- `fieldKindResolver.js` の `KINDS` に `category`・`template` があるが、対応する振る舞いがどこにも無い（`data-field-kind` が付くだけ）。先取りの語彙で、上の 2. のとおり、足したときに今の仕組みのままでは動かない
- 項目の種類と補完対象の対応が「名前が同じ」こと（`targets[kind]`）だけで結ばれている。`KINDS`・`FieldKind` の typedef・`editor.js` の `completionTargets` のキー・`blog.json` の 4 箇所が、文字列の一致で暗黙に連動する
- `kinds` は `matchTemplate` が選んだ 1 件（最長の接頭辞）のものしか見ない。深いディレクトリに新規ファイル用の設定を足すと、浅い設定の `kinds` が黙って効かなくなる（テストで意図として固定されているが、設定する人には見えにくい）。新規ファイルの雛形の設定に、別の関心（既存記事の欄の種類）を相乗りさせた結果である
- `FrontmatterTemplateConfig` の typedef（`frontmatter_template.js`）は更新されず、`kinds` は `fieldKindResolver.js` の引数の型に交差型で書かれているだけ

### 6. 既存の装置の名前と契約が、一般化に追いついていない

- `createCompletionWindow({ textarea: null, measure: (_textarea, doc) => measureFieldPosition(doc.activeElement) })`（`editor.js`）: 必須の `textarea` に `null` を渡し、位置は「その時点でフォーカスのある要素」から測る。`show()` が呼ばれるのは打っている欄にフォーカスがあるとき、という暗黙の前提に依る
- `createCompletionController` の引数名 `textarea`、`applyBodyRewrite`（本文書き換え器）が、`input` 要素にも使われる。読み手は「本文」と書かれたコードが欄でも動くことを `createFieldCompletion` から逆算する必要がある
- `onPick` の登録を `update` の中（`show` の直前）へ移したのは、分け合うための最小の変更としては妥当だが、「ウィンドウの持ち主」という概念が `onPick` の副作用としてしか存在しない
- 欄を並べなおすたびに欄ごとに新しいコントローラーを作る。古いものは要素ごと捨てられるので漏れはしないが、ウィンドウが開いたまま並べなおされた場合（取り込みによる `showArticleInPlace` など）に閉じる経路が無い

### 7. そのほか

- `blog.json` に受け入れテスト専用の設定（`acceptance-frontmatter-form/`）が入っている。サンプルサイトの設定にテストの都合が混ざる
- `splitFrontmatterFields` / `composeArticle` の CRLF 対応はテストされているが、本番では `split(fullTextarea.value)` しか呼ばれず、`textarea.value` は改行を LF に揃えるので、この経路には届かない（害は無いが、動かないコードを保っている）
- モードを切り替えるたび、また欄に打つたびに `value` を代入するので、全文側・本文側の取り消し履歴（Ctrl+Z）が切れる。全文同期器のコメントは input イベントを出さない理由だけを述べ、この代償には触れていない
- `#bodyTextArea`・`#formMode`・`#frontmatterForm`・切り替えボタンは存在を確かめずに使う（`inputModeNotice` や `statusEl` は確かめている）。テンプレートを差し替えた環境で欠けていると `bootstrap` 全体が止まる
- `.completion-window` が 1 個から 3 個（全文用・本文用・欄用）に増えた
- `FieldInput.name` は本体では誰も読まない（テストだけが読む）
- `SplitArticle.segments` の先頭には、開始区切りの行の残り（通常は空文字）が `other` として必ず入る。typedef の「head はフロントマターの開始区切りまで」からは読み取りにくく、テストの `[{ index: 1 }]` で初めて気づく

## 観点ごとの評価

### 理解が容易か — 良い（配線を除く）

- 各モジュールが 1 つの役割を持ち、JSDoc が「何をするか・しないか」を文で述べている。`inputModeSwitcher.js` の箇条書き、`fullTextSynchronizer.js` の「全文には入力のイベントを出さない（理由つき）」は、設計の判断がコードから読める好例
- `SplitArticle` の typedef が不変条件（`head + segments + tail + body` がもとの全文）を言葉で定義し、`frontmatterFieldWriter.test.js` の最初のテストがそれを 7 つの標本で確かめている
- テスト名が「〜ことができる」の形で振る舞いを述べ、仕様として読める
- 読みにくいのは `editor.js`。入力モードの配線が 50 行ほどの匿名のつなぎで、`inputMode` の仮置き、`render` の中での種類の解決と補完の取り付け、`measure` の差し替えが一度に現れる。概念（フォームモードでは全文が真で、欄はその写し）はコメント 2 行に頼っている

### 拡張が容易か — 中

| 次の変更 | 触る場所 | 所見 |
|---|---|---|
| 種類を足す（例: category） | `KINDS`・typedef、補完対象に `fieldValue`、`editor.js` の `completionTargets`、`blog.json` | 4 箇所が名前で連動。さらに上の 2.（決定後に開きなおす）に当たる |
| 複数行・配列の値を書き換え可能にする | `frontmatterFormRenderer` の分岐、`composeArticle` の `!segment.multiline`、`rewriteLine` | 入口は見える。`edits` が「位置 → 1 行の文字列」なので形の変更が要る |
| 欄から項目を足す・消す | `composeArticle` と `edits` のモデル全体 | 今のモデル（既にある項目の位置への上書き）では表せない |
| 入力モードを 3 つ目に増やす | `inputModeSwitcher` の `show`（`next !== 'form'` の二値）、`buttons`、`MODES` | 二値前提が数箇所 |
| 欄の見た目を変える | `frontmatterFormRenderer` と CSS のみ | 閉じている |
| 文法を変える（`lib` 側） | `lib/pageData.js` と `frontmatterFieldSplitter.js` の両方 | 片方だけ直しても落ちるテストが無い |

分解・書き戻し・描画・同期・切り替え・記憶が依存の注入でつながっており、個々の差し替えは容易。広がるのは種類と文法の 2 つ。

### ロバストか — 純粋な部分は良い、つなぎは弱い

良い点:

- 書き換えていない行は `segment.lines` をそのまま返し、もとと同じ値を渡された項目も触らない（`composeArticle`）。打って戻せば書き方も戻る
- 分けられない記事（閉じ忘れ）ではテキストエリアにとどまり、覚えを書き換えない（`inputModeSwitcher`、テストあり）
- 並べなおす前の欄への入力を `session !== current` で捨てる（`fullTextSynchronizer`、テストあり）
- `localStorage` が使えない・知らない値が残っている場合の既定（`inputModeMemory`、テストあり）
- 欄での Enter が公開（フォーム送信）を起こさないよう止め、補完が先に引き受ける順序もコメントで述べている（`frontmatterFormRenderer`、テストあり）。欄と本文の欄に `name` を付けず、`FormData` に混ざらないようにしている

弱い点は「リスク」の 1〜4・6。

### 匿名の処理

量は少なめ（本体で 10 箇所ほど）で、大半は正当。正当でないものが 2 群ある。

| 場所 | 処理 | 検査 | 判断 |
|---|---|---|---|
| `completionController.js` `createFieldCompletion` 内の `detect` ラムダ | 欄の補完の文脈の規則（カーソルが先頭でなければ、手前の全体が絞り込みの文字、`from` は 0） | 間接（5 件、空の欄から決めるまで） | **正当でない**。欄の補完の挙動を決める規則そのもので、Escape・決定後・値の途中の挙動がここから出る。名前を持つ関数にして単体で検査すべき |
| 同 `{ candidates, notation: target.fieldValue }` | 補完対象を欄用に読み替える | 間接 | 許容。ただし `notation` という名前に値を入れる読み替えは、読み手に一段の推論を強いる |
| `editor.js` の `render: (fields) => {...}` | 種類の解決（`resolveFieldKind` に開いている記事のパスとテンプレート設定を渡す）＋欄ごとの補完の取り付け | 受け入れテストのみ | **正当でない寄り**。3 つの装置をつなぐ要で、`npm test` では一度も走らない |
| `editor.js` の `measure: (_textarea, doc) => measureFieldPosition(doc.activeElement)` | ウィンドウの位置を「フォーカスのある要素」から測る | 無し（`measureFieldPosition` 自体にも単体テストが無い） | **正当でない寄り**。暗黙の前提を含む |
| `editor.js` の `onSynced: () => { debouncedSave(); debouncedUpdate() }`、本文の欄のドロップ後の `() => fullTextSynchronizer.sync()` | 保存とプレビュー更新の契機 | 受け入れテスト（ドロップは無し） | 配線として正当。ただしドロップ後の扱いが全文側（`updatePreview` を直接呼び、保存はしない）と食い違う |
| `frontmatterFieldSplitter.js` `findValueEnd` 内の `![...value].some(...)` | 「値の中に閉じの引用符が無い」の判定（`lib` の `hasUnescapedQuote` に当たる） | 間接 | **正当でない**。`lib` では名前のある関数で、ここでは匿名にした結果、上の 3. の食い違いが入っている |
| 同 `splitFrontmatterFields` 内の終了区切り・直後の改行の切り出し | `tail` / `body` の境界 | 間接（往復のテスト） | 正当（短く、往復で押さえている） |
| 同 非公開の `findListEnd`・`findStringEnd`・`findJsonEnd`・`toSegments` | 値の終わりの探索 | 公開関数経由のみ | 名前はあるので読める。閉じない複数行文字列、次の項目に遮られた複数行 JSON、同名の項目の重複、の標本がテストに無い |
| `frontmatterFormRenderer.js` の `keydown` リスナー | Enter で送信させない | 直接（2 件） | 正当 |
| `fullTextSynchronizer.js` の欄ごとの `input` リスナー | 入力を `edits` に記録して反映 | 直接 | 正当 |
| `frontmatterFieldWriter.js` の `needsBreak` | 閉じで終わる記事に本文を足すときの改行 | 直接 | 正当 |

### 範囲内の重複

| どこに | 何が | 判断 |
|---|---|---|
| `frontmatterFieldSplitter.js` と `lib/pageData.js`（範囲の外との重複） | `isUnescapedQuoteAt` は一字一句同じ。`findStringEnd` ≒ `findMultilineStringEnd`、`findJsonEnd` ≒ `readMultilineJson`、`findListEnd` ≒ `parseMetaData` の `isYamlArray` の分岐、`OPENING_REGEXP`・`KEY_REGEXP`・`LIST_ITEM_REGEXP` ≒ `FRONTMATTER_REGEXP`・`METADATA_KEY_REGEXP`・`YAML_LIST_ITEM_REGEXP` | **本質的な重複**。同じ文法の「値がどこで終わるか」を 2 箇所で決めている。ブラウザ側とビルド側で実行環境が分かれるので複製自体は避けにくいが、同じ標本を両方に通して「項目名の並びが一致する」ことを確かめるテストが要る |
| `editor.js` の 3 箇所 | `textarea.value = ...` → `setCurrentFile(...)` → `inputMode.refresh()` の並び | **本質的な重複**（リスク 1）。「開いている記事の全文を入れ替える」という 1 つの操作 |
| `inputModeSwitcher.js` の `switchTo` の後半と `refresh` の else 節 | `showTextarea(); notify('')` | 本質的だが小さい。違いは覚えるかどうかだけ |
| `inputModeSwitcher.js`、`frontmatterFieldSplitter.test.js` の `fieldsOf`、`fullTextSynchronizer.test.js` の `setup`、`frontmatterFieldWriter.test.js` の `indexOf` | `segments.filter(segment => segment.kind === 'field')` | 本質的だが軽微。「項目だけを取り出す」が分解器の語彙として公開されていない |
| `fieldKindResolver.js` の `KINDS` と typedef `FieldKind`、`inputModeMemory.js` の `MODES` と typedef `InputMode` | 同じ列挙を値と型で 2 度書く | JSDoc で型を書く以上の偶然に近い。許容 |
| `editor.js` の `initDropReceiver` 2 回、補完と記法応答の配線（こちらはループにまとめてある） | 全文と本文の欄への同じ配線 | 本質的。補完側はループで 1 つにしてあり良い。ドロップ側は反映の仕方が違うので別に書くのは妥当 |
| `tests/acceptance/editor-frontmatter-form.spec.ts` の `gotoWithRetry` | 同じ関数が受け入れテスト 5 ファイルにある（既存 4 ＋今回 1） | 本質的な重複の 5 つ目。既存の慣行に倣ったもの |
| `completionController.test.js` の `setupFields` と既存の setup | 打つ・押すの補助 | 偶然の一致に近い（相手が欄か本文かで組み立てが違う）。許容 |

## テストについて

- 良い: 新しい 7 モジュールすべてに単体テストがあり、名前が振る舞いを述べる。`fakeElement.js` は最小限で、イベントの伝わりまで模している。受け入れテストは「書いてあったとおりに残る」をファイルの内容の完全一致で確かめている
- 足りない:
  - フォームモードでのその場の記事切り替え・新規作成・削除（リスク 1）
  - 分解器と `lib/pageData.js` の突き合わせ（リスク 3）
  - 欄の補完の Escape・決定後・値の途中・既存の値（リスク 2）
  - `measureFieldPosition` と、欄用ウィンドウの位置
  - 本文の欄へのドロップの配線
  - 分解器の境界の標本（閉じない複数行文字列、同名の項目、サロゲートペアを含む引用符つきの値）

## 直すなら、の優先順

1. `editor.js` に「開いている記事の全文を入れ替える」関数を 1 つ置き、`textarea.value =` と `refresh()` を中に閉じる。フォームモードでのその場切り替えの受け入れシナリオを足す
2. 欄の補完の文脈の規則に名前を付けて単体で検査し、Escape 後・決定後の挙動を意図として決める（`category` 等を足す前に）
3. 分解器と `lib/pageData.js` に同じ標本を通すテストを足す。`findValueEnd` の引用符の判定を UTF-16 単位に直す
4. `KINDS` から、振る舞いの無い `category`・`template` を外すか、足すときに何が要るかをコードに書く
