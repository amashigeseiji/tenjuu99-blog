# external-template 実装レビュー

- 日付: 2026-12-30
- 対象: 未コミットの作業ツリー
  - 変更: `lib/config.js`, `lib/dir.js`
  - 新規: `lib/templateDesignationReader.js`, `lib/templateSetFetcher.js`, `lib/templateSourceReader.js`, `lib/configComposer.js`, `lib/sourceOverlayer.js`
  - 新規テスト: `tests/ssg-core/` の 5 ファイル、`tests/acceptance/external-template.spec.ts`
- 根拠: コード・テスト・diff のみ（設計資料・計画資料・ドキュメントは読んでいない）。テストは実行していない。
- 周辺として読んだ既存コード: `lib/publishing/gitHubConnection.js`, `lib/publishing/credential.js`, `lib/publishing/publicationMeansResolver.js`, `lib/helper.js`, `lib/watcher.js`, `bin/server`, `bin/dev-server`, `bin/generate`

## 総評

5 つの新規モジュールは小さく（12〜79 行）、名前と JSDoc から「指定を読む → 置き場を読む → 取り寄せる → 設定を合わせる → 重ねる」という流れが読み取れる。単体で読む限りは理解しやすい。

弱いのは、モジュールをつなぐ側（`lib/config.js` のモジュール直下と `lib/dir.js` の `cache()`）である。機能の中心になる判断がここに名前なしで置かれており、単体テストが届いていない。

- 取り寄せを起動時（import 時）に行う判断
- 取り寄せに失敗したときの方針
- パッケージ → テンプレート一式 → 原稿の重ね順
- テンプレート一式のどの設定項目を採るか

また、取り寄せたテンプレート一式を信頼境界の外から来るものとして扱う防御が、設定の合成にも資材の重ね合わせにもほとんど無い。次の三つは、マージ前に方針を決めるべきリスクと考える。

1. テンプレート一式の `blog.json` が、`publish`・`src_dir`・`dist_dir`・`url_base` などサイト固有であるべき項目まで注入できる（R1）。
2. `.cache` を掃除しないため、テンプレート一式から消えたファイルや、指定を外したあとのテンプレートがビルドに効き続ける（R2）。
3. import 時にネットワーク越しの取り寄せを行い、失敗するとプロセスが起動しない。dev-server では原稿を保存するたびに全ファイルを再取得する（R3, R4）。

## 1. 理解が容易か

### 良い点

- **データの形が型として先に示されている。** `TemplateDesignation`（`templateDesignationReader.js` 5〜6 行）は `means` を判別子にしたユニオン、`TemplateSet`（`templateSetFetcher.js` 8〜11 行）は `{ dir, config }` で、これだけで概念の輪郭がつかめる。
- **`lib/config.js` の追加部分（29〜47 行）は 20 行弱で、上から読めば全体の流れが分かる。** 「指定が無ければ null でこれまでどおり」という後方互換の方針が、コメントとコードの両方で一貫している。
- **`refresh` の JSDoc が性質を正確に述べている。** 「読み終えてから入れ替えるので、読めなかったときは前のものが残る」（`templateSetFetcher.js` 54〜56 行）とあり、実装（63〜73 行）と一致する。
- **テストの describe / it 名が「〜できる」「〜しない」の文になっている。** 仕様の一覧として読める。

### 悪い点

- **`fetch` という export 名がグローバルの `fetch` と衝突している**（`templateSetFetcher.js` 46 行）。同じ機能の中で `ReadOptions.fetch` は「通信の関数」（`templateSourceReader.js` 11 行）を意味するため、同じ名前が二つの意味で使われている。`templateSetFetcher.test.js` 6 行の `import { fetch, ... }` は、テストファイル内でグローバル `fetch` を隠してしまう。
- **`read` が二つある。** `templateDesignationReader.read` と `templateSourceReader.read` で、利用側は毎回 `as readTemplateDesignation` / `as readSource` と別名を付けている。別名を付けないと読めないなら、export 名の情報量が足りない。
- **`fetch` と `refresh` の関係が export からは分からない。** 本番コードが使うのは `refresh` だけで、`fetch` はテストと `refresh` の内部からしか呼ばれない。`fetch` は既存の取り寄せ先を掃除しないため、古いファイルが残る。「消えたものは残らない」という性質は `refresh` にしか無く、弱い方の操作が公開 API として残っている。
- **`sourceOverlayer.js` は名前が約束するものと中身が釣り合っていない。** 中身は `fs.cpSync` 1 行で、JSDoc に説明文が無い。この機能の要である「原稿より先に重ねる」という順序は、このモジュールではなく `lib/dir.js` 75〜79 行のコメントにある。「重ね合わせ」の概念を探して `sourceOverlayer.js` を開いても答えは見つからない。
- **`lib/config.js` のコメントと挙動が食い違う。** 38 行に「指定が壊れている・置き場に届かないときは、黙って進めず誤りにする」とある。しかし 20〜27 行では、サイトの `blog.json` の JSON が壊れていると `console.log(e)` だけで `siteConfig = {}` になる。その結果「指定なし」として、テンプレートなしのビルドに進んでしまう。指定そのものの形の誤りは例外になるが、指定を含むファイルの誤りは黙って通る。
- **`template_source` と既存の `template` の区別が分かりにくい。** `templateDesignationReader.js` 16 行の「設定の `template` とは別の項目」という注記は `@param siteConfig` の行の続きに紛れている。そのうえ関数内のローカル変数名は `template`（20 行）で、注記が避けようとしている混同を変数名が再現している。
- **GitHub の既定値が複数の場所に分かれている。** ブランチ既定値 `'main'` は `templateSourceReader.js` 42 行、`api_base` → `apiBase` の読み替えは 43 行、owner / repo の必須検査は `templateDesignationReader.js` 27 行にある。「GitHub の指定の正規化」を一か所で読むことができない。

## 2. 拡張が容易か

### 変更の入れ場所が見えるもの

| 変更 | 触る場所 |
|---|---|
| 合成の規則を変える（採らない項目を増やすなど） | `configComposer.compose` の 1 関数 |
| 取り寄せ先の場所を変える | `defaultTemplateSetLocation` の 1 関数 |
| テンプレート一式の設定ファイル名を変える | `TEMPLATE_SET_CONFIG_FILE` |

### 触る面が広いもの

