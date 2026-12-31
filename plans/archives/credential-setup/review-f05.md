# コードレビュー: 開いているコンテンツルートでつながったあとの開き直し（f05）

対象: 作業ツリーの未コミットの変更（`git diff -- lib bin packages tests`、10 ファイル、+176 / −25）。
根拠はコード・テスト・diff のみ（docs/ と plans/ は読んでいない）。

確認したこと:

- 関連する単体テスト（`tests/github-link/*.test.js` と `tests/editor/templateSetAvailabilityNotice.test.js`）を実行し、99 件すべて通過。
- 受け入れテスト（`tests/acceptance/credential-setup.spec.ts`）は実行していない。下で「受け入れテストだけが覆う」と書いた箇所は、このレビューでは動作を確かめていない。

## 変更のあらまし

前に取り寄せたテンプレートで編集画面を開いているとき（理由が認証情報）、つなぐ画面で GitHub につながると、アプリがコンテンツルートを開き直して最新のテンプレートを取り寄せる。作成者は自分では開き直さない。

| 層 | ファイル | 変更 |
|---|---|---|
| 判定 | `lib/github-link/startupModeResolver.js` | `decideReopenAfterLinking(availability)` を追加（`previous` かつ理由が認証情報のときだけ true） |
| エンドポイント | `lib/github-link/linkScreenEndpoint.js` | `POST /github-link/reopen` を受け持つ（`deps.reopen` があるときだけ）。答えに `afterSent` を追加。`REOPEN_PATH` をここへ移動 |
| HTTP | `lib/server.js` | `server({ reopen })` を受け取り、`needsReopen` を組み立ててエンドポイントへ渡す。`response.end` のコールバックで `afterSent` を呼ぶ |
| 起動 | `bin/server` | editor モードで `reopen` を渡す（シグナルの付け替え → サーバーを閉じる → `reopenContentRoot()`） |
| 文言 | `packages/editor/js/templateSetAvailabilityNotice.js` | 「つないでから開き直してください」→「つなぐと、最新のテンプレートを取り寄せられます」 |

つなぐ画面のクライアント（`lib/github-link/linkScreen.js`）は変更なし。既存の `afterLinked` が `POST /github-link/reopen` の 202 を見て `proceedAfterReopen` に進む仕組みを、開いているコンテンツルートでもそのまま使っている。

## 総評

小さく、既存の構造に沿った変更で、判定（純関数）とエンドポイント（依存注入）は単体テストで押さえられている。
一方で、次の 3 点が主なリスク。

1. **開き直しの頼みが「つながったこと」と結びついていない。** 条件を満たす起動状態なら、`POST /github-link/reopen` 一つでいつでもサーバーが再起動する。
2. **同じ「開き直しの頼みに答える」規約が 2 か所に別々に実装されている。** `standbyServer.js` と `linkScreenEndpoint.js` で、意味も少し違う。
3. **実際にプロセスを開き直す合成部分が単体テストの外にある。** `bin/server` のクロージャと `lib/server.js` の配線は、受け入れテスト 1 本（シナリオ 4）だけが覆う。

## 1. 理解が容易か

良い点:

- `decideReopenAfterLinking`（`startupModeResolver.js:36`）は 1 行の純関数で、JSDoc が「要る場合・要らない場合」を列挙している。`REASONS_SOLVED_BY_LINKING` を `resolveStartupMode` と共有しているので、「つなげば解ける理由」の定義が一つに保たれている。
- `LinkScreenAnswer` の typedef（`linkScreenEndpoint.js:33-41`）が `afterSent` の意味（送り終えてから呼ぶ）を明記している。エンドポイントが HTTP を知らないまま「送ったあとにすること」を返す形で、既存の `answer()` の設計を崩していない。
- `bin/server` のコメント（「ここから先の止める合図は、開き直した側へ取り次ぐ」「入口を空けてから開き直す」）が、順序の理由を説明している。

引っかかる点:

- **`reopen` という名前が 4 層で別のものを指す。** `bin/server` のクロージャ、`server({ reopen })` の引数、`createContentRootLinkEndpoint` の `options.reopen`、`createLinkScreenEndpoint` 内のローカル関数 `reopen`（答えを作る関数）と `deps.reopen`（実際に開き直す関数）。とくに `linkScreenEndpoint.js:119` のローカル `reopen` と `:129` の `deps.reopen()` は、同じ関数内で同名・別物。ローカル側は `answerReopen` のような名前のほうが辿りやすい。
- **初見の読み手は「開き直しの頼みに誰が答えるか」を 2 か所読む必要がある。** スタンバイ中は `standbyServer.js:25` がエンドポイントより先に横取りして答え、開いているあいだは `linkScreenEndpoint.js:135` が答える。前者はエンドポイントに `reopen` を渡さないので、後者の分岐は通らない。この住み分けはどちらのファイルのコメントにも書かれていない。
- **`decideReopenAfterLinking` の置き場所はやや無理がある。** 起動時ではなく開いている最中の判断だが、`@vocab 起動モード判定器` に載っている。定数を共有するための同居で、実害は小さい。
- **`linkScreen.js:121-122` の JSDoc が古くなった。** 「開いているコンテンツルートから来たときは、戻る入口を示す」は、開き直しが要らないときに限られるようになった。
- `tests/editor/templateSetAvailabilityNotice.test.js:23-24` に、テスト削除の跡の空行が 2 行残っている（軽微）。

