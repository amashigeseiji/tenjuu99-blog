# コードレビュー: GitHub につなぐ（credential-setup）

- 対象: 作業ツリーの未コミット変更（`lib/github-link/`、`lib/publishing/credentialStore.js`、`packages/editor` のつながり通知・状態エンドポイント、`bin/server`・`lib/server.js`・`AppDelegate.swift` の変更、対応するテスト）
- 根拠: コード・テスト・diff のみ（設計資料・計画資料は読んでいない）。テストは実行していない
- 規模: 実装 約 930 行（新規 9 モジュール + HTML）、テスト 約 1,480 行（単体 10 ファイル + 受け入れ 1 ファイル 7 シナリオ）

## 総評

モジュールの切り方と名前が揃っていて、初見でも設計を辿りやすい実装である。Device Flow の通信・ポーリング・進み具合の保持・画面・起動モードが別々のファイルに分かれ、依存はすべて注入できるので、単体テストは通信もタイマーも使わずに書かれている。

一方で、次の 4 点は直す価値がある。

1. **既定の client ID が空文字**で、設定なしでは機能が動かず、出る文言も原因と合わない（`linkScreenEndpoint.js:113`）
2. **`witnessGrant` が全種類の誤りを握りつぶして期限まで再試行する**ので、回復しない誤りでも最長 15 分「待っています」のままになる（`authorizationFlow.js:55-59`）
3. **`returnLocation` が `/\evil.com` を通す**（オープンリダイレクト。`linkScreen.js:105`）
4. **`/github-link/start` と `/github-link/reopen` に呼び出し元の確認が無い**。`reopen` はつながったかどうかも確かめずにプロセスを起こし直す（`standbyServer.js:23-29`）

## 1. 理解が容易か

**良い点**

- ファイル名が役割そのものになっている。`gitHubAuthorizationClient.js`（GitHub との通信）→ `authorizationFlow.js`（ポーリングと置く判断）→ `linkScreenEndpoint.js`（進み具合の保持と HTTP の答え）→ `linkScreen.js`（画面）と、上から順に読める。
- 組み立てが 1 か所にある。`createContentRootLinkEndpoint`（`linkScreenEndpoint.js:128-149`）を読めば、誰が誰に依存しているかが 20 行で分かる。
- 状態が型として列挙されている（`LinkOutcome`、`GrantResult`、`LinkProgress`、`GitHubLinkState`、`StartupMode`）。GitHub の `error` 文字列は `STATE_BY_ERROR` で 1 回だけ内部の語に変換され、外へ漏れない。
- 「なぜそうするか」がコメントにある（`credentialStore.js:31` の隣に書いて入れ替える理由、`bin/server` の `await generate()` の理由、`linkScreen.js:154` の開き直しを頼まない理由）。

**読みにくい点**

- **開き直しの仕組みが 3 ファイルにまたがる**。`linkScreen.js` の `afterLinked` が `/reopen` に POST → `standbyServer.js` が 202 を返して close → `bin/server` の `reopen` コールバックがシグナルハンドラを外す → `reopenContentRoot` が子プロセスを起こしてシグナルを取り次ぐ。「開いているコンテンツルートでは `/reopen` が 404 になるので、戻るリンクを出す」という分岐は、`lib/server.js` に `/reopen` が無いことに暗黙に依っていて、コードのどこにも書かれていない（`linkScreen.js:159` の `res.status === 202` だけが手がかり）。
- **なぜ子プロセスを起こし直すのかが書かれていない**。`config.js` の `templateSetAvailability` が import 時に決まるから、と推測はできるが、`reopenContentRoot` の JSDoc は「どうやるか」だけを述べている。
- **似た名前で別物が 2 組ある**。`/github-link/progress`（認可フローの進み具合、core の `lib/server.js` が直接出す）と `/github-link-state`（つながりの状態、`packages/editor/server` のハンドラ）。パスが似ているうえ、載せ方も置き場所も違う。
- `obtainLinkCode`（`authorizationFlow.js:35`）は `gate.requestLinkCode()` を呼ぶだけの 1 行で、層としての中身が無い。
- `initLinkScreen`（`linkScreen.js:123-234`）は 110 行の中に 6 つのクロージャがあり、`attempt` の比較が 4 か所に散る。動きを追うには全体を頭に入れる必要がある。