- **置き場の種類を増やす（例: URL の tarball、npm パッケージ）場合、5 か所を触る。**
  1. `TemplateDesignation` の typedef
  2. `templateDesignationReader.read` の if 連鎖（22〜38 行）
  3. 「二つ書かれています」の検査（22 行）。`github && path` の組み合わせを直書きしているので、3 種類目からは組み合わせを列挙し直すことになる。
  4. 末尾のエラーメッセージ（38 行）。「github か path」と種類を文面に埋め込んでいる。
  5. `templateSourceReader.read` の if 連鎖（70〜78 行）と新しい読み取り関数

  周辺の `lib/publishing/publicationMeansResolver.js` は、同じ種類の問題（手段名 → 組み立て）を `registry` という表で解いている。今回の実装はその形を踏襲していない。

- **版の固定（タグ・コミット指定）を足す場合、`branch` 前提を崩す必要がある。** `templateDesignationReader.js` 26 行は `owner, repo, branch, api_base` だけを取り出し、未知のキー（`ref`、`tag` など）は黙って捨てる。`gitHubConnection.readCurrentVersion` は `ref/heads/${branch}` 固定なので、読み取り側も変更が要る。

- **取り寄せのキャッシュ（HEAD が変わっていなければ再取得しない）を入れる場所が無い。** `readGitHub` は `version.id`（コミット）を読んでいるが、どこにも残さない。`TemplateSet` に版の情報が無いため、足すには `readSource` の戻り値（現在 `void`）、`TemplateSet`、`refresh` を変えることになる。

- **取り寄せ失敗時のフォールバック（前回の一式で続行する）は、利用側を作り直す必要がある。** `refresh` は前回分を残す性質を持っているが、`lib/config.js` 41 行は例外をそのまま伝播させるだけで、残った一式を使う経路が無い。受け入れテストのシナリオ 5 が `test.fixme` なので、ここは未着手と読める。

- **重ねる対象を絞る（`template/`、`css/`、`helper/` だけにするなど）場合。** `overlay` を変えれば済むが、現状 `overlay` は「全部写す」以外の概念を持たない。許可する範囲をどこで定義するか（`TemplateSet` か、`overlay` の引数か）が未定である。

- **`lib/config.js` が設定の葉モジュールでなくなった。** これまで依存ゼロだったが、今回の変更で次の依存を持つ。

  `config.js` → `templateSetFetcher` → `templateSourceReader` → `publishing/gitHubConnection`, `publishing/credential`

  コアの設定読み込みが publishing 層に依存する向きになった。現時点で循環は無い（`lib/publishing/` は `config.js` を import していない）。ただし将来 publishing 側が `config.js` を import すると、top-level await を含む循環になる。

## 3. ロバストか

### 良い点

- **`refresh` は `.incoming` に取り寄せてから入れ替える**（`templateSetFetcher.js` 63〜72 行）。失敗時は `.incoming` を消して前回分を残し、開始時にも前回の残骸を消す。失敗のテストもある（`templateSetFetcher.test.js` 99〜110 行）。
- **取り寄せた `blog.json` の JSON が壊れている場合も、入れ替え前に検出される。** `fetch` の中の `toTemplateSet(incoming)` で例外になるためである。ただしこれは副次的な結果で、テストは無い。
- **`readGitHub` はリポジトリ内のパスが写し先の外に出ないか検査している**（`templateSourceReader.js` 50〜51 行）。
- **`readLocal` は置き場が存在するかとディレクトリであるかを確かめ、`.git` を除外する**（21〜28 行）。worktree の `.git` ファイルも `src !== gitDir` で除外される。
- **`compose` は入力を書き換えない。** テンプレート一式側の `template_source` を捨てるので、指定の連鎖や乗っ取りは防がれる。
- **`templateDesignationReader.read` は「指定なし」と「指定はあるが不正」を区別している。** 黙って握りつぶさない。

### リスク・ネガティブな点

#### R1（高）: テンプレート一式の `blog.json` が、サイト固有であるべき設定を注入できる

`configComposer.compose`（13〜14 行）が除くのは `template_source` だけで、残りは全部採る。サイト側に項目が無ければテンプレート側の値が有効になる。

- **`publish`**: サイト側に `publish` が無いコンテンツルートでは、テンプレート一式が書いた公開先がそのまま使われる。`packages/editor/server/publish.js` 66 行が `config.publish` を公開手段の解決に渡しているためである。作成者の原稿が、作成者のトークンで、テンプレート制作者の指定したリポジトリや `api_base` に送られうる。
- **`src_dir`, `dist_dir`, `url_base`, `distribute_raw`, `allowedSrcExt`**: これらも同様に注入できる。

受け入れテストは `TEMPLATE_TIED_KEYS = ['helper', 'packages', 'hooks', 'categories']`（29 行）と、テンプレートに結びつく項目を明示している。つまり意図は許可リストなのに、実装は拒否リスト（1 項目）になっている。

#### R2（高）: `.cache` が掃除されず、消えたテンプレートが効き続ける

`cache()`（`lib/dir.js` 34〜87 行）は `.cache` へ `cpSync` で上書きするだけで、削除は行わない。`lib/` と `bin/` を `rmSync` で検索したが、`.cache` を消す処理は見つからなかった。

そのため、`refresh` が保証する「置き場から消えたものは取り寄せ先にも残らない」は `.blog/template-set` までしか届かない。実際にビルドが読むのは `.cache` である。

- テンプレート制作者が消したテンプレートやヘルパーは、`.cache` に残って使われ続ける。
- `template_source` を外したり別の置き場に切り替えたりしても、前のテンプレートが `.cache` に残る。「指定を外したのに見た目が変わらない」という状態になる。

原稿側の削除にも同じ性質が元からある。ただし今回は「最新に置き換える」ことが機能の約束なので、この食い違いは機能上の欠落になる。テストは `.blog/template-set` 側しか見ていない。

#### R3（高）: import 時にネットワーク I/O と破壊的操作を行う

`lib/config.js` 39〜46 行は top-level await で取り寄せを行う。

- **`config.js` を import する全モジュールが、import 時に取り寄せを起こす。** `lib/` の 7 モジュールと `packages/editor/server/` の 15 エンドポイントが該当する。取り寄せは、ネットワークアクセスと、`.blog/template-set` の再帰削除・再作成を伴う。
- **失敗するとモジュール評価が reject し、プロセスが起動しない。** オフライン、GitHub の障害、レート制限、トークン切れ、指定の誤りのいずれでも同じである。GitHub の置き場を指定した作成者はオフラインで執筆できない。`refresh` が残した前回の一式は使われない。
- **エラーは import 失敗のスタックトレースとして出る。** 作成者に理由を伝える経路が無い（シナリオ 5 が fixme）。
- **`config.js` を import するだけのツールやテストも、`process.cwd()` に `template_source` つきの `blog.json` があれば同じ副作用を起こす。**