## 2. 拡張が容易か

- **「開き直しが要る条件」を変える**なら `decideReopenAfterLinking` 一か所で済む。ここは良い。
- **開き直しに関する引数を一つ足すと 4 ファイルを触る。** `bin/server` → `lib/server.js` → `createContentRootLinkEndpoint` → `createLinkScreenEndpoint` と手渡しされ、各層に `...(reopen ? {...} : {})` の条件つきスプレッドがある（`server.js:24`、`linkScreenEndpoint.js:189`、加えて `:135` の `&& deps.reopen`）。「渡されていれば有効」の判定が 3 か所に散っている。
- **`needsReopen` と `reopen` は対で渡す前提だが、型は別々の任意プロパティ。** 対であることは `{ reopenWhen, reopen }` を一つのオブジェクトにまとめる等で表せる（ロバスト性の節も参照）。
- **開き直しの前後にすることを足す場合、入れる場所が 2 つある。** `bin/server` の linkOnly 側と editor 側のクロージャで、片方だけ直す事故が起きやすい（重複の節を参照）。
- **応答の規約が二重。** 202 / 200 のステータスと、本文の `{ reopening: true|false }` が同じ情報を運ぶ。クライアント（`linkScreen.js:167`）はステータスしか見ない。規約を変えるとき、どちらが正かがコードから読めない。

## 3. ロバストか

良い点:

- 開き直すのは一度だけ（`reopening` ラッチ。テストあり）。
- 答えを送り終えてから開き直す（`afterSent`。テストあり）。
- `reopen` を持たないエンドポイントは null を返す（テストあり）。そのため `server()` を引数なしで呼ぶ既存の使い方は従来どおり動く。
- 開き直しはプロセスを起こし直すので、テンプレートの取り寄せは新しいプロセスの設定読み込みで 1 回だけ走る。つないだ直後の `verifyReach` は届くかどうかの確認で、取り寄せではない（`linkScreenEndpoint.js:188`）。二重の取り寄せにはならない。

リスク（重い順）:

1. **開き直しが、つながった結果と結びついていない（中）。**
   `linkScreenEndpoint.js:119-131` は `deps.needsReopen()`（起動時の取り寄せ状態）だけを見る。同じクロージャにある `progress.state === 'linked'` は見ない。
   - 起動時に「前のまま＋認証情報が理由」なら、つないでいなくても `POST /github-link/reopen` 一つで再起動する。本文なしの POST なので、ほかのオリジンのページからも preflight なしで送れる。
   - 再起動は `httpServer.closeAllConnections()` を伴う（`bin/server:61`）。別タブで進行中の保存・公開のリクエストは、応答を受け取れずに切れる。
   - 再起動しても認証情報が通らなければ、同じ状態で開き直る。1 プロセスにつき一度なので無限ループにはならないが、開き直すたびにプロセスが一段重なる（下の 4）。
   - `progress.state === 'linked'` を条件に加えれば、「つながったあとにだけ開き直す」がサーバー側で保証される。
   - スタンバイサーバー側（`standbyServer.js:25`）は以前から無条件で、この変更が持ち込んだ性質ではない。ただし今回、編集中のサーバーにも広がった。

2. **`reopen` だけ渡して `needsReopen` を渡さないと、黙って「決して開き直さない」になる（中）。**
   `deps.needsReopen?.()` は undefined で偽になり、200 `{ reopening: false }` を返す（`linkScreenEndpoint.js:120`）。スタンバイ側の意味（無条件に開き直す）とは逆の既定。誤用しても例外もログも出ない。この場合のテストは無い。

3. **`afterSent` の規約を守る呼び出し側が片方だけ（中〜低）。**
   `lib/server.js:41` は `afterSent` を呼ぶが、`standbyServer.js:39` は `response.end(answer.body)` のままで呼ばない。今は `standbyServer.js:25` が先に横取りするので実害は無い。ただし `LinkScreenAnswer` の typedef は「呼び出し側は呼ぶ」と言っており、片方が守っていない。将来 `afterSent` つきの答えを増やすと、スタンバイ側で黙って落ちる。

