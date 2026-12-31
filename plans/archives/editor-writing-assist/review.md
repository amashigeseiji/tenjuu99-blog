# コードレビュー: 記法への応答（リスト継続）と補完（画像・記事）

根拠はコード・テスト・diff のみ（設計資料・計画資料は読んでいない）。テストは実行していない（読んだだけ）。

対象: `packages/editor/js/` の新規9ファイル、`packages/editor/server/get_{image,article}_candidates.js`、`editor.js` / `editor.css` の diff、対応するテスト12ファイル。

## 総評

小さな単位に割られていて、純粋な判定（`resolveListContinuation` / `detectCompletionContext`）と副作用（`applyBodyRewrite` / `createCompletionWindow`）が分かれ、打鍵の調停だけが `createCompletionController` に集まっている。構造は読みやすく、単体テストも振る舞いの言葉で書かれている。

一方で、次の3点は出荷前に判断が要る。

1. **補完ウィンドウが出たまま、文脈が古くなる経路がある**（左右キー・Home 等でカーソルを動かしても閉じない）。その状態で Enter を押すと本文が壊れる。
2. **Enter の横取りが広い**。行内に閉じていない `[` があり候補が1件でも合えば、改行のつもりの Enter が候補の確定になる。
3. **宛先をエスケープせずに記法へ入れている**。空白や `)` を含むパスの画像・記事を選ぶと、壊れた記法が入る。

また、コントローラーの中心である非同期の追い越し対策（`requestId`）と失敗時の引き下がり（`try/catch`）にテストが無い。

## 1. 理解が容易か

良い点

- 1ファイル1役で、各ファイル冒頭の JSDoc が「何を受けて何を決めるか」を述べている。`listContinuationResolver.js` は3つの場合分けを箇条書きで宣言し、本体がその順に並ぶ。
- 配線は `editor.js` の12行に収まり、「補完を先に配線する理由」がコメントで書かれている。
- 書き換えを `{ from, to, insert }` という1つの値で表し、判定器が値を返し、`applyBodyRewrite` が適用する。リスト継続と補完の確定が同じ出口を通ることが読み取れる。
- `completionController.js` の `update` は「検出 → Escape 済みか → 対象の解決 → 候補の取り寄せ → 追い越し確認 → 表示」と上から読める。

読みにくい点

- **`listContinuationResolver.js` の正規表現が位置で読まれている。** `LIST_LINE` は7つのキャプチャを持ち、`list[7]`（34行）と `const [, prefix, bullet, number, delimiter, gap, checkbox] = list`（43行）で2回、別の書き方で取り出す。`quote[1]` / `quote[2]` も同様。名前付きキャプチャにすれば正規表現の変更が添字に波及しない。
- **`BodyRewrite` の型が `listContinuationResolver.js` に置かれている。** 汎用の `bodyTextRewriter.js` が、個別の判定器から型を import する向きになっている。`completionController.js` の `pick` は同じ形を型の参照なしで組み立てる。型の置き場所は `bodyTextRewriter.js` が自然。
- **`CompletionTarget` の型は `completionController.js` にあるが、2つの補完対象は参照せず、戻り値の型を JSDoc にそれぞれ書き直している。** 「補完対象とは何か」の定義が3か所に散る。
- **`completionCandidateSource.js` は名前と中身が合っていない。** 中身は `CompletionCandidate` の型、`createCachedLoader`、`matchesAllTerms` の3つで、「候補の出どころ」ではなく共有部品の置き場になっている。`@vocab` も `@test` も無い唯一の実装ファイル。
- **`notationResponder.js` は名前が役割より広い。** 「記法応答器」だが、やることは Enter でのリスト継続だけ。
- `dismissedFrom`（`completionController.js` 30行）は、設定・解除・照合が `update` と `keydown` の4か所に分かれる。意味は関数冒頭の JSDoc にあるが、変数のそばには無い。

## 2. 拡張が容易か

入れ場所が見える変更

- **エンドポイントの追加**: `server/` にファイルを置き `createJsonGetHandler` を使えばよい。
- **絞り込みの変更**: 各補完対象の `candidates` の中だけで済む。対象ごとに絞り込みを持つ構造になっている（画像はパス、記事は題名とパス）。
- **リストの記法の追加**: `LIST_LINE` と末尾の組み立てだけ。

