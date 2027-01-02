# コードレビュー: 選択肢から選ぶ型（select）

対象は作業ツリーの未コミットの変更（`git diff HEAD`）のうち、次のファイル。

- `packages/editor/js/fieldDefinitionReader.js`
- `packages/editor/js/fieldTypeRegistry.js`
- `packages/editor/js/frontmatterFormRenderer.js`
- `packages/editor/css/editor.css`
- `tests/editor/fieldDefinitionReader.test.js` / `fieldTypeRegistry.test.js` / `frontmatterFormRenderer.test.js`
- `tests/acceptance/editor-frontmatter-form.spec.ts`
- `blog.json`

根拠はコード・テスト・diff のみ（設計資料・計画資料は読んでいない）。コードは変更していない。
単体テスト3ファイルは実行して 159 件すべて通ることを確かめた。受け入れテスト（Playwright）は実行していない。
「確認済み」と書いた挙動は、テスト用の要素（`tests/editor/fixtures/fakeElement.js`）で描画器と書き戻し器を実際に動かして確かめたもの。

## 総評

とくに見てほしいと言われた2点（空の選択肢 `""` の扱い、値が無い・選択肢に無い値の出し方）は、
決めた振る舞いが JSDoc・テスト名・受け入れテストのシナリオで揃っており、読めば意図が分かる。
「出しただけでは書き換えない」もテストで押さえてある。

弱いのは3つ。

1. 書き戻しの側。選んだ値をファイルに書く形が、値が1つの項目と値が複数ある項目で食い違い、数字の並びが文字の並びに変わる（指摘1）。
2. 「選ばれている値の状態（選択肢にある／未選択／選択肢に無い）」と「空の選択肢」が名前を持たず、判定が複数箇所に散っている（指摘3・4）。
3. select の読み方の決まりが型レジストリの外（描画器）にあり、レジストリの `control: 'select'` と `chooses: true` が同じことを二重に言っている（指摘5）。

## 指摘（重要な順）

### 1. 値が複数ある select の項目は、数字の並びを一度でも操作すると、文字の並びに書き換える【バグ・確認済み】

- 場所: `fieldTypeRegistry.js` の `select`（`isListValue` は数字を受け、`toListValue` は `asWritten` のまま文字を返す）、`frontmatterFormRenderer.js` の `createListRow`（`fileValues.map(String)` → `toListValue`）
- 確認した挙動（options は `[1, 2, 3]`、`multiple: true`）:
  - `cols: [1, 2]` に 3 を足す → `cols: ["1", "2", "3"]`
  - リスト形式 `- 1` / `- 2` に 3 を足す → `- "1"` / `- "2"` / `- "3"`
  - 足すだけでなく、順番の入れ替え・外す操作でも、残った値がすべて引用符つきの文字になる
- 値が1つの項目では `cols: 1` → 2 を選ぶと `cols: 2`（引用符なし＝数字）と書く。同じ型で、書かれる値の種類が項目の形によって変わる。
- `isListValue` に「ファイルに数字で並んでいる値も読む」と足したのに、書く側（`toListValue`）が対になっていないのが原因。
- テスト `数字で並んでいる値も、1つずつ並べる` は表示しか見ておらず、書き戻す値を検査していないので通ってしまっている。

### 2. 選んだ値を、そのままの文字でファイルに書くので、読み戻すと別の値になる選択肢がある【ロバスト性・確認済み】

