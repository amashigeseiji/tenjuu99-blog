# コードレビュー: カテゴリーの型（階層をつないだ1行の欄とカテゴリー補完）

対象は作業ツリーの未コミットの変更のうち、カテゴリーの型に関わる実装とテスト。根拠はコード・テスト・diff だけ（設計資料・計画資料は読んでいない）。受け入れテスト（Playwright）は実行していない。

実行した単体テスト（`node --test --test-concurrency=1`）: `tests/editor/categoryCompletionTarget.test.js`、`categoryCandidatesEndpoint.test.js`、`fieldTypeRegistry.test.js`、`frontmatterFieldWriter.test.js`、`frontmatterFormRenderer.test.js`、`fullTextSynchronizer.test.js`、`tests/category/category-tree.test.js` — 179 件すべて通過。

## 総評

既存の枠組み（項目の型レジストリ／補完対象／JSON GET ハンドラー基盤）に沿って足されており、新しい概念は「階層をつないだ1行の欄」「カテゴリー候補エンドポイント」「カテゴリー補完対象」の3つに収まっている。各モジュールの JSDoc が振る舞いを箇条書きで述べ、テストの表題がそれと対応しているので、初見でも辿りやすい。

一方で、次の4点は直す価値がある。

1. **`>` を含むカテゴリー名が、補完を経ると別のカテゴリーパスに化ける**（黙って起きる）
2. **`StyledValueList` の `emptyStyle` を省くと壊れた行を書く**（JSDoc は省けると読める）
3. **区切りの記号と「つなぐ／割る」処理が、2つのモジュールに二重に書かれている**
4. **「サイトを作る側の決まりをそのまま使う」としながら、数字の階層の扱いがフォームとサーバーで食い違う**

## 理解が容易か

良い点

- `packages/editor/server/get_category_candidates.js` の `collectCategoryCandidates` は 17 行で、絞り込み → 走査 → 途中の階層の展開 → 並べ替えの順に読める。「index: false も挙げる」「max_depth では切らない」といった判断が JSDoc に書かれ、テスト（`categoryCandidatesEndpoint.test.js`）にも同じ言葉で現れる。
- `packages/category/helper/category.js` に `categorySystemsOf` / `isInCategorySystem` を名前つきで切り出し、`categoryIndexer.js` の `afterIndexing` と `generateCategoryPages` がそれを使うようになった。エディタ側とビルド側が同じ判定を共有していることが import から分かる。
- `frontmatterFormRenderer.js` の `createHierarchyRow` は `createSingleRow` と同じ形の戻り値で、描画の分岐（`hierarchy` → `valueList` → `multiline` → single）も上から順に読める。

読みにくい点

- **`fieldTypeRegistry.js` の `category` の決まりが、既存の項目の意味を読み替えている。**
  - `canRead: () => false` は「スカラーとして書かれた値は読めない」を表すための仕掛けで、空の値は外側の `canRead()` が先に true を返すことに頼っている。決まり単体を読むと「何も読めない型」に見える。
  - `isListValue` は本来「並びの値がその型の値か」だが、カテゴリーでは「1行につないで読み戻せる階層名か」を意味する。`multiple: false` の型が `isListValue` を持つこと自体が、名前と中身のずれを示している。
- **`hierarchyToText(typeName, levels)` / `textToHierarchy(typeName, text)` は `typeName` を使っていない。** 型ごとに区切りが変わるように見えて、実際は `LEVEL_SEPARATOR` 固定。読み手は「型で振る舞いが変わる」と誤解する。
- **`StyledValueList` の判別が構造に頼っている。** `frontmatterFieldWriter.js` の `linesOf` は `Array.isArray(edited)` → `typeof edited === 'object'` → 文字列、の順で見分ける。`edits` の値が3種類（文字列・配列・オブジェクト）になり、`fullTextSynchronizer.js` と `FieldEntry.onChange` の型注釈も長い合併型になった。
- `categoryCompletionTarget.js` の `candidates` は、`>` を打っているかどうかで絞り込み方が切り替わる（語の含有／先頭一致）。JSDoc には書いてあるが、コード上は三項演算子の中の無名関数2つ。