触る面が広い変更

- **3つめの補完対象を足すとき、起動の条件が対象の外にある。** `detectCompletionContext` が `[` を探し、直前が `!` かで `'image'` / `'article'` を返す。対象は絞り込みと記法の組み立てを持つが、「いつ自分の番か」は持たない。`#` や `@`、`](` の後ろのような別の起動文字を足すには検出器の書き直しが要る。足すたびに触る場所は、検出器（型の `'image'|'article'` と分岐）、新しい対象のファイル、エンドポイント、`editor.js` の `targets` のキー、の4か所。検出器と `editor.js` は文字列キーの一致だけでつながっていて、ずれると `if (!target) return close()` で黙って何も出ない。
- **置き換える範囲が固定。** `pick` は常に `context.from` からカーソルまでを記法全体で置き換える。打った文字は絞り込みに使って捨てるので、画像の代替テキストは常に空になる。「打った文字を残す」「カーソルを記法の中に置く」には、対象の `notation` の形を変える必要がある。
- **`initNotationResponder` の差し込み口は1つ。** `resolve` は1個だけなので、Enter への別の応答（表の行、コードフェンスなど）や Tab での字下げを足すには、応答器側の形を変える。
- **打鍵の調停が登録順に依存する。** `editor.js` のコメントのとおり、補完を先に登録し、記法応答器が `e.defaultPrevented` を見る。3つめの `keydown` の担い手が入ると、順序の約束が配線のコメントだけで支えられる。

## 3. ロバストか

### 高

**(a) 文脈が古いままウィンドウが残る** — `completionController.js`

`update` は `input` と `compositionend` でしか走らない。閉じる契機は `blur` と `click` だけ。ウィンドウが出ている間の `keydown` は `default: return` で素通しするので、ArrowLeft / ArrowRight / Home / End / Shift+矢印でカーソルが動いても、ウィンドウも `context` もそのまま残る。

その状態で Enter / Tab を押すと、`pick` は `from: context.from, to: textarea.selectionStart` を組む。

- カーソルが `from` より前へ動いていた場合、`from > to` になる。`setSelectionRange` は開始が終了より後ろなら両方を終了位置に揃えるので、打ちかけの記法は消えず、関係ない位置に記法が挿入される。
- 範囲選択になっていた場合、`selectionStart` までしか置き換えない。

テスト「選ばずに打ち続けるキーには触らない」は ArrowLeft で `defaultPrevented` が立たないことだけを見ていて、ウィンドウの状態は見ていない。`pick` の中で文脈を検出しなおすか、`selectionchange` / `keyup` で `update` を走らせるのが対処になる。

**(b) Enter の横取りが広い** — `completionContextDetector.js` + `completionController.js`

文脈の条件は「同じ行のカーソルより前に `[` があり、その後ろ60字以内に `]` が無く、空白で始まらない」だけ。候補が1件でも合えば Enter と Tab は確定になる。

- `a[0` と打って Enter: パスに `0` を含む記事（`post/10` など）があれば、改行の代わりにリンクが入る。
- 脚注 `[^1`、参照リンク、コードブロックやインラインコードの中の `[` も同じ扱い。
- 既にあるリンク `[foo](url)` の `[` の直後を編集しても出る。検出器はカーソルより後ろを見ない（テストで意図として固定されている）ので、確定すると `[題名](/url)foo](url)` になる。
- 空の問い合わせ `[` だけで全記事（上限50件）が出る。`[` を打つたびにウィンドウが出て、Enter が取られる。

Escape で引き下がれること、選ばず打ち続けられることは実装もテストもされている。ただ「改行したかっただけ」の場面で本文が書き換わるのは、執筆の道具としては重い誤動作。取り消しで戻せるのが救い。

**(c) 宛先をエスケープしない** — `imageCompletionTarget.js` 23行、`articleCompletionTarget.js` 24行、サーバー2本