- 場所: `frontmatterFormRenderer.js` の `createSingleRow`（`emit(toFileText(type, input.value))`）、`fieldDefinitionReader.js` の `readOptions`、`frontmatterFormRenderer.js` の `chosenOptionOf`
- 前後に空白のある選択肢（`" a "`）: `readOptions` は空白だけのものしか正規化しないので、そのまま選択肢になる。選ぶと `v:  a ` と書かれ、開きなおすと `a` と読まれて「a（選択肢に無い値）」になる。選んでも選択肢にある値にならない選択肢が作れる。`"a"` と `"a "` も別の選択肢として並ぶ。
- 小数の見た目を持つ選択肢（`"1.0"`）: ファイルの `v: 1.0` は `readScalar` → 数字 1 → `"1"` になり、選択肢 `"1.0"` と合わず「1（選択肢に無い値）」と出る。書いてある文字（1.0）と見出し（1）も食い違う。
- 選択肢に無い値の選びなおし: 引用符つきの `t: "old: x"` を、定義の値へ変えてから元の値へ戻すと `t: old: x`（引用符なし）と書く。「選択肢に無い値も残せる」が、戻したときに書いてあったとおりにはならない。
- 書く形の食い違い: 値が複数ある項目の並びは書き戻し器（`formatListItem` / `JSON.stringify`）が引用符を付けるのに、値が1つの項目は生の文字。`"[x]"` `"true"` `"x # y"` のような選択肢は、値が1つの項目ではそのまま書かれる（サイトを作る側がどう読むかは、この範囲のコードからは確かめていない）。
- いずれもテストが無い。

### 3. 「選ばれている値の状態」の判定が名前を持たず、2か所で別々に書かれている【匿名の処理・本質的な重複】

- 場所: `createSelect`（`!options.includes(value)` と `value === ''` で、見出し・`disabled`・先頭に足すかを決める）と、`createSingleRow`（`chooses && chosen !== '' && !definition.options.includes(chosen)` で注記を出すかを決める）
- 「選択肢にある／未選択（空で、空の選択肢が無い）／選択肢に無い値」の3つの場合分けは、今回の機能の中心の概念だが、関数にも型にもなっていない。`createSelect` の中では `if` と三項演算子と2つ目の `if` に分かれ、`createSingleRow` では同じ場合分けを別の式で書きなおしている。
- 2か所は必ず一致していなければならない（足した選択肢の見出しと、添える注記は同じ事実を表す）ので、偶然の一致ではなく本質的な重複。場合分けを変える（たとえば未選択にも注記を出す）ときは両方を直す必要があり、片方だけ直しても単体テストの大半は通る。
- 振る舞いとしては DOM 越しにしか検査されていない。状態を答える関数（値と選択肢 → 3つのどれか）に名前を付ければ、場合分けそのものを直接検査でき、`createSelect` と注記の両方がそれを使える。

### 4. 「空の選択肢」の意味が場所ごとに変わり、扱いが5か所に散っている【理解・拡張】

- `readOptions`: 空白だけの選択肢を `''` に直す／`''` だけなら選択肢なし扱い
- `createSelect`: 選択肢にある `''` は「（選択なし）」、選択肢に無い `''` は「（未選択）」で `disabled`
- `createSingleRow`: `chosen !== ''` なら注記を出さない
- `createListRow`: `['', ...definition.options.filter(option => option !== '')]`（定義に `''` が無くても先頭に足し、あっても位置を先頭へ移す）
- `valueListEditor.js` の `commit`（対象範囲外だが前提）: `''` は足さない
- 値が1つの項目では「空を選べる＝何も入れないことを選ぶ」、足す欄では「まだ選んでいない」。意味が変わること自体はコメントに書いてあるが、その結果、足す欄の先頭の見出しが「（選択なし）」になる（`createSelect` に「選択肢にある空」として渡るため）。足す欄では「（未選択）」に当たる意味なので、見出しと意味がずれている。確認済み。
- 足す欄の選択肢を組み立てる式は匿名で、テストは1件（`空の選択肢がある定義でも…`）。`''` を表す名前（定数や述語）が無いので、`=== ''` の比較がどの意味の空を見ているかは、読み手が場所ごとに判断することになる。

### 5. select の読み方の決まりが型レジストリの外にあり、`control: 'select'` と `chooses: true` が二重になっている【拡張・設計】