## 拡張が容易か

- **新しい補完対象を足す**のは容易。`completionTargets` に1行（`editor.js`）、型の決まりに `completionTarget`、`create*CompletionTarget` を1ファイル。今回の変更もその形。
- **階層の型をもう1つ足す**（例: 区切りが `/` の型）のは、見かけより広い。`hierarchy: true` は真偽値で、区切りは `fieldTypeRegistry.js` の定数と `categoryCompletionTarget.js` の定数の2か所に固定されている。`typeName` 引数は受け口だけあって配線されていない。
- **値の無い項目への書き方を増やす**（`emptyStyle`）のは、`linesOf` の分岐に手を入れる必要がある。`StyledValueList` は階層の欄専用の抜け道で、`multiple` の並び（配列で渡す）とは別経路のまま。並びの欄にも「値が無ければ1行の配列で」を効かせたくなったとき、2つの経路を合わせる作業が要る。
- **1つの変更が触る面**: 今回の機能は、型の決まり・描画器・書き戻し器・同期器（型注釈）・補完対象・エンドポイント・category パッケージ・`editor.js`・`blog.json` の9か所に及んだ。うち書き戻し器への波及（`StyledValueList`）は「値の無い項目に1行の配列で書きたい」という1点のためで、費用に対して面が広い。
- `get_category_candidates.js` が `get_article_candidates.js` から `readArticles` を import している。エンドポイントのモジュールどうしが依存する形になり、記事候補側を動かすとカテゴリー候補側に響く。共有するなら、置き場所はエンドポイントの外が自然。
- エディタ（`packages/editor`）がカテゴリー（`packages/category/helper/category.js`）に依存するようになった。このモジュールは先頭で `@tenjuu99/blog` から `allData, config` を import し、モジュール状態（`categoryTreeCache`）を持つ。判定の共有という目的には合うが、パッケージ間の依存が1本増えた点は意識しておく。

## ロバストか

確認できた弱点（いずれも小さな検証スクリプトで挙動を確かめた）

1. **`>` を含むカテゴリー名が補完で化ける。** サーバーは `>` を含む階層名をそのまま返し（`collectCategoryCandidates` は絞らない）、`categoryCompletionTarget.js` は `levels.join(' > ')` で1行にする。`[["A > B", "C"]]` は候補 `A > B > C` になり、選ぶと `textToHierarchy` が `["A", "B", "C"]` に割って保存する。フォームは `isListValue` でこの種の値を「読めない」として守っているが、補完の入口は守っていない。
2. **`emptyStyle` を省いた `StyledValueList` が壊れた行を書く。** `composeArticle` に `{ values: ['B'] }` を渡すと、値の無い項目が `category:\nundefined- B` になる（`linesOf` が `{ style: undefined, values: [] }` を作り、`rewriteListLines` がリスト側に落ちて `indent` が無い）。型定義は `emptyStyle: 'inline'` を必須にしているが、直前の説明は「添えなければ、リストで書く」と読め、食い違う。今の呼び出し元は必ず添えるので表には出ない。`values` の無いオブジェクトでは `sameValues` が例外を投げる。
3. **数字の階層の扱いが食い違う。** `normalizeCategoryPath` は `2024` を `"2024"` として数え、エンドポイントも `['Art', '2024']` を候補に出す（テストあり）。一方フォームは `category: ["Art", 2024]` を `isListValue` で弾き、「読めない値」として文字のままの欄で出す。サイト上では有効なカテゴリーが、フォームでは読めない扱いになる。
4. **消したときの書き方が、もとの書き方で分かれる。** 1行の配列は `category: []`、リストは `category:` になる。どちらもビルド側では空だが、テストに無い。
5. **1件の記事の解析失敗で候補が全滅する。** `collectCategoryCandidates` は `makePageData` の例外を拾わず、ハンドラーが 500 を返し、補完コントローラーは黙って引き下がる。書きかけの記事を相手にする機能なので、起こりうる。`collectArticleCandidates` も同じ作りで、今回の変更が持ち込んだ弱点ではない。
6. **打鍵のたびに全記事を読む。** 手元のキャッシュ（既定 3 秒）が切れるたびに、全記事を同期 I/O で読んでフロントマターを解析する。記事候補と同じ作りだが、同じ走査を別のエンドポイントがもう1回やることになった。記事数の多いサイトで効く。