`url` は `/image/${imagePath}` と `page.url` をそのまま返し、対象側は `![](${value})` / `[...](${value})` に入れる。パスに空白や `)` があると記法が壊れる。記事の題名の `[` `]` は打ち消しているのに、宛先は手当てが無い。日本語のファイル名は Markdown としては通るが、`lib/pageData.js` の `fullUrl` は `encodeURI` を通しており、そちらとは形が違う。

### 中

**(d) 記事候補の取り寄せが重い** — `get_article_candidates.js`

`collectArticleCandidates` は呼ばれるたびに全記事を `readFileSync` で読み、`makePageData` でフロントマターを解釈する。クライアントの TTL は3秒なので、打ち続けている間は3秒ごとに全記事を同期で読む。`get_image_candidates.js` のコメントは「軽さを優先する」と書くが、記事側は逆の選択（鮮度優先）で、その代価が書かれていない。同期 I/O なので、その間は開発サーバーが保存やプレビューの要求に応じられない。記事数の多いサイトで効く。

**(e) 応答の失敗が偶然で吸収されている** — `fetchImages` / `fetchArticles`

`res.ok` を見ない。500 が返ると `.images` は `undefined` になり、`candidates` 内の `.filter` が TypeError を投げ、コントローラーの `try/catch` が拾って閉じる。結果は「黙って引き下がる」で意図どおりだが、意図した経路ではない。解決済みの Promise がキャッシュに残るので、3秒間は打鍵ごとに TypeError がコンソールに出る。

**(f) `update()` の例外が拾われない**

`input` リスナーは `update()` を待たずに呼ぶ。`try/catch` は `target.candidates` だけを囲むので、`completionWindow.show`（内部で `measureCaretPosition`）が投げると未処理の Promise 拒否になる。

**(g) ウィンドウの位置**

- 画面からのはみ出しを見ない。本文の下のほうで出すと `max-height: 240px` の箱が画面外へ出る。上に出す・左へ寄せる処理は無い。
- 出したあとにテキストエリアをスクロールしても位置は追従しない（スクロールは `input` も `blur` も起こさない）。
- `measureCaretPosition` は写しに `width` をそのまま渡すので、スクロールバーの幅だけ折り返しがずれうる。

### 低

- **行頭の計算の境界**: `text.lastIndexOf('\n', cursor - 1) + 1` は、`cursor === 0` で本文が改行で始まるとき `1` を返す（負の開始位置は0扱い）。`slice(1, 0)` が空文字になるので今は無害だが、偶然。判定器と検出器の両方にある。
- **区切り線 `- - -` / `* * *`** はリストの行と判定され、Enter で `- ` が足される。テストは `---` だけ。
- **コードブロックの中**でも、リスト継続と補完の両方が働く。
- **`applyBodyRewrite` は範囲を検証しない**（`from > to`、範囲外）。(a) の受け皿になっていない。
- **`createCachedLoader`**: 失敗した古い Promise の `catch` が、後から入った新しいキャッシュを消しうる（TTL をまたいだ場合だけ）。
- **後始末が無い**: コントローラーもウィンドウもリスナーを外す手段を持たず、ウィンドウの `<ul>` は `body` に残る。画面に1つだけなら問題ない。
- **`preview: true` の記事**も候補に挙がり、宛先は `/preview/...` になる。除くのは `distribute: false` だけ。
- **`makePageData` は `filename.split('.')` で名前を取る**（既存の `lib`）。ディレクトリ名やファイル名に `.` があると、候補の `path` / `url` が切れる。
- **アクセシビリティ**: `role="listbox"` と `aria-selected` はあるが、テキストエリア側の `aria-controls` / `aria-activedescendant` が無く、読み上げでは選択の移動が伝わらない。
- **CSS**: 背景 `#fff`・枠 `#ccc` が直書き（既存の `#confirmDialog` も同じ書き方なので、このファイルの流儀には合っている）。

## 4. テストの評価

良い点

- `describe` / `it` が振る舞いの文になっていて、仕様として読める。
- `fakeTextarea.js` を共有し、判定器は純粋関数として直接、応答器とコントローラーはイベント経由で検査している。
- 受け入れテストが「取り消しで戻せる」を実ブラウザで見ている。`execCommand` の経路は単体では確かめられないので、ここが唯一の裏づけ。

欠けている検査