- 描画器の JSDoc は「型ごとの決まり（欄の形、読み書き…）は項目の型レジストリに尋ねる」と言うが、select だけは、ファイルの文字を欄の値にする決まりが描画器の `chosenOptionOf` にある。`createSingleRow` は `chooses ? createInput(…, chosen, definition.options) : createInput(…, toFieldValue(type, field.value))` と分岐し、select では `toFieldValue` を呼ばない。レジストリの `select.toFieldValue`（`asWritten` の恒等）は、値が1つの項目では使われない決まりになっている。
- `createSingleRow` は値と選択肢を `chooses` で決め、イベントの種類は `control === 'select'` で決める。`createInput` も `control === 'select'` で分ける。いまは型が1つなので必ず一致するが、2つの旗は独立に立てられる。`chooses: true` で欄の形が別のもの（ラジオボタンなど）の型や、その逆を足すと、選択肢の渡らない select や、`change` を聞かない欄ができる。どちらが元でどちらが導かれるのかが、コードからは読めない。
- 読み手（項目定義読み取り器）は `choosesFromOptions` を、描画器は両方を使っている。

### 6. 選択肢に無い値の注記が、選びなおしたあとも残る【バグ・確認済み】

- 場所: `createSingleRow`（注記は描画のときに1度作るだけ）。`fullTextSynchronizer.js` は書き換えのたびに欄を並べなおさない。
- `t: old.html` で定義の値 `a` を選んだあとも、「この値は選択肢に無い値です。選択肢から選びなおせます」が出たままになる。先頭の「old.html（選択肢に無い値）」が残るのは選びなおせるという意図に合うが、注記は今の値について嘘になる。
- 画像の型は `input` のたびに `showThumb` で添えものを合わせているので、同じ行の中で扱いが揃っていない。単体テスト・受け入れテスト（シナリオ 3）とも、選びなおしたあとの注記を見ていない。

### 7. 値が複数ある定義なのに並びとして読めない値は、選ぶと1つの値で丸ごと置き換わる【ロバスト性・確認済み】

- 場所: 描画器の最後の分岐（`createSingleRow(field, definition, !definition.multiple)`）
- `colors: red`（`multiple: true`）→ select で `blue` を選ぶと `colors: blue`。`colors: [1, true]` は「[1, true]（選択肢に無い値）」と出て、選ぶと配列全体が1つの文字になる。
- ほかの型ではこの退避先は文字の欄なので、フォームの中で並びの書き方に直せる。select では選択肢の中からしか選べず、並びに直す手段が無い。すぐ上のコメントは「勝手に書き換えない」ためにドロップを止めているが、select の選びなおしには同じ配慮が無い。並びとして読めなかった、という注記も出ない（これは既存の型も同じ）。

### 8. 定義の検査に穴がある【ロバスト性・確認済み】

- `default` が選択肢にあるかを調べていない。`{ type: 'select', options: ['a'], default: 'zzz' }` は problems が空で、新規作成した記事は最初から「選択肢に無い値」になる（`frontmatter_template.js` が `toFieldDefinition(config).default` をそのまま使う）。
- 型の打ち間違い `{ type: 'selct', options: […] }` は、「知らない型」に加えて「options は select の項目でだけ使えます」も出る。2つ目は打ち間違いの結果にすぎず、書いた人を迷わせる。
- `options: ['']` への知らせは「選択肢を1つ以上並べて書きます」で、空しか無いことが理由だとは伝わらない。同じ選択肢の知らせは、どれが重なっているかを言わない。
- 1つでも文字・数字でない選択肢（`true` やオブジェクト）があると、項目全体が文字列に落ちる。知らせは出るので許容できるが、見出しと値を分けた選択肢（`{ value, label }`）を足すときは、`readOptions`・`FieldDefinition` の型・`createSelect`・`includes` の比較3か所に手が入る。

### 9. `toFieldDefinition` の型の決め方が読みにくい【理解】

- `known` → `chooses` → `read` → `type = known && (!chooses || read) ? config.type : 'string'` と、互いに依存する4つの値で決めている。problems を積む `if` が4つ、その間に挟まる。select の分だけで関数の半分近くを占める。
- 「選択の型の定義を読む」（選択肢を読み、読めなければ文字列に落として知らせる）をひとまとまりにして名前を付けると、もとの流れ（型 → multiple → 既定値）が見えるようになる。