## 2. 拡張が容易か

**入れる場所が見える変更**

| 変更 | 触る場所 |
|---|---|
| つないだ結果・届かない理由の文言 | `linkScreen.js` の `OUTCOME_TEXT` / `REASON_TEXT` / `NOT_FOUND_TEXT` |
| つなげば解ける理由を増やす | `startupModeResolver.js` の `REASONS_SOLVED_BY_LINKING` |
| GitHub の `error` の種類を増やす | `gitHubAuthorizationClient.js` の `STATE_BY_ERROR` |
| 届く先を増やす | `linkChecker.js` の `reachTargetsOf` と `linkScreen.js` の `TARGET_NAME` |
| 認証情報の置き方（Keychain 等） | `place` と `credentialProvider` の注入（`createContentRootLinkEndpoint`） |

**触る面が広くなる変更**

- **つなぐ画面のパスを変える**: `LINK_SCREEN_PATH` は `linkScreenEndpoint.js:31` にあるが、`linkScreen.js` は `/github-link/...` を 5 か所に直書きし（105, 147, 158, 192, 211, 225 行）、`linkNotice.js:8` に同名の定数がもう一つ、`linkScreen.html:21` にも直書きがある。ブラウザ側は lib を import できないという制約は正当だが、`linkScreen.js` の中では定数 1 つにまとめられる。
- **GitHub 以外の手段を足す**: `'github'` という手段名が `linkScreenEndpoint.js:10`（`CREDENTIAL_MEANS`）と `get_github_link_state.js:26`（直書き）に分かれている。ディレクトリ名・パス・文言も GitHub 前提なので、別系統をもう一つ作ることになる。現時点では過剰な一般化をしていない、と読むこともできる。
- **つながったあとの扱いを変える**（例: 開いているコンテンツルートでもテンプレートを取り直す）: クライアントの `afterLinked`、`standbyServer`、`bin/server`、`lib/server.js` の 4 か所に及ぶ。
- **core サーバーへの組み込み**: `lib/server.js` は全リクエストの先頭で `linkEndpoint.answer` を呼ぶ。エディタパッケージを使わないサイトや GitHub を使わないサイトでも `/github-link` が生える。既存の `serverDir` ハンドラ機構（`tryServer.js`）を通らない独自経路なので、次にエンドポイントを足す人がどちらに倣うか迷う。

## 3. ロバストか

**良い点**

- `placeCredential` は隣に書いて `rename` で入れ替え、`0o600` を作成時と `chmod` の両方で掛け、ほかの手段の項目を残す（`credentialStore.js:28-36`）。壊れた JSON からの回復もテストがある。
- `inquiryKey`（device_code）とエラー文は画面に渡さない（`linkScreenEndpoint.js:78`, `failureOf`）。どちらもテストで固定されている。
- やり直しで古い試みの結果が混ざらないよう、サーバーとクライアントの両方に `attempt` の番号がある。
- `deriveLinkState` は通信できないときに状態を決めつけず `null` を返す（`linkChecker.js:56-61`）。
- スタンバイサーバーは 202 を返し終えてから close し、ポートを空けてから `reopen` を呼ぶ。順序がテストで確かめられている（`standbyServer.test.js:54`）。

**リスク・ネガティブな点**

