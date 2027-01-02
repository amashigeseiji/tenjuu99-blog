# コードレビュー: フロントマターフォーム（項目の定義・値が複数ある項目）

- 対象: 作業ツリーの未コミット変更のうち `packages/editor/`・`tests/editor/`・`tests/acceptance/editor-frontmatter-form.spec.ts`・`blog.json`
- 根拠: コード・テスト・diff のみ（設計資料・計画資料・ドキュメントは読んでいない）
- 実行した確認:
  - `npm test` → 1147 件中 1143 pass / 0 fail / 4 skipped
  - 書き戻し → サイト側読み取り（`lib/pageData.js` の `parseFrontmatter`）の往復を、スクラッチ領域の使い捨てスクリプトで 20 通りほど照合（リポジトリ内のファイルは変更していない）
  - 受け入れテスト（Playwright）は実行していない。spec は読んだだけ

## 総評

変更の骨格は「項目の種類（`kinds`、型だけ）」を「項目の定義（`fields` の中に型・複数か・既定値をまとめる）」へ置き換え、値が複数ある項目に並びの編集（足す・外す・入れ替え）を足したもの。責務の切り方は明快で、単体テストの密度も高い。書き戻した値をサイト側が同じ値として読めるか、という一番壊れやすい箇所は、意地の悪い値でも全て一致した。

一方で、欄の種別（1行・並び・読み取り専用）の分岐が 4 ファイルに散っていること、設定の書き間違いが黙って無視されること、並びを出しなおすたびにフォーカスが失われることが主なリスク。マージを止めるほどの欠陥は見つからなかった。

| 観点 | 評価 | 一言 |
|---|---|---|
| 理解が容易か | 良 | モジュールごとの JSDoc と日本語のテスト名で概念を辿れる。`FieldEntry` の暗黙の判別と「型名＝補完対象名」の規約が読みにくい |
| 拡張が容易か | 中 | 「1行の欄のまま型を足す」は安い。「欄の形を足す」は 4〜5 ファイルに触る |
| ロバストか | 良〜中 | 読み書きの往復は堅い。設定の誤記の黙殺、フォーカス喪失、空リストの型変化が残る |
| 匿名の処理 | 許容範囲 | 大半は公開関数経由で検査されている。`editor.js` の配線だけが単体で未検査 |
| 範囲内の重複 | 軽微 | 本質的な重複は 2 件（改行の書き方の判定、同期器の購読分岐）。どちらも小さい |

## 1. 理解が容易か

良い点

- 概念とファイルが一対一に対応している。`fieldDefinitionReader.js`（設定 → 定義）、`frontmatterFieldSplitter.js` の `readValueList`（ファイル上の書き方 → 値の並び）、`valueListEditor.js`（並びの状態と操作）、`frontmatterFieldWriter.js`（並び → ファイル上の書き方）、`frontmatterFormRenderer.js`（DOM）、`fullTextSynchronizer.js`（全文への反映）。
- `valueListEditor.js` は DOM を知らない 49 行の状態機械で、`{ value: string }` だけを足す欄として受ける。初見でも数分で読める。
- `ValueList` が `style`（inline / list）と `indent` を値と一緒に持ち、「読んだ書き方で書き戻す」という意図が型から読める。
- テスト名が「〜ことができる」の振る舞い記述で、仕様の一覧として読める（`tests/editor/frontmatterFieldWriter.test.js` の並びの節、`tests/editor/valueListEditor.test.js`）。

読みにくい点

- `FieldEntry`（`frontmatterFormRenderer.js` 13〜16 行）は `input` を持つか `list`+`addInput` を持つかの union だが、判別用のタグが無い。使い手は `if (list)`（`fullTextSynchronizer.js` 36 行）、`list ? … : …`（`editor.js` 467 行）とプロパティの有無で見分けている。
- 「項目の型と同じ名前の補完対象が働く」という規約が、`fieldDefinitionReader.js` の `TYPES = ['string', 'image']` と `editor.js` の `completionTargets`（`image` / `article`）の文字列一致だけで成り立っている。`createFieldCompletion` の `targets[type]` を読むまで関係が見えず、両者の対応を検査するものも無い。
- 足す欄と並びの対応が二経路ある。描画器の中では `listOfAddInput`（WeakMap）で引き、外へは `FieldEntry` の `list` / `addInput` で渡す。Enter の処理を入れ物への委譲で書いたための構造だが、初見では「なぜ WeakMap か」で止まる。
- `readValueList` の `field.value.startsWith('\n')` は「項目名の行に値が無く次行からリスト」を表す符号化で、`toSegments` の `[firstValue, ...].join('\n')` を知らないと読めない（コメントはある）。
- 名前の取り残し: `tests/acceptance/editor-frontmatter-form.spec.ts` 13 行のコメントに「項目の種類」、`tests/editor/completionController.test.js` の補助関数の引数名に `kind` が残っている。