### 10. 単体テストの要素は select の振る舞いを持たない【テストの限界】

- `tests/editor/fixtures/fakeElement.js` の `value` はただのプロパティで、選択肢との対応を持たない。`createSelect` のコメント「選ばれている値は、選択肢を並べたあとに入れる（並べる前に入れても、選ばれない）」や、`disabled` の選択肢が選ばれた状態で出ることは、単体テストでは検査されておらず、受け入れテスト（シナリオ 2・3）だけが支えている。
- 足す欄（select）での Enter は、`container` の `keydown` の処理で、選んだ値を足す操作になる。この経路はどのテストも通っていない（受け入れテストは「足す」ボタンを押す）。
- `optionValuesOf(value).filter(v => v !== '')` で空を除いてから比べるテストが2件あり、余分な空の選択肢が出ても通る（同じ describe の別のテストは厳密に比べているので、実害は小さい）。

### 11. 小さな点

- `createSelect` と `createInput` の両方が `dataset.fieldName` / `dataset.fieldType` を付け、`createSelect` と `createRow` の両方が `aria-label` に項目名を付ける。欄には必ず要る印（`keydown` の処理が `dataset.fieldName` を見る）なので本質的な重複。量は各2行。`createInput` が要素を作り分けたあとで共通に付ければ1か所になる。
- `chosenOptionOf` と `imageSrcOf` は、どちらも `readScalar(raw.trim())` のあと型で絞る形。核（ファイルの文字を値として読む）は同じだが、絞り方と答えが違うので、今の量なら偶然に近い。ただし number / date の `toFieldValue` は引用符を外さないので、引用符つきの値の扱いは型によって揃っていない（既存）。
- 値が複数ある項目の足す欄は、既に並んでいる値も選択肢に出すので、同じ値を2回足せる（`colors: ["red", "red"]`。確認済み。ほかの型と同じ挙動）。
- 受け入れテスト用の設定（`acceptance-frontmatter-form/select/`）がリポジトリ直下の `blog.json` に入る。既存の `legacy/` と同じやり方で、今回新しく持ち込んだ問題ではない。
- `editor.css` の `background: #fff` は、同じファイルのほかの欄と同じ書き方。問題なし。

## 観点ごとの評価

### 理解が容易か — おおむね良い

- 読む（`readOptions` / `toFieldDefinition`）・型の決まり（`FIELD_TYPES.select` / `choosesFromOptions`）・出す（`createSelect`）の3層に分かれ、それぞれ JSDoc が決めたことを文で言っている。見出しの文字列も定数に名前が付いている（`NO_CHOICE_LABEL` / `UNCHOSEN_LABEL` / `notInOptionsLabel` / `NOT_IN_OPTIONS_NOTE`）。
- テストの describe / it が振る舞いの一覧として読める。空の選択肢の有無 × 値の有無の4通りが `フォーム描画器は、空の選択肢が無い項目を…` にそろっている。
- 読みにくいのは、指摘3・4（場合分けが式のまま）、指摘9（型の決め方）、指摘5（select の決まりがレジストリと描画器にまたがる）。描画器の中で select の処理は `createSelect`・`createInput`・`createSingleRow`（3か所）・`createListRow` に散っており、「select はどう出るか」を知るには4つの関数を読む。

### 拡張が容易か — 型を足す面は狭い、select を育てる面は広い

- 新しい型を足す手順（`FIELD_TYPES` に1件、要れば旗と問い合わせ関数を1つ）は今回も守られている。
- 一方で、型ごとの旗（`image` / `imageDrop` / `chooses` / `hierarchy`）が増えるたびに `createSingleRow` の分岐が増える形になっている。今回も分岐が3つ増えた。
- 選択肢の形を変える（見出しつき、ほかの資源から引く、など）ときは、`FieldDefinition.options: string[]` を前提にした箇所（`readOptions`・`createSelect`・`createSingleRow` の `includes`・`createListRow` の `filter`）すべてに手が入る。