#### R4（中）: 再取得の量と頻度

- **`readGitHub`（47〜55 行）は 1 ファイル 1 リクエストを直列で発行する。** HEAD が前回と同じでも全ファイルを再取得する。
- **`bin/dev-server` は親プロセスと子プロセスで 2 回取り寄せる。** 親が `lib/dir.js` を import し、子（`bin/server`）も import するためである。
- **dev-server は `srcDir` の変更のたびに子を再起動する**（`bin/dev-server` 15〜21 行）。原稿を 1 回保存するたびに「ファイル数 + 3」リクエストが飛ぶ。数十ファイルのテンプレートなら、執筆中に GitHub のレート制限（R3 の起動不能）に達しうる。再起動のたびにプレビューが取り寄せの完了を待つことにもなる。
- **ローカルの置き場は `.git` 以外を全部写す。** 置き場に `node_modules`、`.cache`、`dist` があれば、毎回 `.blog/template-set` と `.cache` の両方に複製される。

#### R5（中）: 重ねる範囲に制限が無い

`overlay` は一式の全ファイルを `.cache` に写す（`sourceOverlayer.js` 11 行）。

- **テンプレートのリポジトリに `pages/` があると、そのページが作成者のサイトのページになる。** サンプル記事などが該当する。
- **`server/` があると、サーバーのエンドポイントとして載る。**
- **`README.md`、`.github/`、`package.json`、`blog.json` も `.cache` 直下に入る。**
- **`packages/` は `.cache/packages` に写るが、パッケージとしては有効にならない。** パッケージ解決は `${srcDir}/packages` と本体の `packages` しか見ない（`lib/dir.js` 47, 60 行）。テンプレート一式が独自パッケージを同梱しても無視され、`blog.json` の `packages` に名前を書いても警告が出ない。
- **一式の配置が期待どおりかを確かめていない。** 期待は直下に `template/` などがある形だが、間違った階層を指定すると、何も重ならないまま無言で進む。

#### R6（中）: 取り寄せたコードの実行と、版が固定されないこと

`helper/*.js` と hooks は、`lib/helper.js` 18 行の `import()` で作成者のマシン上で実行される。置き場はブランチの先頭を毎回追う。したがって、テンプレート制作者（またはそのリポジトリへ書き込める者）の変更は、次に開いた時点で、作成者のトークンが置かれたディレクトリの中で、レビューなしに実行される。

これは機能の性質上ある程度は避けられない。しかし固定の手段（コミットやタグの指定）が無く、R1 と合わさると影響が大きい。

#### R7（中）: GitHub の公開リポジトリでも認証情報が必須

`gitHubConnection.call` は、トークンが無いと `noCredential` で失敗する。公開手段が `git` の作成者や、公開を使わない作成者が公開のテンプレートリポジトリを使うだけでも、`.blog/credentials.json` が要る。

読み取りに使うのは、公開用と同じ `means: 'github'` のトークンである（`templateSourceReader.js` 44 行）。そのため、書き込み権限つきのトークンが、テンプレートの置き場の `api_base` にも送られる。

#### R8（中）: サイトの `blog.json` が壊れていると、黙ってテンプレートなしで進む

「理解が容易か」で述べたとおりである（`lib/config.js` 20〜27 行）。もともとあった「握りつぶして既定値で続行」の方針が、新しい「黙って進めない」の方針と同じモジュールに並んでいる。壊れ方によって結果が正反対になる。

#### R9（低〜中）: ローカルの置き場の境界

- **`path` がコンテンツルート自身や祖先を指すと、`cpSync` の内部エラーになる。** 例は `"."` や `".."` で、写し先 `.blog/template-set.incoming` が置き場の内側に入るためである。エラーは「自分自身の下位へは複製できない」という内容で、指定の誤りだとは伝わらない。
- **`~` は展開されない。**
- **絶対パスは共有される `blog.json` に書かれる。** 別のマシンでは「置き場が見つかりません」になる。機能の性質だが、検査も案内も無い。
- **置き場の中のシンボリックリンクはリンクのまま写る。** 相対リンクが置き場の外を指していると、写し先で切れるか別の場所を指す。

#### R10（低）: `templateDesignationReader.read` の検査の粗さ

- **型の検査が無い。** `owner` / `repo` は真偽値としての検査だけで、数値やオブジェクトも通る。`branch` と `api_base` も同様である。
- **`template_source: "owner/repo"` のような文字列は、末尾の汎用エラーになる。** 動作としては正しいが、テストが無い。
- **`{ github: {...}, path: "" }` は GitHub の指定として通る。** 「二つ」の検査が真偽値によるためである。
- **未知のキーは黙って無視される。** 例えば `barnch` と打ち間違えると、`main` が読まれる。

#### R11（低）: `refresh` の入れ替えは原子的でない

`rmSync(destination)` と `renameSync` の間（71〜72 行）でプロセスが落ちると、取り寄せ先が無い状態になる。dev-server は子を SIGINT で止めるので、起こりうる。次回の起動で取り寄せ直すので、実害は小さい。

現状、同じ `.incoming` を複数プロセスが同時に使う経路は無い。親の取り寄せが終わってから子を起動するためである。ただしこれは構造で保証されているわけではなく、起動の順序に依存している。

#### R12（低）: GitHub の読み取りの細部

- **ファイルのモード（実行属性）は捨てられる。**
- **シンボリックリンクの blob は、リンク先のパスを内容に持つ通常ファイルとして書かれる。**
- **写し先の外に出るパスは黙ってスキップされる**（51 行）。ログもテストも無い。
- **大きなリポジトリでは `truncated` で全体が失敗する。**

### テストのカバレッジのリスク