| # | 重さ | 場所 | 内容 |
|---|---|---|---|
| R1 | 高 | `linkScreenEndpoint.js:113`, `132` | `DEFAULT_CLIENT_ID = ''`。環境変数も `github_link.client_id` も無いと `ask` が `'api'` の誤りを投げ、画面には「時間をおいて、もう一度つないでください」と出る。原因は設定の欠落なので、待っても直らない。また `??` で繋いでいるため、`BLOG_GITHUB_CLIENT_ID=''` が設定されていると blog.json の値に落ちない。受け入れテストは環境変数で注入しているはずなので、既定の経路は検査されていない。 |
| R2 | 高 | `authorizationFlow.js:55-59` | `catch { continue }` が誤りの種類を見ない。JSDoc は「通信できなくても続ける」と述べるが、`'api'`（`incorrect_client_credentials`、`device_flow_disabled`、未知の `error`、5xx）でも期限まで黙って再試行する。ログも出ない。`'unreachable'` だけ続け、ほかは投げれば、エンドポイントの `.catch` が `failure` にして画面に出せる。 |
| R3 | 中 | `linkScreen.js:105` | `returnLocation` は `//` を弾くが `/\example.com` を通す。ブラウザは `http:` の URL で `\` を `/` と同じに扱うので、`location.assign('/\\example.com')` は外部へ飛ぶ。`back.href` にも同じ値が入る。テスト（`linkScreen.test.js:143`）にこの形は無い。`new URL(target, origin).origin === origin` で判定するほうが確実。 |
| R4 | 中 | `standbyServer.js:23-29`, `linkScreenEndpoint.js:96` | `POST /github-link/start` と `/reopen` は Origin も Host も見ない。任意の Web ページから `fetch(..., {method:'POST', mode:'no-cors'})` で、進行中の試みを無効にしたり（`attempt++`）、スタンバイサーバーを起こし直させたりできる。`reopen` はつながったかを確かめないので、つながっていないまま呼ばれるたびに 親→子→孫 とプロセスが 1 段ずつ積み上がる。 |
| R5 | 中 | `standbyServer.js:25-28` | `/reopen` が close 完了前に 2 回届くと、`server.close(cb)` の `cb` が両方呼ばれ、`reopen()` が 2 回走る。2 つ目の子は `EADDRINUSE` で終了し、`child.on('exit')` が親を終了させ、1 つ目の子がポートを持ったまま孤児になる。一度きりのガードが無い。 |
| R6 | 中 | `linkScreenEndpoint.js:68-93` | やり直しても前の `witnessGrant` のループは止まらない（中断の手段が無い）。作成者が古いコードのほうで許可すると、古いループが `place` で認証情報を書くが結果は捨てられ、画面は新しいコードの「待っています」のまま時間切れになる。エンドポイントのテスト（`:83`）は `witnessGrant` が偽物なので、この副作用は見えない。 |
| R7 | 中 | `gitHubAuthorizationClient.js:85-87` | `expires_in` と `interval` を検証しない。欠けていると `witnessGrant` の `elapsed + undefined <= ...` が `NaN` 比較で偽になり、1 回も問い合わせずに `'expired'` を返す。 |
| R8 | 中 | `ask`, `deriveLinkState` | `fetch` にタイムアウトが無い。通信が固まると `POST /start` が返らず、画面は「つなぐ」ボタンを隠したまま何も出さない（`begin` は開始中の表示を持たない）。`deriveLinkState` は編集画面を開くたびに GitHub の `/user` を呼ぶ（キャッシュ無し）。 |
| R9 | 中 | `lib/server.js:18` | `await linkEndpoint.answer(...)` が try の外にある。`fs.readFileSync` などが投げると、応答を返さないままリクエストが宙に浮く（スタンバイ側は try で囲んでいる）。 |
| R10 | 低 | `standbyServer.js:37-40` | GET は何でも 302 でつなぐ画面へ送る。開いたままの編集画面からの API の GET や `/favicon.ico` も HTML を受け取る。 |
| R11 | 低 | `standbyServer.js:73` | `proc.exit(code ?? 1)`。子がシグナルで落ちると `code` は `null` で、親は 1 で終わる。親が SIGKILL されると子は残る。 |
| R12 | 低 | `linkScreen.js:144-150` | 開き直しを 300 秒待って開かなくても、そのまま `location.assign` する。子が `stop` で終わった場合、作成者は 5 分待ってから接続エラーを見る。 |
| R13 | 低 | `editor.html` の `<a id="linkNotice" role="status">` | `role="status"` がリンクの役割を上書きする。支援技術にはリンクとして伝わらない。受け入れテストも `getByRole('status')` で掴んで click しており、この形を固定している。 |
| R14 | 低 | `get_github_link_state.js:27` | `targets[0].github.api_base` だけで状態を導く。リモートとテンプレートの置き場で `api_base` が違うと、片方しか見ない。 |
| R15 | 設計判断 | `gitHubAuthorizationClient.js:30`, `credentialStore.js` | スコープは `repo`（読み書きできる全リポジトリ）で、トークンは平文の JSON に置く。コメントに意図はあり、`.blog/` は `.gitignore` にあるが、漏れたときの影響は広い。 |
| R16 | 範囲外の変更 | `bin/server` | `generate()` を `await` するようになった。開き直しのための変更だが、通常の起動も「ビルドが終わるまで待ち受けない」に変わる。大きなサイトでは起動直後に接続できない時間が延びる。 |

## 4. 匿名の処理

名前を持たず、個別に検査されない処理は合わせて 190 行前後ある。大半は組み立てと配線で正当だが、判断を含むものが 4 件ある。

| 場所 | 量 | 内容 | 判断 |
|---|---|---|---|
| `bin/server` トップレベル | 約 40 行 | 起動モードの分岐、`shutdown` の付け外し、`reopen` コールバック | **概ね正当**（合成の根）。ただし「`process.off` してから `reopenContentRoot` がシグナルを付け直す」という受け渡しは 2 ファイルに割れた 1 つの振る舞いで、受け入れシナリオ 1 が通ることでしか確かめられない。 |
| `linkScreen.js` `initLinkScreen` の内部 | 6 クロージャ・約 100 行 | `showFailure` / `proceedAfterReopen` / `afterLinked` / `show` / `follow` / `begin` | **一部不当**。`initLinkScreen` 経由で主な経路は検査されている。検査が見当たらないのは、(a) 画面を開いたとき `waiting` なら続きから示す経路（223-233 行）、(b) `proceedAfterReopen` の打ち切り、(c) `follow` の `!res.ok` での継続。(a) は書かれた仕様なのにテストが無い。 |
| `get_github_link_state.js` の `get` | 9 行 | 届く先が無ければ確かめない、`targets[0]` の `api_base` を選ぶ | **不当**。単体テスト（`linkStateEndpoint.test.js`）が検査するのは `answer`（`state ?? null` だけ）と `path` で、判断のある本体は素通りしている。受け入れシナリオ 3・4 が通知の表示を確かめているので実害は小さいが、テスト名が示す内容と検査の中身が合っていない。 |
| `linkScreenEndpoint.js:79-91` | 13 行 | `Promise.resolve().then().then().catch()` の連鎖 | **正当**。エンドポイントのテストが結果・破棄・誤りの 3 経路を押さえている。 |
| `authorizationFlow.js:55-59` | 5 行 | 全種類の誤りを握りつぶす `catch` | **不当**（R2）。テストは `new Error('down')` の 1 例だけで、誤りの種類による違いを検査していない。 |
| `lib/server.js:18-24` | 7 行 | つなぐ画面の答えを書き出す | **不当寄り**。スタンバイ側と同じ処理（次節 D1）で、こちらは単体テストが無い。 |
| `linkScreen.html` のインラインスクリプト | 10 行 | 9 個の id を `places` に結ぶ | **正当**。id の食い違いは受け入れテストで分かる。 |
| `AppDelegate.swift` `createWebViewWith` | 10 行 | 別ウィンドウで開く場所をブラウザに渡す | **正当**（手動検証とコメントに明記）。スキームを http/https に絞っている。 |
| 無名の数値 | — | `300`・`1000`・`2000`（`linkScreen.js`）、`15000`（`bin/server`） | **軽微**。`SLOW_DOWN_SECONDS` には名前があるのに、画面側の間隔と上限には無い。 |

## 5. 範囲内の重複

| # | どこに | 何が同じか | 判断 |
|---|---|---|---|
| D1 | `lib/server.js:19-23` と `standbyServer.js:32-35` | `endpoint.answer()` の結果を `writeHead(status, { content-type, cache-control: no-store })` + `end(body)` で書き出す | **本質的**。同じ答えを同じ規則で返す処理で、ヘッダを変えるときは両方を直す必要がある。エンドポイント側に書き出しの関数を持たせれば 1 か所になる。 |
| D2 | `linkChecker.js:48-55` と `gitHubConnection.js` の `call` | GitHub API の認証ヘッダ 3 点、`https://api.github.com` の既定値、「トークンが無ければ…」の判定 | **本質的**。API バージョンを上げるときに両方を触る。`createGitHubConnection` がリポジトリ単位なので `/user` を呼べない、という事情はある。 |
| D3 | `linkScreenEndpoint.js:129-130` と `get_github_link_state.js:26` | `createCredentialProvider({ location: defaultCredentialLocation(root), means: 'github' })` | **本質的**。「このコンテンツルートの GitHub の認証情報」という 1 つの概念が 2 か所で組み立てられ、手段名は片方が定数、片方が直書き。 |
| D4 | `linkScreenEndpoint.js:31`、`linkNotice.js:8`、`linkScreen.js`（5 か所）、`linkScreen.html:21` | `/github-link` のパス | **本質的だが制約つき**。ブラウザ側が lib を import できないため、ファイル間の重複は避けにくい。`linkScreen.js` 内の 5 回は避けられる。 |
| D5 | `linkChecker.js:80,82`、`linkScreenEndpoint.js:133,134,145,147`、`get_github_link_state.js:27` | `...(x ? { key: x } : {})` の条件つき展開（7 回） | **不要な重複**。受け側はすべて分割代入の既定値で、`undefined` を渡せば既定値が効く。`fetch: fetchImpl` と書けば足りる。 |
| D6 | `gitHubAuthorizationClient.js:54-63` と `gitHubConnection.js` の `call` | `fetch` を try で囲み `'unreachable'` に変換、本文の JSON 解釈を握りつぶす | **偶然寄り**。相手（github.com と api.github.com）も認証の有無も違う。文言「GitHub に届きません:」まで同じなので、共有する余地はある。 |
| D7 | `linkScreenEndpoint.js` と `linkScreen.js` の `attempt` | 通し番号で古い試みを捨てる | **偶然**。サーバーとブラウザで別々に要る。 |
| D8 | `linkScreen.js` の `REASON_TEXT` と `templateSetAvailabilityNotice.js` の `REASON_TEXT` | 同じキー（届かない理由）に対する文言の表 | **偶然**。場面が違い、文も違う。キーの集合は `UnreachableReason` に揃えるべきものなので、理由を増やすときは両方を見る必要がある。 |
| D9 | `linkScreen.js:68-69` | `noCredential` と `unauthorized` が同じ文 | **意図的**と読める（つないだ直後はどちらも「もう一度つなぐ」）。 |
| D10 | 各テストファイルの `issued`、`jsonResponse`、偽の `places` | フィクスチャの再定義 | **許容**。各テストが自立して読める利点のほうが大きい。 |