| 欠けているもの | 場所 | 重さ |
|---|---|---|
| 応答の追い越し（`id !== requestId`） | `completionController.js` 57行 | 高。非同期の中心なのに、順序が入れ替わるテストが無い |
| `candidates` が失敗したときの引き下がり | 同 50–56行 | 中 |
| カーソル移動後の確定（3章 (a)） | 同 `pick` | 高。不具合がテストの隙間にある |
| 範囲選択中・未知の対象・クリックで閉じる | 同 40, 47, 97行 | 低 |
| リストの行で補完を確定したとき、行頭記号が足されないこと | `editor.js` の登録順 | 中。順序の約束を支えるテストが単体にも受け入れにも無い |
| `createCachedLoader` の失敗時（`cached = null`） | `completionCandidateSource.js` 21行 | 低 |
| `measureCaretPosition` | `completionWindow.js` | 中。全テストで差し替えられ、位置の正しさはどこも見ていない |
| Escape、変換中の打鍵 | 受け入れテスト | 低（単体にはある） |

その他

- `completionWindow.js` 75行の `if (selected && item.scrollIntoView)` は、偽の要素に `scrollIntoView` が無いことへの本番コード側の譲歩。
- エンドポイントの `get` のテスト2本は、実際の設定のディレクトリ（`rootDir` / `watch.pageDir`）を読む。配列であることしか見ないので落ちにくいが、実行環境の中身に依存する。
- 受け入れテストは `src-sample/` に書き込み、`afterAll` で消す。途中で落ちると `acceptance-writing-assist/` が残る。

## 5. 匿名の処理

名前を持たず、単独で検査されない処理は、対象範囲でおよそ20か所。大半は正当だが、3つは名前を与える価値がある。

| 場所 | 中身 | 判断 |
|---|---|---|
| `completionController.js` の `update` / `pick` / `close` | クロージャ内の名前つき関数。外からはイベント経由でしか届かない | 正当。状態（`context` / `dismissedFrom` / `requestId`）を共有するので、切り出すと引数が増える。ただし追い越しの分岐は検査が無い |
| 同 `keydown` の `switch` | キーと操作の対応 | 正当。対応そのものが内容で、テストが全キーを通る |
| 同 リスナー5本 | `input` / `compositionend` / `keydown` / `blur` / `click` | 正当。配線 |
| `listContinuationResolver.js` 43–45行 | 次の行頭記号の組み立て（番号を進める、箱を空にする） | **名前に値する**。規則の本体で、今は添字つきの1行。テストは結果で押さえている |
| `completionContextDetector.js` 26–28行 | 文脈としない3条件（閉じ済み・空白始まり・打ち消し） | おおむね正当。JSDoc とテストが対応する。60字の上限だけはテストが無い |
| `articleCompletionTarget.js` 24行 | 題名の `[` `]` の打ち消し | 正当（小さく、テストあり）。宛先のエスケープを足すなら、まとめて名前を与える時期 |
| 2つの対象の `filter` / `map` | 絞り込みの相手と、候補への写し | 正当。対象ごとの差がここだけにある |
| `fetchImages` / `fetchArticles` | 名前はあるが非公開、テストでは必ず差し替え | **検査の空白**。URL と応答の形（`.images` / `.articles`）は受け入れテストだけが押さえる |
| `get_article_candidates.js` 40–46行 | サイト上の宛先の組み立て（`/index` → `/`、拡張子） | **名前に値する**。`lib/pageData.js` の `fullUrl` と同じ規則の写しが、`map` の中に無名で入っている |
| 同 `readArticles` | 名前つき・非公開の再帰走査 | 正当。`collectArticleCandidates` のテストが通る |
| `completionWindow.js` の `highlight` / `renderItem` / `mousedown` | 描画の内部 | 正当。テストが DOM の形で見ている |
| `measureCaretPosition` と `MIRRORED_STYLES` | 名前つき・公開、検査なし | 単体で検査できない性質（実レイアウトが要る）なので、やむを得ない。受け入れテストで位置を1回見る余地はある |
| `createCachedLoader` / `matchesAllTerms` | 名前つき・公開、専用のテストなし | 対象のテスト越しに通るが、TTL は画像側だけ、失敗時は無し。共有部品なので専用のテストがあるのが自然 |