- **`lib/config.js` の配線に単体テストが無い。** 指定 → 取り寄せ → 合成 → 代入の流れは、受け入れテスト（Playwright、GitHub の置き場だけ）でしか通らない。ローカルの置き場を `config.js` 経由で通すテストは無い。
- **「原稿の側が優先される」が本番の経路で検証されていない。** `sourceOverlayer.test.js` 40〜52 行は、テスト自身が `overlay` のあとに `fs.cpSync(srcDir, staging)` を呼んでいる。確かめているのは `cpSync` の上書きの性質であり、`lib/dir.js` の `cache()` がこの順序で呼ぶことではない。`cache()` の順序を入れ替えてもこのテストは通る。受け入れテストの作成者はテンプレートのファイルを持たないので、上書きの場面は通らない。
- **パッケージとテンプレート一式の優先順はどのテストにも現れない。** `lib/dir.js` 76 行のコメントに「パッケージのあと」とあるだけである。
- **テストの無い分岐がある。**
  - 既定の認証情報提供者（`templateSourceReader.js` 44 行の `??` の右側）
  - GitHub の失敗系（`noCredential`、`notFound` など）
  - 写し先の外に出るパスのスキップ
  - 壊れたテンプレート側 `blog.json`
  - 未知の `means`（78 行）
- **受け入れテストは直列で状態を共有している。** `mode: 'serial'` で、シナリオ 3 は「シナリオ 2 の v2」に、act-0021 は `v3` に依存する。固定ポート 8220 / 8221 も使う。単独実行や並列実行で壊れやすい。
- **シナリオ 6 は外部の前提に依存する。** リポジトリ直下の `blog.json` と、別途起動しているサーバーを前提にしており、この spec 単体では成立条件が閉じていない。
- **`templateSetFetcher.test.js` は後始末を各 it の末尾の `fs.rmSync(parent)` で行う。** アサーションが失敗すると一時ディレクトリが残る。

## 4. 匿名の処理

名前を持たず、振る舞いとして個別に検査されない処理を数えた。対象範囲のうち、機能の判断を担う匿名処理は 2 か所の配線に集中している。

### 量の概観

| 場所 | 匿名の処理 | 個別の検査 | 判断 |
|---|---|---|---|
| `lib/config.js` 19〜47 行（モジュール直下） | サイト設定の読み込みと失敗の握りつぶし／指定の読み取り／起動時に取り寄せるという判断／失敗を伝播させる方針／合成して既定値に重ねる | なし（受け入れテストのみ） | **正当でない** |
| `lib/dir.js` 75〜79 行（`cache()` の中） | パッケージ → テンプレート一式 → 原稿の重ね順 | なし | **正当でない** |
| `templateSourceReader.js` 39〜46 行 | 指定 → 接続の組み立て（ブランチ既定値、`api_base` の読み替え、既定の認証情報提供者） | 正常系のみ間接的に検査 | 境界線上 |
| `templateSourceReader.js` 48〜55 行 | 版の全ファイルを写すループと、写し先の外へ出るパスのスキップ | スキップは未検査 | スキップの部分は**正当でない** |
| `templateSourceReader.js` 27 行 | `.git` を除く `cpSync` フィルタ | 1 アサーションで検査 | 正当 |
| `templateSetFetcher.js` 63〜72 行 | 仮の場所 → 入れ替えの手順 | 3 テストで検査 | 正当 |
| `templateSetFetcher.js` 31〜35 行（`toTemplateSet`） | 設定ファイルの有無の判定と JSON の解釈 | 正常系 2 件。壊れた JSON は未検査 | おおむね正当 |
| `templateDesignationReader.js` 22〜38 行 | 排他の検査・GitHub の検査と正規化・ローカルの検査が、1 関数の if 連鎖に並ぶ | 6 アサーション | 現状の規模では正当 |
| `configComposer.js` 13 行 | `template_source` の除去 | 検査あり | 正当 |

### 判断の根拠

- **`lib/config.js` のモジュール直下は、この機能でいちばん重い匿名処理である。** いつ取り寄せるか、失敗したらどうするか、どちらを優先して合成するか、指定なしのときの分岐、という機能の方針がすべてここにある。しかしモジュールスコープの文なので、関数として呼べず、差し替えられず、単体で検査できない。`process.cwd()` と実ファイルと実ネットワークに直結している。

  5 つのモジュールが丁寧に分けられている一方で、それらを束ねる「コンテンツルートを開いて設定を得る」操作に名前が無い。R3 と R8 がここに集中しているのは偶然ではない。

  たとえば「コンテンツルートと取り寄せ手段を受け取って `{ config, templateSet }` を返す関数」として名前を持たせれば、ローカルの置き場で配線ごと単体テストできる。

- **`lib/dir.js` の重ね順は、この機能の約束そのものである。** 「原稿の側が優先される」という約束がコメントでしか表現されていない。`sourceOverlayer` という名前のモジュールは作られたが、順序の知識はそこに入っていない。そのため名前とテストが、振る舞いのある場所からずれている。

  `cache()` は既存の匿名的な手続きで、`alreadyCached` とモジュール import 時の実行を伴う。そこへ 1 段足した形なので、既存の構造の制約を受けている面はある。

- **写し先の外へ出るパスのスキップ**（`templateSourceReader.js` 51 行）は安全のための処理である。名前もテストもログも無いので、将来のリファクタリングで消えても気づけない。

- **private 関数の `readLocal`、`readGitHub`、`toTemplateSet` は名前を持ち、公開関数を通して検査されている。** これは妥当である。`.git` のフィルタや入れ替え手順のような数行の処理も、テストが振る舞いを押さえているので、匿名のままで問題ない。

## 5. 範囲内の重複

### 本質的な重複

1. **GitHub 接続の組み立て**
   - どこ: `templateSourceReader.js` 39〜46 行と、範囲外の既存コード `lib/publishing/publicationMeansResolver.js` の `registry.github`
   - 何が同じか: owner / repo、`branch ?? 'main'`、`api_base` → `apiBase` の条件つき展開、`credentialProvider ?? createCredentialProvider({ location: defaultCredentialLocation(...), means: 'github' })`、`fetch` の条件つき展開が、行単位でほぼ同一である。owner / repo の必須検査も、`templateDesignationReader.js` 27 行と resolver の両方にある。
   - 判断: 本質的。両方とも「`blog.json` に書かれた GitHub のリモートの識別から接続を作る」という同じ知識である。既定のブランチや認証情報の置き場所を変えるときは、両方を直すことになる。片方は範囲外だが、今回の実装が複製を作った側である。