### ロバストか — 読む側は堅い、書く側が弱い

- 設定を読む側は、配列でない・空・型の違う要素・重複・空だけ、を網羅して文字列に落とし、知らせている。`Object.hasOwn` による型名の確認も既存のまま効いている。
- 表示の側は、値なし・選択肢に無い値・引用符つき・数字を扱え、出しただけでは書き換えない。
- 弱いのは書き戻しと往復（指摘1・2）、表示後の状態の追従（指摘6）、退避先（指摘7）、`default` の検査（指摘8）。

### 匿名の処理 — 7件ほど。うち2件は名前を持つべき

| 処理 | 場所 | 検査 | 判断 |
| --- | --- | --- | --- |
| 選ばれている値の状態の場合分け | `createSelect` と `createSingleRow` | DOM 越しのみ | 不当。機能の中心で、2か所に重複（指摘3） |
| 足す欄の選択肢の組み立て | `createListRow` の引数の式 | 1件 | やや不当。空の意味が変わる箇所で、名前が要る（指摘4） |
| 型を select のままにするかの決定 | `toFieldDefinition` の `known && (!chooses \|\| read)` | 間接（十分） | 読みにくいが検査はある（指摘9） |
| 選択肢の検査・空白の正規化・重複の除去 | `readOptions` の中の式 | 間接（10件ほど、十分） | 正当。`readOptions` という名前の下にまとまっている |
| ファイルの文字 → 比べる値 | `chosenOptionOf` | 間接（引用符・数字の2件） | 名前はある。真偽・配列・`1.0` の場合は未検査（指摘2） |
| 選びなおしを知らせるリスナー | `createSingleRow` の `change` | 2件 | 正当（1行） |
| 見出しの選択（三項演算子2つ） | `createSelect` | 2件 | 状態に名前が付けば消える |

モジュールの外に出ている名前は `choosesFromOptions` の1つだけで、`readOptions`・`chosenOptionOf`・`createSelect` はどれも非公開。検査は公開の入口（`toFieldDefinition`、描画器の `render`）越しで、読む側はそれで足りている。描画器の側は、テスト用の要素が select の振る舞いを持たない（指摘10）ので、越しに見える範囲が狭い。

### 範囲内の重複

| 何が | どこに | 判断 |
| --- | --- | --- |
| 値が選択肢にあるか・空かの場合分け | `createSelect` / `createSingleRow` | 本質的（指摘3） |
| 「select か」の判定が2系統 | `chooses`（`choosesFromOptions`）/ `control === 'select'` | 本質的。同じ事実を2つの旗で持つ（指摘5） |
| 欄への印付け（`dataset`、`aria-label`） | `createSelect` / `createInput` / `createRow` | 本質的だが小さい（指摘11） |
| `readScalar(raw.trim())` して型で絞る | `chosenOptionOf` / `imageSrcOf` | 偶然に近い（指摘11） |
| 文字か数字かの判定 | `readOptions` / `select.isListValue` / `chosenOptionOf`（範囲外の `isScalarArray` も同じ） | 偶然に近い。1行の述語で、それぞれ相手にする値の出どころが違う |
| テストの「出しただけでは知らせない」 | 描画器のテストに2件（未選択・選択肢に無い値） | 正当。別の状態を確かめている |

## リスク・ネガティブな点のまとめ

- 数字の並びを持つ既存の記事を、フォームで並べ替えるだけで値の種類が変わる（指摘1）。気づきにくく、サイトの側の見た目やテンプレートの条件分岐に響きうる。
- 選択肢の文字によっては、選んだ直後から「選択肢に無い値」になる（指摘2）。設定を書いた人には原因が見えない。
- 場合分けと空の意味が式のまま散っているので、次に振る舞いを変えるとき、直し漏れがテストで見つかりにくい（指摘3・4・10）。
- select の主要な振る舞い（選ばれた状態で出る、`disabled`、Enter）は受け入れテストだけが支えている。受け入れテストは今回実行していない。