4. **開き直しの失敗の扱いが無い（低〜中）。**
   `bin/server:57-60` はサーバーを閉じ、シグナルハンドラを外したあとで動的 import と `reopenContentRoot()` を呼ぶ。
   - `spawn` が失敗すると、`child` の `error` イベントに誰も応じない（`standbyServer.js:69-78`、既存）。未捕捉の例外でプロセスが落ちる。
   - 子が起動に失敗すると（たとえばその間に通信が切れて「なし」になり `exit(1)`）、親も同じコードで終わる。ブラウザ側は `proceedAfterReopen` が最大 300 秒待ってから、死んだサーバーへ遷移する。
   - 編集画面が動いていた状態から、開き直しを試みた結果サーバーが無くなる経路ができた。linkOnly のときは元々開けていなかったので、失うものが違う。

5. **親プロセスが残り続ける（低）。**
   `reopenContentRoot` は親を残して子を起こす設計（既存）。editor モードの親は、`generate()` 済みのモジュールと設定を抱えたまま常駐する。linkOnly → editor の一段だけだったものが、editor → editor でも起きるようになった。`bin/dev-server` が `bin/server` を子として起こす構成との相互作用（再起動のシグナル → 孫への取り次ぎ → ポートの空き待ち）は、テストからは確かめられなかった。

6. **文言の変更が `state: 'none'` にも及ぶ（低）。**
   `REASON_TEXT.noCredential` / `unauthorized` は `none` でも使われる。`noticeFor({ state: 'none', reason: 'noCredential' })` は「開けませんでした（…GitHub につなぐと、最新のテンプレートを取り寄せられます。）」になる。`bin/server` では、この組み合わせは linkOnly に回るので表示されない。ただし `none` ＋認証情報の文言を見ていたテストは削除され、新しいテストは `previous` だけを見る。

7. **クライアント側のテストが新しい答えを使っていない（低）。**
   `tests/github-link/linkScreen.test.js:132-140` の「開いているコンテンツルートでつながったら、元の場所へ戻る入口を示す」は、開き直しの答えを 404 で模している。実際のサーバーは、今は 200 `{ reopening: false }` を返す。クライアントが `=== 202` しか見ないので通るが、サーバーとクライアントの規約を突き合わせるテストが無い。「開いているコンテンツルートで 202 → 待って戻る」のクライアント側テストも無い（スタンバイ場面のテストと同じ経路なので実質は覆われている）。

## 4. 匿名の処理

名前を持たず、単体では検査されない処理は 4 つ。うち 2 つは正当、2 つは改善の余地がある。

| # | 場所 | 内容 | 検査 | 判断 |
|---|---|---|---|---|
| A | `bin/server:51-62` | editor モードの `reopen` クロージャ。シグナルハンドラを外す → ログ → `httpServer.close` のコールバックで動的 import と `reopenContentRoot()` → `closeAllConnections()` | 受け入れテスト（シナリオ 4）のみ | **正当とは言いにくい。** 順序に意味がある 5 手の手続きで、この機能の中で最も壊れやすい（リスク 4）。「サーバーを閉じてから開き直す」は `standbyServer.js:31-32` に同じ形があり、名前をつけて共有・検査できる |
| B | `lib/server.js:24` | `needsReopen: () => decideReopenAfterLinking(templateSetAvailability)` | 受け入れテストのみ | **正当。** 名前つきの純関数にモジュールの状態を束ねるだけの 1 行 |
| C | `lib/server.js:41` | `response.end(linkAnswer.body, () => linkAnswer.afterSent?.())` | 受け入れテストのみ | **おおむね正当**（1 行の配線）。ただし「`afterSent` を守る」規約の唯一の実装で、もう一方の呼び出し側は守っていない（リスク 3）。エンドポイントの答えを送る小さな関数を両サーバーで共有すれば、規約が一か所になる |
| D | `linkScreenEndpoint.js:189` | `...(reopen ? { needsReopen, reopen } : {})` の受け渡し | 単体テスト無し（`createContentRootLinkEndpoint` 経由の開き直しは未検査） | **軽微だが穴。** `createLinkScreenEndpoint` を直接組むテストしか無く、この受け渡しを消してもテストは落ちない |

エンドポイント内の `reopen()`（`:119-131`）は、ローカル関数だが `answer()` 経由で 4 ケース検査されており、匿名には数えない。

量としては少ない（実質 A の約 12 行が中心）。ただし A は、この機能の副作用の本体である。

## 5. 範囲内の重複

