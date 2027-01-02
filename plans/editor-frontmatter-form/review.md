# コードレビュー: 項目の型（数字・真偽・日付）と型レジストリ

対象: 作業ツリーの未コミット変更のうち `packages/editor/`・`tests/editor/`・`tests/acceptance/editor-frontmatter-form.spec.ts`・`blog.json`。
根拠はコード・テスト・diff のみ（`plans/`・`docs/` は読んでいない）。

確認したこと:

- 関連する単体テスト4ファイル（`fieldTypeRegistry`・`fieldDefinitionReader`・`frontmatterFormRenderer`・`fullTextSynchronizer`）は 91 件すべて通る。
- 受け入れテスト（Playwright）は実行していない。
- 下記 R1・R3 は、ヘッドレス Chromium に最小の HTML を読ませて挙動を確かめた（`/private/tmp/claude-501/s/293966046678/scratchpad/validity.mjs`）。エディタの実画面では確かめていない。

## 総評

型ごとの決まりを `fieldTypeRegistry.js` の表1つに集め、`frontmatterFormRenderer.js`・`fieldDefinitionReader.js`・`editor.js` から型名の直書き（`=== 'image'`、`TYPES`）を消した構成は筋がよい。`fullTextSynchronizer.js` が欄の種別を知らなくなった（`onChange` への一本化）のも、明確な改善。

一方で、ブラウザの `type="number"` 欄の性質を取り込んだことによる実害のあるリスクが2つある（R1: 公開ボタンが黙って効かなくなる、R2: 数字の並びが文字列として書かれる）。マージ前に R1 は直すべき。

## リスク・ネガティブな点（重い順）

### R1. 小数の入った数字の欄が、公開の送信を止める（高）

- `editor.html` の `<form id="editor">` には `novalidate` が無く、公開は `<input type="submit">` から起こる。`#frontmatterForm` はこのフォームの中にある。
- `createInput`（`frontmatterFormRenderer.js`）は `type="number"` の欄を `step` を付けずに作る。`step` の既定は 1 なので、`canRead('number', '-1.5')` が読めると答える小数を入れた欄は、ブラウザの検証で不正（step mismatch）になる。
- Chromium で確かめた結果: 値 `1.5` の欄は `checkValidity()` が false になり、送信ボタンを押しても `submit` イベントが起きない。
- さらに、テキストエリアモードへ切り替えても欄は DOM に残る（`inputModeSwitcher.js` の `showTextarea` は欄を消さない）。隠れた不正な欄は吹き出しも出せないので、**公開ボタンが何の表示もなく効かなくなる**。これも Chromium で確かめた（隠した状態でも `submit` は起きない）。
- 対処の候補: フォームに `novalidate` を付ける、または数字の欄に `step="any"` を付ける。前者のほうが、今後の型（`min`/`max`、`required` など）でも同じ穴を開けない。
- 単体テストは fake DOM なので、この種の問題は原理的に拾えない。受け入れテストも整数（2020→2021）しか通していない。

### R2. 数字の型 × `multiple` は、数字としては書かれない（中）

- `FIELD_TYPES.number` は `asWritten` から `multiple: true` を引き継ぐ。ところが値の並びの読み書きは文字列の配列を前提にしている。
  - 読み: `readValueList`（`frontmatterFieldSplitter.js`）は文字列だけの配列しか並びと認めない。`years: [2020, 2021]` は並びとして読めず、1行の欄に落ち、`canRead('number', '[2020, 2021]')` が false なので「number の型として読めない」の注記が付く。
  - 書き: `rewriteListLines`（`frontmatterFieldWriter.js`）は配列書式では `JSON.stringify(value)`、リスト書式でも `formatListItem` が数字だけの値を引用符でくるむ。結果は `["2020"]` / `- "2020"`。
- つまり数字の並びは、型が付いていても常に文字列として保存される。`frontmatterFormRenderer.test.js` の「値を並べる数字・日付の項目では…」が `years: ["2020"]` を入力にしていること自体が、この状態を表している。
- 並びの中の値は `canRead` を通らない（`createListRow` は値を検査しない）ので、型に合わない値が並んでいても何も示されない。
- 並びの経路では `toFieldValue`・`toFileText` も通らない。今は両方とも恒等なので結果は変わらないが、型の決まりが並びには効かないという非対称がある。
- 判断: 数字は当面 `multiple: false` にするか、並びの読み書きを型に通すかのどちらか。今の「できるように見えるが数字にならない」が最も悪い。

### R3. 数字の欄は、打っている途中に空の値を知らせる（中）