## テストについて

- 単体テストは「〜できる」という振る舞いの文で書かれ、実装の分け方と 1 対 1 に対応している。依存の注入が徹底していて、タイマーも通信も使わない。
- 受け入れテストは偽の GitHub を立て、実際に `bin/server` を起こして 7 シナリオを通す。プロセスの起こし直しを含む経路はここでしか確かめられないので、価値が高い。
- 抜けているもの:
  - 既定の client ID での動き（R1）
  - `witnessGrant` の誤りの種類による違い（R2）
  - `returnLocation` の `\` を含む形（R3）
  - 古いコードで許可されたとき（R6）
  - `expires_in` / `interval` が欠けた答え（R7）
  - 画面を開き直したときの再開（`linkScreen.js:223-233`）
  - `/reopen` が 2 回届いたとき（R5）
  - 受け入れテストでの時間切れのシナリオ（偽 GitHub に `expired_token` の分岐はあるが、シナリオは見当たらない）
- `linkStateEndpoint.test.js` は恒等に近い関数だけを検査していて、ファイル名が示す範囲を覆っていない。

## 直す順の提案

1. R1（既定の client ID と文言）と R2（`catch` を `'unreachable'` に絞る）: どちらも作成者が「待っても進まない」状態に入る。変更は数行。
2. R3（`returnLocation`）と R4・R5（`/reopen` の一度きりのガードと、つながっていることの確認）。
3. R7（数値の検証）、R9（`lib/server.js` の try）、D1・D3・D5 の整理。
4. R6（前の試みの中断）、R8（タイムアウト）は `AbortSignal` を通す変更になるので、まとめて行う。