2. **`.cache` への層の重ね合わせ**
   - どこ: `lib/dir.js` 58 行（本体パッケージ）、71 行（利用者パッケージ）、80 行（原稿）、`sourceOverlayer.js` 11 行（テンプレート一式）
   - 何が同じか: 「ある層のディレクトリをビルドの材料の場所へ `cpSync` で重ねる」操作が 4 回ある。
   - 判断: 本質的。4 つは同じ「層」の概念の実体だが、名前を持つのは今回足した 1 つだけである。順序という肝心の知識はどこにも属していない。既存の 3 つは今回の変更より前からあるが、4 つ目を別モジュールにしたことで、不揃いが目立つようになった。

3. **`blog.json` を読んで JSON として解釈する処理**
   - どこ: `lib/config.js` 20〜27 行（サイト側）と、`templateSetFetcher.js` の `toTemplateSet`（32〜33 行、テンプレート側）
   - 何が同じか: 「存在すれば読み、JSON として解釈し、無ければ空」という同じ操作である。ファイル名も、片方は `'/blog.json'` の直書き、片方は定数 `TEMPLATE_SET_CONFIG_FILE` になっている。
   - 違い: 失敗時の方針だけが逆である。サイト側はログを出して空にし、テンプレート側は例外にする。
   - 判断: 本質的。同じ形式の設定ファイルの読み込みであり、方針の差（R8）は意図されたものというより、重複の結果に見える。

4. **`refresh` の中で `toTemplateSet` を 2 回呼んでいる**
   - どこ: `templateSetFetcher.js` 66 行（`fetch` 経由で `incoming` に対して。戻り値は捨てる）と、73 行（`destination` に対して）
   - 何が同じか: 同じ `blog.json` を 2 回読んで解釈している。
   - 判断: 本質的だが軽微。1 回目は検証として役に立っているが、その意図はコードに書かれていない。`fetch` を「読んで一式にする」公開操作として残したことの副作用である。

5. **テストの「パス → 内容の表からディレクトリを作る」ヘルパー**
   - どこ: `templateSourceReader.test.js` の `makeDir`（14〜21 行）、`sourceOverlayer.test.js` の `makeDir`（14〜21 行）、`templateSetFetcher.test.js` の `writeFiles`（14〜19 行）
   - 何が同じか: 最初の二つは一字一句同じである。三つ目はループの本体が同じで、`mkdtemp` を呼び出し側に出しただけである。
   - 判断: 本質的。同じ機能のテスト 3 ファイルが同じフィクスチャを必要としている。範囲外の受け入れテストは `tests/publishing/fixtures/` を使っており、置き場所の前例はある。

6. **受け入れテストの中の操作の手書き**
   - どこ: `external-template.spec.ts`
   - 何が同じか:
     - 「`/preview` の POST を待ってテキストを入力する」が、`writeAndReadPreview`（129〜137 行）のほかに 316〜320 行と 345〜349 行で手書きされている。
     - 「公開ボタンを押して『公開しました』と `data-status` を確かめる」が、245〜247 行、289〜290 行、367〜371 行に現れる。
     - 「`mkdirSync` して `writeFileSync` する」が、`writeArticle` と `publishFromOtherMachine` にある。
   - 判断: プレビューと公開は本質的な重複で、同じ利用者の操作である。ただしシナリオ 6 は接続先が別（`BASE` ではなく既定の baseURL）なので、ヘルパーが `BASE` を固定していることが再利用を妨げている。`mkdirSync` と `writeFileSync` の対は偶然に近い。

### 偶然の一致（まとめなくてよいもの）

- **`...(x ? { x } : {})` の条件つき展開**: `templateDesignationReader.js` 32 行と `templateSourceReader.js` 43, 45 行。JavaScript の慣用形で、知識の重複ではない。ただし `branch` と `api_base` を「あれば載せる」処理を 2 段続けている点は、上の 1 の一部として解消しうる。
- **`typeof template === 'object'` の 3 回の繰り返し**: `templateDesignationReader.js` 22, 25, 35 行。同じガードだが、数行の関数の中の話で、早期に 1 回判定すれば消える程度である。
- **`fs.rmSync(incoming, ...)` の 2 回**: `templateSetFetcher.js` 64, 68 行。開始前の掃除と失敗時の掃除で、目的が違う。
- **`.blog` という場所の直書き**: `defaultTemplateSetLocation`、`defaultCredentialLocation`、`defaultSyncBaseLocation` の 3 か所で、範囲内は 1 つ。「手元だけに残る場所」という同じ概念なので、厳密には本質的である。ただし各 1 行で、変わる見込みも小さい。
- **`const rootDir = process.cwd()`**: `lib/config.js` と `lib/dir.js`。今回の変更より前からある。

## 6. 推奨（優先順）

1. **`compose` を許可リストにする（R1）。** テンプレート一式から採る項目（`helper`、`packages`、`hooks`、`categories` など）を明示する。少なくとも `publish`、`src_dir`、`dist_dir`、`url_base` を採らないようにする。
2. **`.cache` に古いテンプレートが残る問題に方針を付ける（R2）。** テンプレート一式を重ねる前に `.cache` の該当の層を掃除するか、重ねた一覧を記録して差分を消す。あわせて、重ねる範囲を限定する（R5）。
3. **`lib/config.js` の配線に名前を付けて関数にし、ローカルの置き場で単体テストする。** 失敗時の方針（前回の一式で続行するか、理由を出して止まるか）をそこで決める（R3、シナリオ 5）。サイトの `blog.json` が壊れているときの扱いも、同じ場所でそろえる（R8）。
4. **GitHub の再取得を抑える（R4）。** 取り寄せ先に版（コミット）を記録し、同じなら取り寄せを省く。少なくとも、dev-server の子の再起動では取り寄せ直さない。
5. **重ね順を検査できる形にする。** 層の並びをデータまたは名前つきの関数にして、「原稿 > テンプレート一式 > パッケージ」をテストで固定する。
6. **GitHub 接続の組み立てを `publicationMeansResolver` と共有する。** 読み取り専用のトークンや公開リポジトリの無認証読み取りを扱うかどうかも決める（R7）。
7. **名前を整理する。** `fetch` → 取り寄せを表す別名、`read` ×2 → 対象が分かる名前。`fetch` は非公開にするか、`refresh` と一本化する。
8. **テストのフィクスチャ（`makeDir` / `writeFiles`）を共通の場所に置く。**


---

## 2026-12-31 レビュー（届かないときの扱い）