- `type="number"` の欄は、値として成り立たない途中の状態で `value` が空になる。Chromium で確かめた結果、`-5` と打つと `input` が `""` → `"-5"`、`1e3` と打つと `"1"` → `""` → `"1e3"` の順に出る。
- `createSingleRow` の `onChange` はそれをそのまま `toFileText` に通すので、全文は一瞬 `published_year:`（空）になる。自動保存の debounce の間に打ち終われば残らないが、`-` や `1e` で手を止めると空で保存される。
- `1e3` は欄としては有効なので書き込まれるが、`canRead` は指数表記を読めないとするので、次に開くと「読めない値」として文字の欄に落ちる。欄が書けるものと読めるものが揃っていない。

### R4. 行全体が `<label>` なので、注記を押すとチェックボックスが切り替わる（低〜中）

- `createRow` は行を `label` 要素で作り、名前・欄・注記を全部その中に入れる。チェックボックスの行では、項目名だけでなく「設定: …」の注記を押してもチェックが切り替わり、ファイルが書き換わる。文字の欄ではフォーカスが移るだけだったので、この変更で初めて実害になる。
- この挙動はコードの読みからの推定で、ブラウザでは確かめていない。

### R5. テストのフィクスチャに、置換の巻き添えが入っている（低）

- `tests/editor/fieldDefinitionReader.test.js` の `templates` の**設定側**に `images: { type: 'image', multiple: true, default: '', problems: [] }` がある。`problems` は読み取り結果の項目で、設定の書式（`FieldDefinitionConfig`）には無い。期待値へ `problems: []` を足す一括置換が入力側にも当たったと見える。テストは通るが、読み手に「設定に problems を書ける」と誤解させる。

### R6. 既定値が型に合うかは見ていない（低）

- `toFieldDefinition` は `default` を `toDefaultText` で文字にするだけで、`{ type: 'boolean', default: 'yes' }` や `{ type: 'date', default: '2024/1/1' }` を問題（`problems`）にしない。新規作成した記事を開いた瞬間に「読めない値」の注記が出る、という遠回りの気づき方になる。

### R7. 型名の一覧が、テスト4か所に直書きされている（低）

- `string, image, number, boolean, date` の並びが `fieldTypeRegistry.test.js`（2か所）、`fieldDefinitionReader.test.js`（正規表現）、受け入れテスト（`使える型: string, image, number, boolean, date`）にある。レジストリのコメントは「型を足すときは、ここに1件足す」と言うが、実際には型を1つ足すとテスト4か所が落ちる。レジストリ自身のテスト以外は `fieldTypeNames()` から組むか、`datee` が含まれることだけを見れば足りる。

### R8. そのほか

- `problems` は日本語の文そのもの（識別子なし）で、`readFieldDefinition` はそれを欄の注記とコンソールの両方へ出す。`render` のたびに全項目を読みなおすので、同じ警告がフォームを出しなおすたびにコンソールへ出る（警告そのものは以前からだが、画面に出るようになった今は二重）。
- `completionTarget: 'image'` は、`editor.js` の `completionTargets` のキーと文字列で合わせているだけで、合わなくても黙って働かない（`createFieldCompletion` の仕様どおり）。レジストリと配線の間に検査が無い。
- `FieldEntry` の型定義が、判別できる合併型から「`input?`・`list?`・`addInput?` が任意」の1つの型へ緩んだ。本体コードでこれらを読む箇所はもう無く（`editor.js` は `completion`、同期器は `onChange` だけを使う）、読むのはテストだけになっている。テスト用の出口であることがコードからは分からない。
- `blog.json`（リポジトリ直下）に、わざと綴りを誤った型 `datee` を持つ受け入れテスト用の設定が入る。既存の `legacy/` と同じやり方ではあるが、項目名 `rating` と型 `datee` の組は意図が読み取りにくい。

## 理解が容易か

良い点:

- `fieldTypeRegistry.js` は、冒頭の `FieldTypeRule` の型定義と `FIELD_TYPES` の表を読めば、型ごとの違いが一覧できる。`asWritten` を土台に差分だけを書く形も読みやすい。
- `fullTextSynchronizer.start` は分岐が消えて、「欄は書き換わるたびにファイルに書く文字を知らせる」という1つの約束だけになった。
- `editor.js` の配線は `completion` があれば付けるだけになり、型も「値が複数か」も知らなくなった。

引っかかる点:

