# コードレビュー: 宛先エンコーダー（空白・括弧を含むパスの宛先）

対象は作業ツリーの未コミット変更（`destinationEncoder.js` の新規追加と、その 4 つの利用箇所、対応するテスト）。根拠はコード・テスト・diff と、確認用に実行したワンライナーの結果だけ。

## 総評

小さく、焦点の合った変更。「記法を壊す文字だけを直す／戻すときは普通の URL デコード」という規則が 1 モジュール 2 関数に収まり、利用側は 1 行ずつの差分で済んでいる。単体テストは `marked` に実際に読ませて確かめており、検査の質も高い。

一方で、**同じ記法を書く経路が 1 つ取り残されている**（アップロード時の挿入）、**「記法を壊さない」ことと「URL として届く」ことの差が名前から読めない**、**照合と書き出しの規則が呼び出し側の規律に依存している**、の 3 点が主なリスク。

| 観点 | 評価 |
|---|---|
| 理解が容易か | 良い |
| 拡張が容易か | おおむね良い（記法の認識が 2 か所に分かれている点は弱い） |
| ロバストか | 中（下記 R1〜R4） |
| 匿名の処理 | 少ない（5 か所前後。1 か所は名前を与える価値あり） |
| 範囲内の重複 | 本質的な重複が 1 件（既存の重複に今回の差分が乗った） |

実行結果: `node --test` で対象 5 ファイルは 134 件すべて pass。受け入れテスト（`tests/acceptance/editor-writing-assist.spec.ts`）は実行していない。

## リスク・ネガティブな点

### R1（高）アップロード経路が同じ記法をエンコードなしで書く

`packages/editor/js/image_upload.js` の `insertImageMarkdown` は `` `![](${markdownUrl})` `` をそのまま書く。`markdownUrl` を作る `packages/editor/server/image_upload.js` の `resolveImagePath` は `nodePath.basename(imageFilename)` と記事パス由来の `mdSlug` を連結するだけで、空白や括弧を落とさない。

つまり `my photo (1).png` をアップロードする、または `day 1 (kyoto).md` に画像をアップロードすると、今回直したのと同じ壊れた記法が本文に入る。補完で入れたときだけ直り、アップロードで入れたときは壊れたまま、という非対称が残る。

対象ファイル外だが、今回の機能が解こうとしている問題そのものなので最優先で確認すべき。エンコードを忘れても何も失敗しない構造（R3）の実例でもある。

### R2（中）「記法を壊さない」と「URL として届く」は別で、後者は保証されない

`encodeDestination` が直すのは `[\s()<>%]` だけ。確認した結果:

| パス | 宛先 | 結果 |
|---|---|---|
| `/a/a#b.png` | `/a/a#b.png` | 記法は成立するが、ブラウザは `#b.png` をフラグメントと読むので画像は届かない |
| `/a/a?b.png` | `/a/a?b.png` | 同様にクエリと読まれる |
| `/a/x\y.png`、`/a/x"y.png`、`/a/x[1].png` | そのまま | `marked` は 1 画像として読んだ。ただし `\` の直後が記号（`\_` など）だとエスケープと解釈されパスが変わる |

モジュールのコメントは「記法が壊れない宛先」と正確に書いているが、関数名 `encodeDestination` は「これを通せば URL として安全」と読まれやすい。`#` `?` を含むファイル名は補完で入れてもプレビューに出ない。対象外とするなら、その旨をテスト（「直さない文字」の例）で固定しておくと意図が残る。

### R3（中）エンコード／デコードの適用が呼び出し側の規律に依存する

- 書く側: `imageCompletionTarget.js`・`articleCompletionTarget.js`・`referenceUpdater.js` の 3 か所が、それぞれテンプレート文字列の中で `encodeDestination` を呼ぶ。
- 読む側: `imageReferenceExtractor.js` に 1 か所、`referenceUpdater.js` の `replaceBodyReferences` に 2 か所、`decodeDestination` がある。

「本文の宛先は必ずエンコーダーを通す／照らす前に必ず戻す」という不変条件を型や構造で守るものがない。記法を組み立てる関数（例: 画像記法・リンク記法を宛先込みで返すもの）が 1 つあれば、R1 のような取りこぼしは起きにくい。

### R4（中）`encodeDestination` は冪等でなく、入力が「生のパス」である前提が暗黙

`%` を `%25` に直すので、すでに直した宛先を渡すと二重になる（`/a/my%20photo.png` → `/a/my%2520photo.png`）。往復を保つために必要な設計で、それ自体は正しい。

ただし前提は「`candidate.value` は生のパス」。現状 `get_image_candidates.js` と `get_article_candidates.js` は生のパスを返すので成立しているが、`lib/pageData.js` の `fullUrl` は `encodeURI` 済みの URL を作る。記事候補の出どころを将来そちらに寄せると、黙って二重エンコードになる。`@param` に「エンコードされていないパス」と明記し、二重適用の結果をテストで示しておく価値がある。

### R5（低〜中）`decodeDestination` は対ではなく、より広い