設計上の選択として確認した点（欠陥ではないが、使い手が驚きうる）

- 複数のカテゴリーシステムに入る記事（`path_filter` の無い体系と併用など）には、候補が和集合で返る。どの体系の候補かは区別されない。
- `>` を打つと先頭一致に切り替わるので、途中の階層から `Art > Pain` と打っても何も出ない。
- `category: Book`（スカラー）は「読めない」注記つきで出るが、配列に直す導線は無い（ビルド側はこの値を無視する）。
- 欄の中身と同じ候補を除く比較（`normalize(label) !== typed`）は大文字小文字を区別し、絞り込みは区別しない。`book > art` と打つと `Book > Art` が候補に残る（表記を直せるので、結果としては妥当）。

良い点

- `isInCategorySystem` / `categorySystemsOf` は `conf?.` と `|| ''` で、設定の欠けに強い。
- `createCategoryCompletionTarget` は記事が変わればキャッシュを作りなおし、失敗した取り寄せは `createCachedLoader` が手元に残さない。
- 書き戻しは、書き換えていなければ元の行をそのまま返す（CRLF・余白を保つ）。値の無い項目への CRLF 付きの書き込みも正しいことを確かめた。
- `articlePath` はサーバーで先頭一致の判定にしか使わず、ファイルを開く経路に入らない（パスの遡りの心配が無い）。

## 匿名の処理

量は少なめ。名前が無く、単独では検査されていない処理は次のとおり。

| 場所 | 処理 | 判断 |
|---|---|---|
| `categoryCompletionTarget.js` `candidates` 内の `matches` | `>` の有無で、先頭一致／語の含有を切り替える無名関数2つ | **名前を付ける価値あり**。この機能の中心の規則で、テストは `candidates` 越しにしか触れていない。`typed.trimStart()` は `normalize` が各階層を trim 済みなので効いていない（死んだコード） |
| 同 `normalize` | 区切りの前後の空白をそろえる | 名前はあるが非公開で、間接的にしか検査されない。下の重複の当事者 |
| 同 `loadFor` | 記事ごとのキャッシュの付け替え | 正当。テスト2件が振る舞いを直接押さえている |
| `get_category_candidates.js` のループ | 途中の階層の展開（`slice(0, depth)`）と `JSON.stringify` をキーにした重複除去 | 正当な範囲。短く、テストが結果を押さえている |
| 同 並べ替え | `a.join('\n').localeCompare(b.join('\n'))` | やや気になる。「名前の順」の中身（`\n` でつないでロケール比較）が式に埋まっている。実行環境のロケールで順が変わりうる |
| 同 `articlePath.replace(/^\/+/, '')` | 先頭の `/` を落とす | 先頭に `/` の付いたパスのテストが無い。意図が検査されていない |
| `frontmatterFormRenderer.js` 描画の分岐 | `hierarchy.values.every(value => isListValue(...))` | 名前が無い。「階層の並びとして読めるか」という判定で、`isListValue` の読み替えと合わせて意味が隠れている |
| `frontmatterFieldWriter.js` `linesOf` | `field.value === '' ? { style: edited.emptyStyle, values: [] } : original` | **名前を付ける価値あり**。偽の `ValueList` をその場で作っており、弱点 2 の出どころ |
| `fieldTypeRegistry.js` `category.isListValue` | 空・`>` を含む名前を弾く | 正当。テストが直接押さえている |

## 範囲内の重複

1. **区切りの記号と、つなぐ／割る処理（本質的な重複）**
   - `fieldTypeRegistry.js`: `LEVEL_SEPARATOR`、`hierarchyToText`（`join(' > ')`）、`textToHierarchy`（`split('>')` → `trim`）
   - `categoryCompletionTarget.js`: `LEVEL_SEPARATOR`（「型レジストリと同じ」というコメントつき）、`levels.join(' > ')`、`normalize`（`split('>')` → `trim`）

   同じ決まりの2つの写し。片方だけ変えると、候補の文字と欄が読み戻す文字がずれる。コメントで同期を約束しているだけで、仕組みでは守られていない。補完対象がレジストリの `hierarchyToText` / `textToHierarchy` を使えば消える。