- `canRead` という名前が2層にある。表の `canRead`（前後の空白を除いた文字を受ける・空は来ない）と、公開している `canRead`（空白を除き、空は常に読めるとする）。一方 `toFieldValue` は空白を除かない文字を受け、`number`・`date`・`boolean` の各決まりが自分で `trim()` する。空白を誰が除くかが関数ごとに違い、表を読むだけでは分からない。
- `toFieldValue` は「読める値であること」が前提（JSDoc にのみ記載）。`toFieldValue('boolean', 'yes')` は黙って false を返す。呼び出し側は今 `createSingleRow` の1か所で、`canRead` を先に見ているので実害は無い。
- 「欄の形（`control`）」の値がそのまま HTML の `input.type` に代入される（`createInput` の `input.type = control`）。`FieldControl` が HTML の type 名と一致していることは、どこにも書かれていない約束。
- `control === 'checkbox'` のとき値が boolean、それ以外は string、という対応が、レジストリ（`toFieldValue` の戻り値）と描画器（`createInput`・`onChange`）にまたがる暗黙の約束になっている。
- `createSingleRow` は、読めない値の早期 return と通常の経路が並び、`onChange` の無名関数が3つ出てくる。行数のわりに読む負荷が高い（下の「重複」D1 で畳める）。

## 拡張が容易か

- **既存の欄の形で足りる型を足す**（例: `url`、`time`）: `FIELD_TYPES` に1件。CSS が要れば `editor.css`。本体コードはこれで済む。ただしテストは R7 のとおり4か所が落ちる。
- **新しい欄の形を足す**（例: `select`、`textarea`）: `FieldControl`、`createInput`（`<input>` 前提）、`createSingleRow` の `onChange` の分岐、CSS に手が入る。`control === 'checkbox'` の分岐が2か所にあるので、形が増えるたびにこの2か所が伸びる。イベント名（`input`/`change`）と値の取り方（`value`/`checked`）を `control` ごとの決まりとして1か所に置けば、触る面は1つになる。
- **型に引数を持たせる**（`min`/`max`、選択肢など）: 決まりの関数は型名しか受けないので、`FieldDefinition` と全アクセサの引数を変えることになる。今の形では広い変更になる。
- **決まりに属性を足す**: アクセサが1属性1関数（8個）なので、属性を足すたびに「表・アクセサ・import・テスト」の4か所に手が入る。`ruleOf` を公開する案もあるが、知らない型を文字列に落とす入口を1つに保てる今の形にも利はある。現状の8個なら許容範囲。
- **並びの型対応**: R2 のとおり、並びは型の決まりを通らない。ここを型に通すなら `createListRow`・`valueListEditor`・`frontmatterFieldWriter` に及ぶ。

## ロバストか

良い点:

- `isKnownFieldType` と `ruleOf` が `Object.hasOwn` を使い、`toString` などを型と数えない（テストあり）。
- 読めない値は文字の欄に落とし、触らなければファイルを変えない（`linesOf` の `edited === field.value`）。受け入れテストでも確かめている。
- `isCalendarDate` は暦に無い日（2月31日）を弾く。
- 真偽に `multiple` が書かれたら、値1つに落として問題として示す。
- 全文同期器の「並べなおす前の欄の書き換えは反映しない」が、一本化後も残っている。

弱い点:

- R1・R2・R3（上記）。いずれも「ブラウザの専用欄が勝手にすること」を決まりに入れていないことが原因。
- 描画器は `definition.multiple` をそのまま信じる。`{ type: 'boolean', multiple: true }` を直接渡すと、足す欄がチェックボックスの並びができる。守りは `toFieldDefinition` 側だけにある（今の呼び出し経路では起きない）。
- 空の真偽（`stock:`）はチェックなしで出る。チェックを入れて外すと `stock: false` と書かれ、空には戻せない。挙動としては妥当だが、テストで固定されているのは表示までで、この往復は固定されていない。
- `number`・`date` の `toFieldValue` の `trim()` を通るテストが無い（前後に空白のある入力の例が無い）。

## 匿名の処理

量: 対象範囲で、名前を持たず単独では検査されない処理は、おおよそ10か所。うち今回の変更で増えた・変わったものは6か所。

| 場所 | 中身 | 判断 |
|---|---|---|
| `FIELD_TYPES` の各決まりの無名関数（`number.canRead` の正規表現、`boolean.toFileText` など7個） | 型ごとの読み書き | 正当。表の中身そのもので、公開アクセサ経由で型ごとにテストされている |
| `createSingleRow` の `onChange` の無名関数3つ | 欄の形ごとの「どのイベントで・何を値として知らせるか」 | **名前を与えるべき**。欄の形ごとの決まりで、`control` の分岐と対になる概念。R3（途中の空の値）の対処を入れる場所もここになる。テストは `entry.onChange` 経由で text・number・checkbox を通している |
| `createSingleRow` 冒頭の読めない値の分岐 | 型を文字列に落として欄を作る | 振る舞いはテストされている（専用の describe あり）。ただし処理としては D1 の重複 |
| `createRow` の `if (extras.length > 0) aria-label` | 注記があるときだけ読み上げ名を付ける | 条件が「注記があるか」ではなく「追加の要素があるか」で、画像のサムネイルだけでも付く。テストは注記の場合だけ。害は無いが意図と条件がずれている |
| `toFieldDefinition` の問題の収集（if 3つ + `forEach(warn)`） | 設定の検査 | 許容。3つとも個別のテストがある。検査が増えるなら「検査の並び」に切り出す |
| `editor.js` の `render` の中の補完の配線 | `completion` があれば付ける | 正当。3行の配線で、受け入れテストが通す |
| `createListRow` の `focusAfter`・`renderItems`（既存） | 出しなおし後のフォーカス | 今回の変更外。大きな無名のまとまりだが既存 |
| `container` の `keydown`（既存） | 改行で送信させない・足す | 今回の変更外。`type="date"`・`number` の足す欄でも同じ経路を通る |
| `isCalendarDate` | 実在する日か | 名前あり・非公開。`canRead('date', …)` 経由で検査。正当 |
| `tests/editor/fullTextSynchronizer.test.js` の `onChange` の無名関数 | 描画器の `onChange` の写し | D5 参照 |