## 2. 拡張が容易か

安い変更

- 1行の欄のまま型を足す（例: 記事への参照）: `TYPES` に 1 語足し、同名の補完対象に `fieldValue` を持たせれば済む。
- 定義に属性を足す（例: 必須、説明文）: `toFieldDefinition` に 1 行。`FieldEntry` が `definition` を丸ごと運ぶので、使い手へは自動で届く。
- 並びの操作を足す（例: 先頭へ）: `valueListEditor.js` と `createItem` の 2 か所。

広く触る変更

- 欄の形を足す（チェックボックス、選択肢、日付など）: `TYPES`、描画器の分岐（`createFrontmatterFormRenderer` の返す関数と `createSingleRow`）、`FieldEntry` の union、`fullTextSynchronizer.js` の購読分岐、`editor.js` の補完の配線、場合により `frontmatterFieldWriter.js` の `linesOf`（`Array.isArray(edited)` で判別）に触る。型ごとの描画を引く表が無く、`definition.type === 'image'` が `createSingleRow` と `createItem` に直書きされている。型が 2 つの現状では妥当だが、3 つ目で表に起こす判断が要る。
- 並びの要素が文字列以外（数値、オブジェクト）: `isStringArray` で門前払いし読み取り専用に落とす設計なので、`readValueList`・`formatListItem`・`valueListEditor` の全てに触る。
- 並びの値をその場で書き換える: 値は `span` で出しており、今は外して足しなおすしかない。入れるなら `createItem` と `valueListEditor` に `replace` 相当が要る。

## 3. ロバストか

堅い点

- 書き戻しの往復。`formatListItem` は「そのまま書いて同じ値に読まれるか」を `readScalar` で実際に確かめてから引用符を決める。`config.site_name`、`true`、`null`、`a: b`、`- x`、`'q'`、`[a]`、`#c`、`"`、`---`、`-->`、改行入りの値（inline）を足して書き戻し、`parseFrontmatter` で読み直した結果は全て元の値と一致した。
- `sameValues` により、足して外して元に戻った並びは元の行をそのまま残す（書き方を変えない）。
- `readFieldDefinition` が `Object.hasOwn` を使っており、`constructor` などの項目名でプロトタイプを拾わない。
- `valueListEditor` は範囲外の `remove` / `move` を無視し、渡された配列を書き換えず、`values()` もコピーを返す。
- `fullTextSynchronizer.start` の `session !== current` の見張りが並びの購読にも入っており、並べなおす前の並びの変更は反映されない（テストあり）。
- CRLF の記事でリストの行末が保たれる（テストあり）。
- 補完が先に引き受けた Enter と変換確定の Enter では並びに足さない（テストあり）。

リスク・ネガティブな点