2. **欄の行の配線（本質的な重複、ただし小さい）**
   - `createSingleRow` と `createHierarchyRow` が、`listeners` の配列、`onChange: (listener) => { listeners.push(listener) }`、`completion: target ? { input, target } : null` を同じ形で持つ。後者は `createListRow` にも似た形がある（3か所目）。
   - 欄の種別が増えるたびに写しが増える形。今は3行ずつなので急がないが、4つ目の種別が来る前にまとめたい。

3. **描画の分岐の形（本質的な重複）**
   - `readValueList(field)` → `values.every(value => isListValue(type, value))` → 行を作って `entries.push` → `return row`、が階層と並びで2回続く。違いは前提（`showsAsHierarchy` か `definition.multiple` か）と作る行だけ。

4. **全記事を読んで `makePageData` に通す（本質的な重複）**
   - `collectArticleCandidates` と `collectCategoryCandidates`。`readArticles` は共有したが、「読む → ページデータにする」は2か所にある。

5. **`path_filter` での絞り込み（重複は解消済み、残りあり）**
   - `categorySystemsOf` / `isInCategorySystem` への切り出しで、エディタとビルドの写しは避けられた。ただし `generateCategoryPages` には `const pathFilter = categoryConfig.path_filter || ''` と `if (pathFilter)` が残り、`isInCategorySystem` の中の `|| ''` と同じ既定値の扱いが2か所にある。害は小さい。

6. **テスト側（偶然の一致に近い）**
   - `categoryCandidatesEndpoint.test.js` の `makePageDir` は、記事候補のテストにも同種の補助がありそうな形。テストの補助なので、ここでは問題にしない。

## テストについて

- 新しい2モジュールは、JSDoc の箇条書きとテストがほぼ一対一で、振る舞いの仕様として読める。
- 足りないもの: 上の弱点 1（`>` を含む名前が候補に来たとき）、2（`emptyStyle` の無い入力）、4（消したとき）。描画器では、値の無い項目を書き換えたときに知らせる値、階層の欄で全部消したときに知らせる値。
- `fieldTypeRegistry.test.js` の「どの型でも、何も書いていない値は読める」は、`[true, true, …]` の並びの照合から `every` に変わった。型を足すたびに直さずに済むが、失敗したときにどの型かが分からなくなった。
- エンドポイントの `get` のテストは、実際の設定と記事置き場を読み、`categories` が配列であることだけを見ている。配線の確認としては足りるが、リポジトリの中身に依存する。
- 受け入れテストのシナリオ 4 は、`src-sample/pages/tech/` に `Tech > Frontend` の付いた記事があることを前提にしている。サンプルの記事を書き換えると落ちる。

## `blog.json`

- 受け入れテスト用のカテゴリーシステム（`acceptance-frontmatter-form`、`auto_generate: false`）が、リポジトリのルートの設定に入った。既に同じ置き場所の項目の定義が入っているので流儀には沿うが、テスト用の設定がサンプルの設定に積み上がっていく。`auto_generate: false` でページは生成されないことは `afterIndexing` で確かめた。

## 直す順の提案

1. 候補を作る側でも `>` を含む階層名を弾く（または候補に出さない）。つなぐ／割る処理をレジストリの関数に一本化すれば、重複 1 と合わせて片づく。
2. `StyledValueList` の `emptyStyle` を省いたときの挙動を決める（既定をリストにするなら `indent` を与える）。JSDoc の食い違いも直す。
3. 数字の階層をフォームでも読めるようにするか、読まない理由をコードに書く。
4. `hierarchyToText` / `textToHierarchy` の使っていない `typeName` を外すか、型の決まりに配線する。
5. 余裕があれば、`candidates` の中の絞り込み規則に名前を付ける。