全体として、今回の変更は匿名の処理を減らす方向（同期器の分岐、`editor.js` の三項演算）に働いている。新しく残った大きなものは `createSingleRow` の `onChange` だけ。

## 範囲内の重複

### D1. `createSingleRow` の「読めない値」の経路と通常の経路（本質的な重複）

- 読めない値の経路: `createInput(field, 'string', 'text', field.value)`、`onChange` は `listener(input.value)`、`completion: null`。
- 通常の経路で型が `string` のとき: `controlOf('string')` は `'text'`、`toFieldValue` は恒等、`showsImage` は false、`completionTargetOf` は null、`toFileText` は `String(value)`。
- つまり読めない値の経路は「型を `string` として通常の経路を通る」のと同じ結果になる。`const type = canRead(definition.type, field.value) ? definition.type : 'string'` としたうえで注記を足すだけで、早期 return と `onChange` の1つが消える。JSDoc 自身が「型の指定が無い項目と同じ欄で出す」と書いているので、偶然ではなく同じ概念。

### D2. 「知らない／使えないものは文字列に落とす」が3か所（本質的）

- `fieldTypeRegistry.js` の `ruleOf`（知らない型名 → `FIELD_TYPES.string`）
- `fieldDefinitionReader.js` の `toFieldDefinition`（`known ? config.type : 'string'`、および設定がオブジェクトでないときの `type: 'string'`）
- `frontmatterFormRenderer.js` の `createSingleRow`（読めない値 → `'string'`）
- 「既定の型は string」という同じ決まりが、型名の文字列リテラルとして散っている。レジストリが既定の型名を公開すれば1か所になる。`ruleOf` の落とし込みは、`toFieldDefinition` が先に正規化しているので本体の経路では働かない二重の守りでもある。

### D3. 補完の組み立て（軽い重複）

- `createSingleRow` の `completion: target ? { input, target } : null` と、`createListRow` の `target ? { input: addInput, target, onPicked } : null`。同じ形だが `onPicked` の有無が違い、2か所だけ。今は許容。3か所目が出たら関数にする。

### D4. `control === 'checkbox'` の分岐が2か所（本質的）

- `createInput`（`checked` か `value` か）と `createSingleRow` の `onChange`（`change`/`checked` か `input`/`value` か）。同じ判別で同じ概念（欄の形ごとの値の出し入れ）。欄の形が増えると両方が伸びる。

### D5. テストの中の `onChange` の写し（偶然に近いが、注意）

- `tests/editor/fullTextSynchronizer.test.js` の `setup` が、`(listener) => input.addEventListener('input', () => listener(input.value))` を自前で持つ。描画器の実装と同じ式。同期器のテストを描画器から切り離すための代役なので正当だが、約束（`onChange` の形）が変わったとき片方だけ直して気づかない類の写し。

### D6. 型名の一覧（テスト間、R7 と同じ）

- 4か所に同じ並び。レジストリのテストの1か所を除けば、本質的でない重複。

### D7. `toFieldDefinition` の `config.multiple === true && allowsMultiple(type)`（軽微）

- 問題の検出（`&& !allowsMultiple(type)`）と、戻り値の `multiple` の計算で、同じ条件を2回評価する。1つの変数にすれば、検出と扱いがずれる余地が無くなる。

## 直す順の提案

1. R1: フォームに `novalidate`（または数字の欄に `step="any"`）。小数の値で公開できることを受け入れテストに足す。
2. R2: 数字の `multiple` を止めるか、並びを型に通すかを決める。
3. R3 と D1・D4: 欄の形ごとの「値の出し入れ」を名前のある1か所にまとめ、そこで途中の空の値を扱う。
4. R5（フィクスチャの `problems: []` を外す）、R7（型名一覧の直書きを減らす）。