対象: テンプレートの置き場に届かないときの扱い（`lib/templateSourceReader.js` / `lib/templateSetFetcher.js` / `lib/config.js` / `bin/server` / `bin/generate` / `packages/editor/server/get_template_set_availability.js` / `packages/editor/js/templateSetAvailabilityNotice.js` / `editor.js` / `editor.html` / `editor.css` と、対応するテスト）。
根拠はコード・テスト・diff のみ。対象の単体テスト 4 ファイルは直列実行で 45 件すべて通過（受け入れテストは未実行）。

### 総評

誤り → 理由の種類（`unreachableReason`）→ 取り寄せ状態（`open`）→ 使う側の方針（`bin/*`）→ 画面の言葉（`noticeFor`）という一本の流れに分かれており、lib 側の中核（分類と状態決定）は名前を持ち、単体テストで個別に検査されている。ここは良い。

一方で、**「届かないときにどうするか」という方針そのものが、名前もテストも持たないエントリーポイントのトップレベル文に置かれている**。`bin/generate` の停止は対象範囲のどのテストからも検査されておらず、`bin/server` の停止は「最後の出力行が理由になる」という暗黙の契約に依っている。また `lib/config.js` が「届かなくても止まらない」に変わったことで、**方針を自分で書かない使う側は黙ってテンプレートなしで進む**ようになった（安全側の既定が失われた）。

### 1. 理解が容易か

良い点

- `lib/templateSetFetcher.js` の `TemplateSetAvailability` typedef が 3 状態（latest / previous / none）と理由の関係を一か所で説明している。`open` の JSDoc も「届かないこと以外の誤りはそのまま誤り」まで書いてあり、実装（`reason === null` なら再送出）と一致する。
- `lib/templateSourceReader.js` の `unreachableReason` は 3 行で、`REASON_BY_CONNECTION_ERROR_KIND` の表と合わせて読めば分類の全体が分かる。
- `fetchedVersion` を `fetchedRecord` の上に載せ直したのは、「前に取り寄せた一式として使えるか」と「版が同じか」を分けて読めるようにしている。
- `lib/config.js` のコメントが「ここでは止まらない。その先は使う側が決める」と責務の移動を明示している。

読みにくい点

- **`bin/server` が `packages/editor/js/templateSetAvailabilityNotice.js`（ブラウザ向けのモジュール）を import している。** CLI が、エディタパッケージのブラウザ側 JS から文言を取ってくる依存は初見では意外で、`noticeFor` の JSDoc（「エディタの画面ではなく、開けなかったことを伝える場所に出る」）を読まないと繋がらない。`STATE_TEXT.none` はブラウザでは決して使われない文言で、ブラウザ向けファイルに置かれている理由がコードの構造からは読めない。
- **`bin/server` が `lib/server.js` と `lib/generate.js` を動的 import に変えた理由が書かれていない。** 一方 `bin/generate` は `lib/generate.js` を静的 import のまま（＝停止の判定より前にモジュールグラフ全体が評価される）。同じ「判定してから進む」形なのに二つの書き方があり、どちらが必要でどちらが偶然かが読み取れない。
- **`templateSetAvailability` は「いまの」状態と説明されているが、実際はプロセス起動時の一度きりのスナップショット**（`lib/config.js` のトップレベル await）。`get_template_set_availability.js` の JSDoc も「いまの」と書く。通信が回復しても開き直すまで表示は変わらない（受け入れテストのシナリオ 5 もその前提）。
- `detail` の位置づけが揺れている。typedef では「記録用。作成者には見せない」だが、`bin/generate` はこれをそのまま `console.error` で出す。`bin/generate` の利用者が「作成者」でないのかどうかはコードからは分からない。
- `bin/generate` の文言は `state` が `previous` でも `none` でも「届かないため、ビルドを止めました」で、前の一式が手元にあるのに止めたのかどうかが出力から区別できない。

### 2. 拡張が容易か

- **届かない理由を 1 種類足すとき**: `UnreachableReason` typedef → `REASON_BY_CONNECTION_ERROR_KIND` → `REASON_TEXT` → テストの `REASONS` 配列、の 4 か所。サーバー側とブラウザ側で共有する定義が無いので、足し忘れは型でも実行時でも検出されない。ただし `noticeFor` が未知の理由を `other` に落とす（テストあり）ので、足し忘れても壊れはしない。妥当な防御。
- **新しい置き場の種類（means）を足すとき**: その置き場の誤りを `unreachableReason` の `instanceof` 分岐に足す必要がある。足し忘れると「届かない」ではなく「プログラムの誤り」として `lib/config.js` の import ごと落ちる。分類が「誤りのクラスの列挙」なので、置き場ごとに `read` / `currentVersion` / `unreachableReason` の 3 か所を揃える形になる。
- **新しい使う側（エントリーポイント）を足すとき**: ここが最も弱い。停止の方針は `bin/server`（`none` なら止まる）と `bin/generate`（`latest` 以外なら止まる）にそれぞれ直書きで、共有の関数が無い。新しい使う側が判定を書かなければ、`none` のとき `config` はサイト固有の設定だけで組まれ、テンプレートなしのまま進む。
- **状態を 1 つ足すとき**（例: 取り寄せ中、期限切れ）: typedef、`open`、`answer` の JSDoc、`noticeFor` の JSDoc と `STATE_TEXT`、`bin/server`、`bin/generate` の条件式。状態の文字列リテラルが 5 ファイルに散っている。
- 画面側は `initTemplateSetAvailabilityNotice({ el, fetch })` と依存を注入する形で、差し替え・検査がしやすい。`editor.js` への差し込みは 2 行で、触る面は小さい。

### 3. ロバストか

壊れにくい点

- `open` は届かないこと以外の誤りを飲み込まない（未知の means のテストあり）。
- `fetchedRecord` が指定の一致を確かめるので、別の指定で取り寄せた一式を「前のまま」として使わない（テストあり）。`refresh` が記録を先に消してから入れ替える既存の順序と合わせ、入れ替え途中で止まった取り寄せ先を「前のまま」と誤認しない。
- `initTemplateSetAvailabilityNotice` は取得失敗・非 200・`el` が無い場合のいずれも黙って何もせず、`editor.js` 側で await していなくても未処理の reject を出さない。
- `answer` が `detail` を落とすので、プログラムの誤りの文がブラウザに出ない（テストあり）。

リスク