`decodeURIComponent` をそのまま使うので、エンコーダーが作らない形も戻す。

- `%2F` を `/` に戻す（`/image/a%2Fb.png` が `image/a/b.png` に一致する）。
- `%2E%2E%2F` を `../` に戻す。`publishTargetCollector.js` の `..` 除外は抽出器の戻り値（デコード後）に掛かるので、現状は安全側に働いている。ただしこの順序に依存していることはどこにも書かれていない。
- 失敗時は全体をそのまま返す（all-or-nothing）。`/image/my%20photo-100%.png` のように正しい `%20` と裸の `%` が混じると、`%20` も戻らず照合に失敗する。稀だが黙って外れる。
- 名前に文字どおり `%20` を含むファイルを手書きで参照していた場合、以前は一致し、今は一致しない（`updateReference('![a](/image/post/a%20b.png)', 'image/post/a%20b.png', …)` は書き換えない）。`lib/server.js` も `decodeURIComponent` で配信するので、サーバーの見え方とは揃う方向の変化だが、挙動の変更ではある。

### R6（低）経路ごとの扱いの違いが説明されていない

`updateReference` で空白を含むパスへ移すと:

- Markdown 記法: `![a](/image/post/new%20name.jpg)`（エンコードする）
- img タグ: `<img src="/image/post/new name (2).jpg">`（しない）
- frontmatter: `og_image: /image/post/new name.jpg`（しない。照合時もデコードしない）

HTML 属性と frontmatter は記法が壊れないので妥当だが、`replaceBodyReferences` のコメントは Markdown 側にしかなく、「img タグでは戻すが直さない」「frontmatter は生のパスのまま」という判断は読み手が推測するしかない。frontmatter に `%20` つきで手書きされた値は逆引きも書き換えもされない。

### R7（低）テストの穴

- img タグの `src` がエンコードされている場合（抽出・書き換えとも動作は確認したが、テストはない）。
- `imageReference.test.js` の追加分は入力を `encodeDestination` で作るので、抽出器単体の検査ではなく往復の検査になっている。エンコーダーとデコーダーが揃って変わると気づけない。期待する宛先の文字列を 1 例は直書きしたい。
- `my%20photo%20%281%29` という期待値が 4 ファイルに直書きされている（規則を変えると 4 か所直す）。こちらは意図的な固定として許容範囲。
- 受け入れテストで絞り込み語を `writing-assist` から `writing-assist-photo` に変えたのは、作業ディレクトリ名 `acceptance-writing-assist` が新しい画像にも一致するため。理由がコメントにないので、次に画像を足す人が同じ罠を踏む。
- US-02 シナリオ 5 は自動保存の完了をファイルのポーリングで待つ。妥当だが、保存の仕組みに依存する。

### R8（軽微）

- 新規ファイルは `@vocab 宛先エンコーダー`、既存は `@vocab: …` とコロンの有無が混在（対象内でも `imageReferenceExtractor.js` は `@vocab:`）。
- `imageReferenceExtractor.js` で `import` が typedef コメントの後ろに置かれた。

## 理解が容易か

良い。

- `destinationEncoder.js` は 35 行で、冒頭の `BREAKING_CHARACTERS` のコメントが「何を・なぜ直すか」を言い切っている。`%` を含める理由（戻すときの目印）も書かれている。
- 「日本語のファイル名は読めるまま残す」「括弧は `encodeURIComponent` では直らない」と、素朴な実装を選ばなかった理由がその場にある。
- 利用側の差分はどれも 1〜2 行で、コメントが `#宛先エンコーダー` を指している。
- テスト名が振る舞いの文になっており（「直した宛先を戻すと、もとのパスになる」）、テストを読めば仕様が分かる。

弱い点は R2（名前と保証範囲のずれ）と R6（経路ごとの違いが無言）。

## 拡張が容易か

- **直す文字を増やす**: `BREAKING_CHARACTERS` の 1 行。デコード側は汎用なので触らなくてよい。ここは良い。
- **記法を書く経路を増やす**: 新しい書き手が `encodeDestination` を呼ぶことを覚えている必要がある（R1・R3）。
- **記法の認識を変える**（山括弧つき宛先 `![](<a b.png>)`、相対パス、クエリつきなど）: `imageReferenceExtractor.js` と `referenceUpdater.js` の両方の正規表現を直す必要がある（次節の重複）。なお山括弧つき宛先は現状 `</image/my` と抽出される（既存の制約）。
- **サーバーがブラウザ側の `js/` を import する**（`referenceUpdater.js` → `../js/destinationEncoder.js`）: `publishTargetCollector.js` などに既存の例があり、このリポジトリの流儀には沿っている。

## ロバストか

確認できた堅い点:

- 対象 7 パス＋追加 12 パス（タブ、絵文字、全角空白、`%`、`%20` を文字どおり含む名前）で往復が成立し、`marked` が 1 画像として読んだ。
- `decodeDestination` は不正な `%` で例外を投げず、そのまま返す。
- 書き換え時にタイトル（`"t"`）が保たれる（`![a](/image/post/n%20%281%29.jpg "t")`）。
- `/u` フラグつきの `\s` で全角空白・NBSP も拾い、非 ASCII は `encodeURIComponent` に回す分岐が正しく働く。