1. **設定の書き間違いが黙って無視される**（中）。`toFieldDefinition` は知らない型を `string` に、`multiple === true` 以外を `false` にする。`"type": "Image"` や `"multiple": "true"` は警告なく「ふつうの文字列の欄」になり、設定を書いた人は効かない理由を画面から知る手段が無い。
2. **`kinds` が互換なしで消えた**（低〜中）。`fieldKindResolver.js` を削除し、`blog.json` の `kinds` を読むコードは残っていない。直前のコミットで入った書き方なので未リリースなら問題ないが、既に `kinds` を書いたサイトがあれば画像の欄が黙って文字列の欄に戻る。
3. **並びを出しなおすたびにフォーカスが失われる**（中、操作性）。`createListRow` の `renderItems` は `items.replaceChildren(...)` で全行を作りなおす。「前へ」「後ろへ」「外す」を押すと押したボタン自体が DOM から消えるので、キーボード操作では続けて動かせない。テストは無い。
4. **リストの値をすべて外すと、サイト側で型が変わる**（低〜中）。list 書式は `photos:` だけの行になり、サイト側はこれを配列ではなく空文字 `""` として読む（`parseMetaData` は次の行がリスト項目のときだけ配列にする）。テンプレートが配列前提で回していると壊れうる。inline 書式は `[]` になるので問題ない。テストは「名前だけの行になる」ことを仕様として固定している。
5. **書き戻すと、触っていない値の書き方も揃えなおされる**（低）。1 つ足すだけで、リスト内の空行・他の値の引用符・inline 配列の空白が正規化され、複数行の配列は 1 行になる。値は保たれるが、差分が広がる。後者はテストで仕様化済み。
6. **画像の見た目が、書かれた値をそのまま `src` にする**（低）。`createThumb` は欄の文字を検査せずに読み込む。外部 URL が書かれていればエディタがそこへ取りに行く。相対パスはエディタの URL 基準で解決され、サイト上の見え方と食い違いうる。既存の `isImagePath`（ローカルパスかつ画像拡張子）を通していない。
7. **`buildFrontmatterString` の既定値に改行が入ると雛形が壊れる**（低）。`default: "a\nb"` は `d: a` と `b` の 2 行になる。`template.fields` が無い設定では `Object.entries` が例外を投げる（変更前の `{ ...template.fields }` は投げなかったので、ここは小さな後退）。
8. **`multiple` なのに値が 1 つだけ書かれた項目は、フォームからは並びにできない**（低）。`images: /a.webp` は `readValueList` が null を返し、1行の欄になる。文字列でない値の混じる並びは読み取り専用になる。どちらも意図した挙動としてテストされているが、利用者に理由は示されない（読み取り専用の注記は「複数行の値は…」で、`images: [1, 2]` のような 1 行の場合は `multiline` が偽なので、ふつうの 1 行の欄に配列の文字がそのまま出る）。
9. **`valueListEditor.add` は空文字・重複を受ける**（低）。空の除外と trim は `commit` だけにある。今の呼び出しは全て `commit` 経由なので実害は無い。`onChange` に解除の口が無いが、並びは描画のたびに作りなおされるので溜まらない。
10. **リポジトリ直下の `blog.json` に受け入れテスト用の設定が増えている**（低）。`acceptance-frontmatter-form/` と `…/legacy/` の 2 件。テストの前提が実設定ファイルに住んでおり、設定を整理した人がテストを壊しうる（変更前からの構造）。

## 4. 匿名の処理

量: 対象範囲の新規・変更分で、名前を持たないか、モジュール内に閉じていて単独では検査されない処理は 20 個前後。内訳と判断は次のとおり。

| 場所 | 処理 | 検査 | 判断 |
|---|---|---|---|
| `editor.js` 463〜471 行 `render` のクロージャ | 定義を引き、並びなら足す欄に補完を付けて `onPicked` で `commit`、そうでなければ値の欄に補完を付ける | 単体では無し。受け入れテスト（US-02 の足す欄の補完）だけ | **要注意**。分岐と 2 つの装置の結線を持つのに名前が無く、`editor.js` は単体テストの外。`FieldEntry` から補完を配線する関数として切り出す価値がある |
| `frontmatterFormRenderer.js` 51〜55 行 keydown ハンドラ | Enter の握りつぶし、他の装置が未処理かつ変換中でなければ `commit` | 描画器のテストで 3 条件とも検査 | 正当。ただし「送信を止める」と「並びに足す」の 2 責務が 1 つの無名関数にある |
| 同 `createThumb` / `createInput` / `createRow` / `createReadOnlyRow` / `createSingleRow` / `createButton` / `createItem` / `createListRow` | DOM の組み立て | 描画結果を通じて検査 | 正当。名前とひとことコメントがあり、クロージャ内に閉じるのは `doc` と `listOfAddInput` を共有するため |
| 同 119 行 `input` リスナー、139〜143 行の click ラムダ 3 つ、160 行 `renderItems` | 見た目の更新、`list.move` / `list.remove` への委譲 | 描画器のテストでクリックと入力を検査 | 正当（1 行の委譲） |
| `frontmatterFieldWriter.js` `formatListItem` / `rewriteListLines` / `sameValues` / `linesOf` | 並びの書き戻し | `composeArticle` 経由で 9 ケース | おおむね正当。`formatListItem` は引用符を付けるかどうかの判断そのもので、この機能で一番繊細な規則。直接のテストは 1 ケース（`123`・前後の空白・引用符）だけなので、ここだけは表形式の直接テストがあると安心 |
| `fieldDefinitionReader.js` `toDefaultText` | 既定値を文字にする | `toFieldDefinition` 経由。配列・数値・null の既定値のケースは無い | 軽微な穴。オブジェクト書式の `default: ["a"]` が JSON になることを固定するテストが無い |
| `completionController.js` `apply` のラッパー | `apply` のあと `onPicked` | テストあり | 正当 |
| `fullTextSynchronizer.js` 37〜42、45〜50 行のリスナー | 編集を記録して同期 | テストあり | 正当 |
| `valueListEditor.js` `change` | 状態の更新と通知 | 全操作のテストで間接に検査 | 正当 |