## 6. 範囲内の重複

| 何が | どこに | 判断 |
|---|---|---|
| 行頭の位置 `text.lastIndexOf('\n', cursor - 1) + 1` と、行頭からカーソルまでの切り出し | `listContinuationResolver.js` 25–27行、`completionContextDetector.js` 21–22行 | **本質的**。どちらも「カーソルのある行の、カーソルより前」という同じ概念で、境界の癖（3章・低）も同じ。1つにまとめる価値がある |
| 変換中の打鍵の判定 `e.isComposing \|\| e.keyCode === 229` | `notationResponder.js` 18行、`completionController.js` 83行 | **本質的**。Safari の事情という同じ知識で、説明は片方にしか無い。`input` 側（75行）は `isComposing` だけで、これは別の事情 |
| 補完対象の骨格（`createCachedLoader(load)` → `filter(matchesAllTerms)` → `map` → `notation`）と、`fetch` → `json` → 取り出し | `imageCompletionTarget.js`、`articleCompletionTarget.js` | 共有できる部分は既に切り出してある。残りは形が似ているだけで、差（絞り込みの相手・候補への写し・記法）が各ファイルの内容そのもの。**2つのうちは放置でよい**。3つめが入ったら、対象を記述から作る関数にする時期 |
| 補完対象の戻り値の型 | 2つの対象の JSDoc、`completionController.js` の `CompletionTarget` | **本質的**（同じ契約の3つの写し）。型を1か所に置けば消える |
| エンドポイントの形（`path`、`collectXxx(dir)`、`createJsonGetHandler`）と、`get` のテスト | サーバー2本とそのテスト2本 | **偶然に近い**。既存のエンドポイントの流儀に従っているだけ |
| 書き換えの形 `{ from, to, insert }` の組み立て | `listContinuationResolver.js` 3か所、`completionController.js` の `pick` | 重複ではない。同じ値を作る複数の出どころ |
| テストの `atEnd` | 判定器と検出器のテスト | 偶然。1行で、対象の関数が違う |
| テストの偽物（`createFakeDoc` が2つ、別物） | `bodyTextRewriter.test.js`、`completionWindow.test.js` | 偶然。名前が同じだけで中身は別 |

範囲外との重複（参考）

- **ディレクトリの再帰走査が4つめ。** `readArticles` は、`imageScanner.js` の `scanDir`、`articleReferenceCollector.js` の `scanDir`、`get_sidebar.js` の `scanFiles` と同じ形。`get_sidebar.js` とは `allowedSrcExt` の正規表現まで同じ。
- **宛先の規則**（`/index` → `/`、HTML 以外は拡張子つき）は `lib/pageData.js` の `fullUrl` の写し。向こうはクロージャの中で外から使えないため、やむを得ず写した形。規則が変わると片方だけ古くなる。
- **本文への挿入の経路が2つになった。** `dropReceiver.js` は `textarea.value` を直接書き換える（取り消しで戻せない）。新しい `applyBodyRewrite` のほうが良い経路なので、ドロップ側を寄せる余地がある。

## 7. リスクとネガティブな点（まとめ）

1. **カーソルを動かしたあとの確定で本文が壊れる**（3章 (a)）。テストの隙間にある実害。
2. **Enter / Tab の横取り**（3章 (b)）。`[` を含む行での改行が、候補の確定に化ける。コードや脚注を書く人ほど当たる。
3. **空白・括弧を含むパスで壊れた記法が入る**（3章 (c)）。
4. **非同期の追い越しと失敗時の経路にテストが無い**（4章）。
5. **記事候補の同期全読み**（3章 (d)）。記事が増えると、打鍵中に開発サーバーが詰まる。
6. **起動の条件が検出器に集中**（2章）。3つめの対象で検出器の作り直しになる。
7. **登録順への依存**（2章・4章）。約束を支えるのは `editor.js` のコメント1つ。
8. **ウィンドウが画面外へ出る・スクロールに追従しない**（3章 (g)）。位置の計算は無検査。
9. **型と共有部品の置き場所のずれ**（1章）。小さいが、初見の読み手が最初につまずく。