1. **`lib/config.js` を import する使う側の既定が「黙ってテンプレートなし」になった。** 以前は届かなければ import が失敗した。いまは `none` でも `Object.assign(config, siteConfig)` で進み、`none` のときは `lib/config.js` 自身は何も記録しない（`previous` のときだけ `console.log`）。`bin/server` と `bin/generate` 以外で `lib/generate.js` 等を直接使う経路（ライブラリとしての利用、テスト、将来のコマンド）は、気づかずに見た目の崩れたサイトを作る。
2. **`bin/generate` の停止に検査が無い。** 対象の単体テストにも受け入れテストにも `bin/generate` を通る箇所が無い。条件式（`!== 'latest'`）を取り違えても、文言に `undefined` が入っても、どのテストも落ちない。公開物を作る経路で「古い・テンプレートなしのサイトを黙って作らない」という保証が、検査されないトップレベルの 4 行だけに載っている。
3. **`bin/server` の「最後の出力行が理由になる」は暗黙の契約。** 受け入れテストは `output.trim().split('\n').pop()` で検査するが、この契約を守る仕組みはコードに無い。`console.error` の後に何か（警告、終了時のログ）が出れば崩れる。実際 `bin/dev-server` 経由では、子の終了後に親が `process exit: 1, SIGNAL: null` を出すので最後の行は理由ではなくなり、親は見張りを続けたまま残る。
4. **`bin/dev-server` 経由では取り寄せが二重に走る。** 親が `lib/config.js` を import（`templateSourceLocation` のため）した時点で `open` が走り、子の `bin/server` でもう一度走る。届かないときは `previous` の `console.log` が二度出る。親は状態を見ないので、`none` でも子を起動しては落とす。
5. **`console.error` 直後の `process.exit(1)`。** 出力先がパイプのとき、書き込みが非同期になる環境では最後の行が欠ける余地がある（未検証。この環境の受け入れテストは実行していない）。「最後の出力が理由になる」契約に直結するので、`process.exitCode` を設定して自然終了させるほうが安全。
6. **分類から漏れる「届かない」がある。** 手元の置き場で `readLocal` の `fs.cpSync` が権限などで失敗した場合、`unreachableReason` は `null` を返し、`lib/config.js` の import ごとスタックトレースで落ちる。前に取り寄せた一式があっても使われない。「置き場はあるが読めない」は GitHub なら `other` になるのに、手元の置き場では誤り扱いで、対称でない。
7. **`rateLimited` が `other` に落ちる。** `GitHubConnectionError` の元の文には「しばらく待ってからやり直してください」があるが、`REASON_TEXT.other` は「読み取れませんでした」だけで、作成者が取れる行動が消える。`api` / `remoteAdvanced` と同じ扱いで、検査されているのは 500 の場合のみ。
8. **表示が切れる。** `.footer-left` は `white-space: nowrap` + `text-overflow: ellipsis` で、通知文は 2 文（60〜90 字程度）。フッターは `font-size: 0.75em` で右側に操作フィードバックもある。狭い画面では肝心の理由（括弧の中、後半）が省略され、`title` などで全文を読む手段も無い。受け入れテストの `toContainText` は DOM のテキストを見るので、見た目の省略は検出されない。
9. **`open` の catch 節の中で `toTemplateSet(destination)` が投げうる。** 前に取り寄せた一式の `blog.json` が壊れていると、届かない理由ではなく JSON の構文エラーが外に出る。起こりにくいが、「届かないときは止まらない」という `open` の約束の外側。
10. `#templateSetAvailabilityNotice` は `role="status"` だが、隣の `#operationFeedback` と違い `aria-live` を書いていない（`role="status"` の暗黙値に依存）。色 `#ffb0b0` は直書き（同ファイルでは `var(--…)` が多用されている）。軽微。

### 4. 匿名の処理

名前を持たず、振る舞いとして個別に検査されない処理は、量としては少ない（実装の追加行は約 150 行、うち匿名は 30 行程度）が、**この機能の方針の中心がそこにある**。

| 場所 | 何をしているか | 検査 | 判断 |
|---|---|---|---|
| `bin/generate` トップレベルの if | 最新でなければビルドを止める | なし | **不当。** 公開物を守る方針が無名・無検査。`shouldStopBuild(availability)` のような名前つきの判定にして単体で検査できる |
| `bin/server` トップレベルの if | `none` なら理由を出して止まる | 受け入れテストのみ | やや不当。判定と文言の組み立ては関数にできる。動的 import の理由も名前が無い |
| `lib/config.js` の `if (templateDesignation) { … }` ブロック | `open` の結果を 2 変数に分け、`previous` のとき記録する | なし（モジュールのトップレベル副作用） | 既存の構造の延長で、やむを得ない面がある。ただし `previous` のログ文言と `none` で何も出さない非対称は、ここでしか決まっていない |
| `open` の catch 節（`previous` / `none` の振り分け） | 前の一式の有無で状態を決める | `open` のテスト 5 件で網羅 | 正当。関数全体が一つの振る舞いで、分岐はすべて検査されている |
| `open` 内の `e instanceof Error ? e.message : String(e)` | 誤りから文を取り出す | 間接的（`detail` の中身を検査するテストは無い） | 正当。1 行の定型 |
| `fetchedRecord` の指定の比較（`JSON.stringify` 同士） | 同じ指定かどうか | 「別の指定なら使わない」テストで間接的に | 概ね正当。指定の読み取り器がキー順を固定しているので成立するが、その前提はここに書かれていない |
| `get_template_set_availability.js` の `get` ハンドラー | `answer` を JSON GET に載せる | なし（テストは `answer` と `path` のみ） | 正当。基盤（`createJsonGetHandler`）に載せるだけの 1 式 |
| `initTemplateSetAvailabilityNotice` の「聞けなければ黙る」try/catch | 失敗を握りつぶす | テストあり（3 通り） | 正当 |
| 受け入れテストの偽 GitHub サーバー内の `lookFailure` 分岐 | 届かない状況を作る | — | 正当だが、モジュール変数で状態を切り替えるので、finally で戻し忘れると後続が巻き込まれる |

### 5. 範囲内の重複