まとめると、検査されていない匿名の処理は実質 `editor.js` の配線 1 か所。ほかは公開関数の振る舞いとして検査されている。

## 5. 範囲内の重複

| # | どこに | 何が・どう同じか | 判断 |
|---|---|---|---|
| 1 | `frontmatterFieldWriter.js` の `rewriteLine` 15 行と `rewriteListLines` 36 行 | `field.lines[0].endsWith('\r') ? '\r' : ''` が同文 | **本質的**。「もとの行の改行の書き方に合わせる」という同じ規則。小さいが関数 1 つにできる |
| 2 | `fullTextSynchronizer.js` の `start` 内 2 分岐 | 「`session !== current` なら捨てる → `current.edits[index] = 値` → `sync()`」が、購読の仕方（`onChange` / `addEventListener('input')`）だけ違って 2 回 | **本質的**。欄の形が増えるたびに 3 つ目が増える。`FieldEntry` 側に「変更を知らせる」共通の口があれば 1 つになる |
| 3 | `frontmatterFieldSplitter.js` の `readScalar` と `lib/pageData.js` の `parseMetaData` 内のリスト項目の読み方（`JSON.parse` → 失敗なら単引用符を外す）。`LIST_ITEM_REGEXP`・`KEY_REGEXP`・`isUnescapedQuoteAt` なども同様 | 同じ規則の書き写し | **本質的だが意図的**。ブラウザから `lib/` を読めない旨がコメントにあり、既存の食い違い検知テスト（`frontmatterFieldSplitter.test.js` 72 行〜）がある。ただし今回足した `readScalar` / `readValueList` には、`parseFrontmatter` と突き合わせるテストが無い（並びのテストは期待値の直書き）。設定参照（`config.xxx`）はリスト項目では解決されない、という差も含めて現状は一致しているが、見張りは既存分にしか掛かっていない |
| 4 | `readValueList` が描画器（176 行）と書き戻し器（`linesOf` 59 行）で同じ項目に対して 2 回呼ばれる | 同じ解析の再実行 | 重複というより再計算。同じ関数なので食い違わない。書き戻し器が `ValueList` を受け取らずに自分で読みなおす形は、`edits` を単純な値に保つための選択として妥当 |
| 5 | `frontmatterFieldSplitter.js` 内の JSON の試し読み: `parsesAsJson`、`readScalar`、`readValueList` の try/catch | 「`JSON.parse` して失敗を握る」形が 3 つ | **偶然の一致**。返すもの（真偽・値か元の文字・配列か null）が違い、まとめると読みにくくなる |
| 6 | `frontmatterFormRenderer.js` の `imageSrcOf` と、既存の `imagePathDetector.js` `isImagePath` / `frontmatterImageReferenceExtractor.js` | 「項目の値から画像のパスを取り出す」 | **部分的な重複**。前者は引用符を外すだけ、後者はローカルパスと拡張子を検査する。画像の見た目に後者の検査を掛けていない点は 3 章 6 のリスクと同根 |
| 7 | `createItem` の「前へ」「後ろへ」ボタン生成、および `disabled` の境界判定と `valueListEditor.move` の境界判定 | ボタン 2 つが対称形。境界の判定が表示側と状態側の両方にある | 前者は偶然（2 回なので抽象化不要）。後者は二重の守りとして正当 |
| 8 | `blog.json` の `cover` / `images` の定義が 2 つのテンプレートに同文 | 設定の繰り返し | 偶然（設定であり、共有の仕組みは不要） |
| 9 | `inputModeSwitcher.js` の `showTextarea(); notify('')` が `switchTo` と `refresh` に | 同じ 2 行 | 変更前からのもの。今回の変更は改名のみ |

## 推奨（優先順）

1. 設定の誤記（知らない型、真偽値でない `multiple`）を、黙って既定に落とさず何らかの形で知らせる。
2. `editor.js` の補完の配線を名前のある関数に切り出し、単体で検査する。あわせて `FieldEntry` に判別用のタグか共通の変更通知の口を持たせると、同期器の分岐（重複 2）と一緒に片づく。
3. 並びを出しなおしたあとのフォーカスを、動かした値のボタンか足す欄へ戻す。
4. リストの値をすべて外したときにサイト側が空文字として読むことを、仕様として受け入れるか `[]` に切り替えるか決める。
5. `readScalar` / `readValueList` を `parseFrontmatter` と突き合わせるテストを、既存の食い違い検知に足す。`formatListItem` に表形式の直接テストを足す。
6. 画像の見た目に出す値を `isImagePath` 相当で絞る。
7. 取り残しの名前（spec のコメントの「項目の種類」、テスト補助の `kind`）を直す。