弱い点は R1・R2・R4・R5 のとおり。`encodeDestination` は文字列以外（`undefined` など）を渡すと例外になるが、呼び出し元はすべて文字列を渡しており、問題にはしない。

## 匿名の処理

対象範囲で名前を持たず、単独では検査されない処理は 5 か所前後。量は少ない。

| 場所 | 処理 | 判断 |
|---|---|---|
| `destinationEncoder.js` `encodeDestination` 内のコールバック | 1 文字を ASCII なら 16 進 2 桁、そうでなければ `encodeURIComponent` で直す | 正当。関数の本体そのもので、テストが両分岐（`(`・全角空白）を通す |
| `referenceUpdater.js` `replaceBodyReferences` の `normalize(decodeDestination(x)) !== targetImagePath`（2 回） | 「この宛先は対象の画像を指すか」の判定 | **名前を与える価値あり**。同じ式が 2 回並び、frontmatter 側の `normalize(v) === targetImagePath`（デコードなし、4 回）と見た目が似て意味が違う。差が意図か漏れか読み取れない |
| `referenceUpdater.js` の `encodeDestination(rewriteUrl(url, newImagePath))` | 書き換え先の宛先を組み立てる | 許容。ただし img タグ側は `rewriteUrl` だけで、違いの理由が無言（R6） |
| `articleCompletionTarget.js` `notation` 内の `label.replace(/([\[\]])/g, '\\$1')` | リンクの表示文字列のエスケープ | 既存。宛先にはエンコーダーという名前がついたのに、表示文字列側は無名のまま 1 行に同居している。同じ「記法を壊さない」関心なので、並べて名前をつけると対称になる |
| `imageReferenceExtractor.js` のループ内 `isLocalPath(url)` → `decodeDestination(url)` | ローカル判定のあとに戻す | 正当。順序（判定が先）は妥当で、テストが結果を見ている |

## 範囲内の重複

### 本質的な重複: 本文の画像参照の認識（既存。今回の差分で一段深くなった）

- `imageReferenceExtractor.js`: `MARKDOWN_IMAGE_REGEXP = /!\[.*?\]\(([^\s)]+)/g`、`IMG_TAG_REGEXP = /<img\s[^>]*?src=["']([^"']+)["']/gi`
- `referenceUpdater.js`: `MARKDOWN_IMAGE_REGEXP = /!\[([^\]]*)\]\(\s*([^\s)]+)([^)]*)\)/g`、`IMG_TAG_REGEXP = /<img\s([^>]*?)src=["']([^"']+)["']([^>]*)>/gi`

同じ名前の定数が 2 ファイルにあり、同じ 2 経路を認識するが、形は微妙に違う（alt の扱い、`(` 直後の空白の許容）。今回、両方に「取り出した宛先を `decodeDestination` で戻す」が足された。「逆引きで見つかる参照」と「書き換えられる参照」は一致していなければならないので、これは偶然ではなく本質的な重複。片方だけ直すと、画像ライブラリには参照ありと出るのに移動しても書き換わらない、という食い違いになる。

### 本質的な重複（軽い）: 先頭 `/` の正規化

`referenceUpdater.js` の `normalize` と、`articleReferenceCollector.js` の `normalizeImagePath`（対象外ファイル）が同じことをする。今回の差分は触っていないが、デコードと正規化の順序（デコードが先）が両経路で揃っていることに依存する。

### 偶然の一致に近いもの: 記法の組み立て

`![](${encodeDestination(…)})`（`imageCompletionTarget.js`）、`![${alt}](${encodeDestination(…)}${rest})`（`referenceUpdater.js`）、`[…](${encodeDestination(…)})`（`articleCompletionTarget.js`）。形は似ているが、新規挿入・既存の書き換え・リンクと文脈が違い、コード量も 1 行ずつ。重複としては軽い。ただし R1・R3 のとおり「宛先は必ずエンコーダーを通す」という規則の置き場としては弱い。

### テストの重複

`createImageCompletionTarget({ load: async () => [] })` と期待値 `…my%20photo%20%281%29.png` が複数ファイルに現れる。各テストが自分の対象の振る舞いを独立に固定しているので、偶然の一致として許容。

## 推奨（優先順）

1. アップロード経路（`insertImageMarkdown`）の扱いを決める。同じ問題が残っている（R1）。
2. `#` `?` `\` を含む名前をどうするか決め、対象外ならテストで固定する（R2）。
3. `encodeDestination` の入力が生のパスであることを JSDoc とテストに書く（R4）。
4. `replaceBodyReferences` の照合に名前をつけ、img タグ・frontmatter との扱いの違いをコメントで残す（R6、匿名の処理）。
5. img タグのエンコード済み `src` と、直書きの宛先での抽出をテストに足す（R7）。