| どこに | 何が | 判断 |
|---|---|---|
| `bin/server` と `bin/generate` | 「取り寄せ状態を見て、理由を `console.error` に出し、`process.exit(1)`」という同じ形。条件（`=== 'none'` / `!== 'latest'`）と文言の出どころ（`noticeFor` / `detail`）だけ違う | **本質的な重複。** 同じ「届かないときの方針」の二つの現れで、条件の違いは意図的だが、文言の出どころの違いは意図が読めない。方針を表にして（使う側 → 止まる状態）一か所に置ける |
| `lib/config.js` の `console.log`（previous）／`bin/generate` の `console.error`／`noticeFor` | 同じ出来事（届かなかった）を 3 通りの文で伝える。前 2 つは `detail`、後 1 つは `REASON_TEXT` | 本質的な重複に近い。受け手（記録／作成者）で分けたように見えるが、`bin/generate` がどちら側かが曖昧 |
| 状態の文字列 `'latest' | 'previous' | 'none'` | typedef（fetcher）、`answer` の JSDoc、`noticeFor` の JSDoc、`STATE_TEXT` のキー、`bin/*` の条件式 | 本質的な重複。サーバーとブラウザの境界をまたぐので完全な共有は難しいが、サーバー側（lib と bin と取得口）は定数を共有できる |
| 理由の列挙 | `UnreachableReason` typedef、`REASON_BY_CONNECTION_ERROR_KIND` の値、`REASON_TEXT` のキー、テストの `REASONS` | 本質的な重複。`other` への既定の落とし込みで実害は抑えられている |
| エンドポイントのパス `/template-set-availability` | `get_template_set_availability.js` の `path`、同ファイルの `createJsonGetHandler` の名前、`templateSetAvailabilityNotice.js` の `fetch` 先、テスト 2 か所 | 既存のエンドポイントと同じ慣習（`get_publication_status.js` も同様）。偶然ではないが、範囲内で直す対象ではない |
| `templateSourceReader.js` の `read` と `currentVersion` | means による振り分けと「未知のテンプレートの置き場です」の throw | 前回からある重複。今回 `unreachableReason` が加わり、means ごとの知識が 3 関数に分かれた |
| `tests/ssg-core/templateSetFetcher.test.js` の `open` のテスト群 | 各テスト末尾の `fs.rmSync(parent, { recursive: true })`、`[availability.state, availability.reason]` の取り出し | 偶然に近い定型。ただし後始末が finally / afterEach でないので、アサーションが落ちると一時ディレクトリが残る |
| 受け入れテスト「初めて開くとき」の `spawn(process.execPath, [bin/server], { env: … })` | コンテンツルートを開く既存のヘルパーと同じ起動の組み立て（環境変数の組）をその場で書き直している | 本質的な重複。環境の組み立てが変わると片方だけ古くなる |

### 6. テストについて

- `unreachableReason` は理由 5 種類＋「理由なし」をすべて、実際に `read` を失敗させて得た誤りで検査している。誤りを手で組み立てていないので、分類と発生源の結びつきまで検査できている。良い。
- `open` のテストは 3 状態、別の指定、GitHub の通信断、届かないこと以外の誤りを押さえている。`detail` の内容と、`previous` で `unauthorized` / `noCredential` になる場合は検査していない（分類と状態決定が独立なので実害は小さい）。
- `noticeFor` のテストは文言の断片を正規表現で見る形で、文言の調整に強い。「理由ごとに別の言葉」を `Set` の大きさで見るのは簡潔。
- 受け入れテスト「初めて開くとき」は、前のシナリオが書いた `external-template-s5.md` を読むところから始まる（`before` の取得）。単独では実行できず、シナリオの順序に依存する。
- **`bin/generate` を通るテストが無い**（3. の 2）。

### 7. リスク・ネガティブな点（重要な順）

1. `bin/generate` の停止（最新でなければビルドしない）が無名・無検査。公開物を守る方針がトップレベルの 4 行だけに載っている。
2. `lib/config.js` が止まらなくなり、方針を書かない使う側は `none` でも黙ってテンプレートなしで進む。`none` のとき `lib/config.js` は何も記録しない。
3. 停止の方針が `bin/server` と `bin/generate` に別々に直書きされ、条件・文言の出どころ（`noticeFor` / `detail`）・import の仕方（動的 / 静的）が揃っていない。
4. `bin/server` の「最後の出力行が理由」という契約が暗黙で、`bin/dev-server` 経由では成り立たない（親の出力が後に続き、親は残り、取り寄せも二重に走る）。`console.error` 直後の `process.exit(1)` も出力欠けの余地がある（未検証）。
5. `bin/server`（CLI）がエディタパッケージのブラウザ向け JS（`templateSetAvailabilityNotice.js`）に依存している。`STATE_TEXT.none` はブラウザでは使われない。文言の置き場と使う場所がずれている。
6. フッターの通知は 1 行で省略され、全文を読む手段が無い。理由は文の後半にあるので、狭い画面では理由が見えない。
7. 分類の漏れ: 手元の置き場の読み取り失敗（権限など）は「届かない」にならず import ごと落ちる。`rateLimited` は `other` に落ちて「待ってやり直す」という手がかりが消える。
8. 状態・理由の文字列リテラルが 4〜5 か所に散り、共有の定義が無い（`other` への既定で実害は限定的）。
9. `templateSetAvailability` は起動時のスナップショットなのに「いまの」と説明されている。回復しても開き直すまで表示が残る。
10. テストの細部: `open` のテストの後始末が finally でない、受け入れテストがシナリオの順序と起動手順の書き直しに依存している、`get` ハンドラーと `detail` は検査されていない。

### 8. 推奨（優先順）

1. 「使う側ごとに、どの状態で止まるか」を名前つきの関数（または表）として lib 側に置き、`bin/server` と `bin/generate` はそれを呼ぶだけにする。単体テストで両方の方針を固定する。
2. `none` のとき `lib/config.js` でも記録を残す。可能なら、方針を確かめずに `templateSet` を使う経路で気づけるようにする。
3. 作成者向けの文言（`REASON_TEXT` / `STATE_TEXT`）を、CLI とブラウザの両方から自然に参照できる場所に移すか、少なくとも `none` の文言を CLI 側に寄せる。`bin/generate` の文言も同じ出どころに揃えるかどうかを決める。
4. `process.exit(1)` を `process.exitCode = 1` と自然終了に変えられるか検討し、`bin/dev-server` で子が `none` で落ちたときの振る舞い（親も止まるか、理由を最後に出し直すか）を決める。
5. 通知の全文を読めるようにする（折り返す、`title` を付ける、理由を先に書く、のいずれか）。
6. 手元の置き場の読み取り失敗と `rateLimited` の扱いを決め、`unreachableReason` のテストに足す。