1. **開き直しの頼みに答える処理 — 本質的な重複。**
   - 場所: `standbyServer.js:20-34` と `linkScreenEndpoint.js:116-131`
   - 同じもの: `let reopening = false` のラッチ、`const first = !reopening; reopening = true`、202 ＋ `JSON.stringify({ reopening: true })`、送り終えてから一度だけ `reopen` を呼ぶこと。コメント「開き直しをもう頼まれたか」まで同じ。
   - 判断: 同じ入口（`REOPEN_PATH`）、同じクライアント（`linkScreen.js` の `afterLinked`）に対する同じ規約なので、偶然ではない。`REOPEN_PATH` をエンドポイント側へ移したこと自体が、受け持ちがエンドポイントに寄ったことを示している。
   - 違い: スタンバイ側は無条件で、`connection: 'close'` をつけ、`cache-control` は無い。エンドポイント側は条件つきで、`cache-control: no-store` がつく。この差は意図ではなく、分かれて実装された結果に見える。
   - まとめ方: スタンバイ側がエンドポイントに `{ needsReopen: () => true, reopen }` を渡し、`afterSent` を守れば、ラッチと規約は一か所になる。

2. **サーバーを閉じてから開き直す手続き — 本質的な重複。**
   - 場所: `standbyServer.js:31-32`（`server.close(() => reopen()); server.closeAllConnections()`）と `bin/server:57-61`
   - 判断: 「入口を空けてから開き直す」という同じ要請。スタンバイ側は単体テスト（`standbyServer.test.js:69`「開き直す前に、同じ入口を空けている」）があるが、`bin/server` 側には無い。

3. **`bin/server` の 2 つの `reopen` クロージャ — 本質的な重複。**
   - 場所: `bin/server:28-34`（linkOnly）と `:51-62`（editor）
   - 同じもの: `process.off('SIGINT', shutdown)` / `process.off('SIGTERM', shutdown)` / ログ / `reopenContentRoot()`、同じコメント。違いはログの文言と、サーバーを閉じる責任の所在（上の 2）だけ。
   - 判断: シグナルの取り次ぎを直すときは、両方直す必要がある。

4. **`{ status, contentType: 'application/json', body: JSON.stringify(...) }` の手書き — 軽微。**
   - 場所: `linkScreenEndpoint.js:121` と `:125-128`
   - 判断: 同じファイルに `json(status, progress)` ヘルパー（`:60`）がある。JSDoc 上の引数が `LinkProgress` なので避けたと思われるが、形は同じ。型を広げれば使える。偶然寄りの重複。

5. **`'/github-link/reopen'` の文字列 — 既存・正当。**
   - `linkScreen.js:166` はブラウザで単独で読まれるので import できない（ファイル冒頭に理由あり）。
   - `standbyServer.js:5` の `export { REOPEN_PATH }` は、対象範囲内に利用者がいない（grep で確認）。互換のためなら残してよいが、不要なら消せる。

## テストの評価

- **判定器**（`startupModeResolver.test.js`）: 要る・要らない・null を網羅している。十分。
- **エンドポイント**（`linkScreenEndpoint.test.js`）: 応じる／一度だけ／応じない／受け持たない、の 4 ケース。`afterSent` を呼ぶ前は開き直していないことまで見ている。良い。
  - 欠けているケース: `reopen` はあるが `needsReopen` が無い場合。`createContentRootLinkEndpoint` 経由の受け渡し。つながっていない状態での頼み（リスク 1 を直すなら必要）。
- **文言**（`templateSetAvailabilityNotice.test.js`）: 「開き直して、を含まない」という否定のテストは、意図（作成者に開き直しを求めない）を直接表していて良い。`none` 側の検査は消えた。
- **受け入れテスト**（`credential-setup.spec.ts` シナリオ 4）: 手動の `closeContentRoot` / `openContentRoot` を外し、URL が編集画面に戻ることと v2 の表示を待つ形になった。機能の意図をそのまま検査している。
  - タイムアウトが 90 秒 ×2 で、テスト全体の `setTimeout(120000)` を超えうる。
  - `bin/server` の合成と `lib/server.js` の配線を覆うのは、このテストだけ。

## 直すなら（優先順）

1. `linkScreenEndpoint.js` の `reopen()` で、`progress.state === 'linked'` も条件にする（リスク 1）。
2. スタンバイサーバーの開き直しをエンドポイントに寄せる（`needsReopen: () => true` を渡し、`afterSent` を守る）。重複 1 とリスク 3 が同時に消える。
3. 「サーバーを閉じてから開き直す」に名前をつけ、`bin/server` の 2 つのクロージャから共有する（重複 2・3、匿名 A）。あわせて `spawn` 失敗時の扱いを決める（リスク 4）。
4. `needsReopen` と `reopen` を一組として渡す形にするか、`reopen` だけのときの既定を明示してテストする（リスク 2）。
5. `linkScreen.js` の JSDoc と `linkScreen.test.js` の 404 の模擬を、今の規約（200 `{ reopening: false }`）に合わせる。
