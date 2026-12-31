# アプリ更新 実装レビュー

- 対象: コミット `cb23459` と、その後の作業ツリーの差分（未追跡ファイルは対象外）
- 根拠: コード・テスト・diff のみ。`plans/`・`docs/` は読んでいない。ビルド・テストは実行していない（すべて読解による評価）
- 文中の行番号は作業ツリー時点のもの

## 総評

装置の切り方は良い。取得（`ReleasedVersionFetcher`）・判定（`UpdateResolver`）・表示内容（`UpdateDisplay`）・同期（`SourceFolderSyncer`）・組み立て（`BundleBuildProcedure`）・入れ替え（`BundleReplacer`）・進行（`AppUpdateRunner`）が 1 ファイル 1 装置、30〜100 行で並び、それぞれにテストがある。

一方で、次の 3 点は出荷前に手当てが要ると判断する。

1. **「更新する」を押すと、ソースフォルダの未コミットの変更が警告なしに消える**（`git checkout --force`）。ソースフォルダは `build-local.js` を実行したリポジトリそのものなので、開発しているリポジトリで起きる。
2. **`CommandRunner` に実害のある不具合が 2 つある**（マルチバイト文字の境界でログが欠落する／タイムアウトなしで止まると「更新中」から抜けられない）。しかも `CommandRunner` には直接のテストが無い。
3. **いちばん壊れると困る「入れ替え → 開き直し」の段取りが `AppDelegate` に直書きで、テストが無い**。失敗時の復旧もここにある。

## リスク・ネガティブな点（重要度順）

### 高

**R1. ソースフォルダの手元の変更を黙って捨てる**
`SourceFolderSyncer.sync`（`SourceFolderSyncer.swift:26-29`）は `fetch --tags --force` と `checkout --force --detach` を実行する。追跡ファイルの未コミット変更は失われ、HEAD は detach され、同名のローカルタグは上書きされる。装置の JSDoc には「手元の変更が残っていても揃える」と書かれテストもあるので意図どおりだが、利用者が見るのは `UpdateDisplay` の「新しいバージョン X があります／更新する」だけで、失うものの説明も確認も無い。`build-local.js:32` が `sourceFolder: repoRoot` を書き込むため、開発中のリポジトリから組み立てたアプリで押すと作業中の変更が消える。

**R2. `CommandRunner` が出力のかたまりを丸ごと落とす**
`CommandRunner.swift:64` は `availableData` のかたまりごとに `String(data:encoding:.utf8)` で変換し、失敗（nil）なら何もしない。かたまりの境界がマルチバイト文字の途中に来ると、そのかたまり全体がログからも `output` からも消える。`build-app.sh` 自体が日本語を出力する（`==> 依存を取得します`）ので現実に起きうる。失敗時に利用者が頼るのは更新ログだけなので、影響は大きい。

**R3. 「更新中」から抜けられなくなる経路がある**
- `SourceFolderSyncer`・`BundleBuildProcedure` は `timeout` を渡さない。`git fetch` が応答待ちで止まる、ビルドが止まる、のいずれでも `AppUpdateRunner.run` は戻らない。
- `UpdateDisplay.compose` は `.updating` のとき操作を 1 つも出さない（`UpdateDisplay.swift:63-66`）。中止もログ表示もできない。
- `applicationWillTerminate` はサーバーだけを止める。更新中に終了すると `npm ci`／`swift build` が残って動き続ける。
- タイムアウトありの経路でも、`process.terminate()` の後の `exited.wait()` は無期限（`CommandRunner.swift:76-77`）。SIGTERM を無視されると戻らない。

**R4. 入れ替え〜開き直しの段取りが未検証で、失敗時の扱いに穴がある**
`AppDelegate.relaunchWithNewBundle`（`AppDelegate.swift:550-580`）について:
- 入れ替え（Node 本体と `node_modules` を含む配布物の丸ごとコピー）をメインスレッドで行う。その間 UI が固まる。
- 入れ替えだけ失敗しても状態は `.failed` になり、出る操作は「もう一度試す」＝同期と組み立てのやり直し。組み立て済みの配布物があるのに数分かけて作り直すことになる。`AppUpdateState` に「組み立ては済んだが入れ替えに失敗」を表す状態が無い。
- 失敗時に `switchProject(to:)` でサーバーを起動し直すため、編集画面が読み込み直される。
- 開き直し役のプロセスは `try? relauncher.run()`。起動できなくてもアプリは終了し、開き直されない。

**R5. `BundleReplacer` は「退避 → その場にコピー」で、途中状態が残りうる**
`BundleReplacer.swift:20-28`:
- 退避のあと、新しい配布物を入っている場所へ直接 `copyItem` する。コメントは「別ボリュームへの移動は丸ごとのコピーになり途中で失敗しうる」と退避先の理由を説明しているが、本体のコピーこそソースフォルダから `/Applications` への長いコピーで、途中でプロセスが落ちると半端な配布物が入っている場所に残り、元の配布物は隠しフォルダ（`.tenjuu99-blog.app.previous-<UUID>`）に置かれたままになる。隣に一度コピーしてから名前の付け替え 2 回で入れ替えるほうが、壊れている時間が短い。
- 戻すのに失敗したとき（`try? fm.moveItem(at: backup, to: installed)`）、投げられるのは元のコピーのエラーだけで、退避先の場所がどこにも出ない。
- 成功後の退避の削除も `try?`。失敗すると数百 MB の隠しフォルダが黙って溜まる。
- 同じ場所かどうかの判定（15 行目）は `standardizedFileURL` で、シンボリックリンクは解決しない。この早期 return はテストが無い。

### 中

**R6. バージョンの出どころが 2 つあり、突き合わせが無い**
出ているバージョンは git のタグ名（`ReleasedVersionFetcher`）、使っているバージョンは `package.json`（`build-local.js:17`）。タグ `v0.7.0` のコミットで `package.json` が `0.6.0` のままだと、更新後も「0.7.0 があります」が出続ける。入れ替える前に、組み立てた配布物の `build-info.json` を `BuildInfo.load` で読んで替える先のバージョンと照合する処理が無い。

**R7. 判定器と同期器でタグ名の扱いが食い違う**
`UpdateResolver.parse` は `v` の有無を問わず、数字に直して `"0.7.0"` の形で返す（テスト「先頭の v の有無は問わない」）。`SourceFolderSyncer` は `"v\(version)"` と決め打ちでタグ名を作り直す（25 行目）。`v` なしのタグや `v0.07.0` のような表記は「新しいバージョンあり」と判定されるのに、同期で必ず失敗する。タグ名 → バージョン と バージョン → タグ名 の変換が別々の場所に名前なしで置かれているのが原因。

**R8. `startAppUpdate` の二重起動の余地**
`AppDelegate.swift:522` の `updateState != .updating` は、`onStateChange` がメインキューへ戻ってきて初めて成立する。押してから状態が変わるまでの間にもう一度呼ばれると、同じソースフォルダで同期と組み立てが 2 本走る。押した時点で同期的に `.updating` にすれば消える。

**R9. `CommandRunner` のデータ競合と黙った打ち切り**
`reading.wait(timeout: .now() + 2)`（83 行目）が時間切れになると、読み取りスレッドが `buffer.text` に書き続けている最中に呼び出し側が読む。ロックは無い。また時間切れでも結果は「成功」のまま出力が途中で切れる。`onOutput` を渡している場合でも全出力を `buffer.text` に溜める（ビルドのログ全量がメモリに載る）。

**R10. 古いアプリが新しいバージョンの決まりごとに縛られる**
`BundleBuildProcedure` は「アプリ側には手順を持たない」としつつ、手順の場所（`scripts/app-bundle/build-app.sh`）、出力の場所（`dist-app/tenjuu99-blog.app`）、起動の仕方（`/bin/zsh -l -c 'exec /bin/sh "$0"'`）、タグの形（`v` 始まり）、`build-info.json` の形を、入っている（古い）アプリが決め打ちしている。将来これらを変えると、過去の全バージョンからの更新が壊れる。この「バージョンをまたぐ契約」であることがコード上のどこにも書かれていない。

**R11. 取得元への信頼が無条件**
更新は `origin` のタグが指す中身の `build-app.sh` をそのまま実行し、`npm ci` も走る。タグの署名確認は無く、`fetch --tags --force` なので付け替えられたタグも受け入れる。自分のリポジトリを取得元にする前提なら許容範囲だが、前提として明記されていない。

**R12. コマンドの探し場所の仕組みが二重で、どちらが効くか読み取れない**
`BundleBuildProcedure.run` は `BuildInfo.buildPath` を `PATH` に入れたうえで、ログインシェル（zsh 決め打ち）を通す。ログインシェルの設定が `PATH` を並べ替え・上書きしうるので、最終的な探し場所はコードから決まらない。テストも `contains` で届いたことしか見ていない。また `build-info.json` に組み立てたときの `PATH` 全体（ホーム以下のパスを含む）が書き込まれ、バージョン管理ツールのパスが変わると古くなる。

### 低

- `ReleasedVersionFetcher` は標準エラーを混ぜた出力を解析している（`CommandRunner` が両方を 1 本にするため）。`refs/tags/` を含む行だけ拾うので実害は小さい。
- `writeBuildInfo` の Info.plist 書き換えは正規表現。キーが無ければ黙って何もしない。
- 新しいバージョンの確認は起動時の 1 回だけ。開き直し待ちのまま終了すると、次回は最初から組み立て直す。
- スピナーを出す条件（`updateState == .updating`）が `AppDelegate.refreshUpdateBar` にあり、テスト済みの `UpdateDisplayContent` に入っていない。
- 同期の失敗メッセージが fetch の失敗と checkout の失敗で同じ。時間切れかどうかもメッセージに出ない。

## 理解が容易か

**良い点**
- 装置ごとに 1 ファイル、`enum` 名前空間 + `static func` の同じ形で揃い、冒頭に `@vocab`／`@test` がある。ファイル名から役割が引ける。
- `AppUpdateRunner.Step` の typealias と、手順を差し込める `run(sync:build:log:onStateChange:)` により、進め方（同期 → 組み立て、失敗で打ち切り）が 15 行で読める。
- `ReleasedVersions` を `.known([String])`／`.unknown` に分けたことで、「無い」と「分からない」の区別が型に出ている。
- `UpdateDisplay.compose` は状態 → 文言・操作の対応表としてそのまま読める。

**悪い点**
- **全体の流れがどこにも 1 か所で書かれていない。** 取得 → 判定 → 表示 → 同期 → 組み立て → 入れ替え → 開き直し の順は、`AppDelegate` の `// MARK: - アプリ更新` 以下の 4 メソッドを読み繋いで初めて分かる。`AppUpdateRunner` は「始めから終わりまで進める」と書くが、実際は組み立てまでで、入れ替えと開き直しは `AppDelegate` にある。
- **型の置き場所が名前から引けない。** `AppUpdateState`・`UpdateAction` は `UpdateDisplay.swift` に、`AppUpdateStepError` は `SourceFolderSyncer.swift` にある（後者は `BundleBuildProcedure` も使う）。
- **同じものに名前が 2 つある。** `BuildInfo.buildPath` が `AppUpdateRunner`・`BundleBuildProcedure` では `searchPath` になる。記録先も `log`／`onOutput`／「経過」／「記録」が混在する。
- `AppUpdateRunner.run` は戻り値と `onStateChange` の両方で最終状態を伝える。`AppDelegate` は戻り値を捨てている。
- `AppDelegate` は 625 行になり、更新関連だけでプロパティ 10 個・メソッド 6 個が増えた。`updateBar`・`updateBarHeight`・`contentContainer` は暗黙アンラップで、`setUpWindow()` が先に呼ばれることに依存している（現状の呼び出し順では成立している）。

## 拡張が容易か

**見えやすい変更**
- 状態・操作の追加: `AppUpdateState`／`UpdateAction` に case を足せば、`UpdateDisplay.compose` と `AppDelegate.refreshUpdateBar` の `switch` が網羅性エラーで教えてくれる。
- 取得元の差し替え: `ReleasedVersions` を返す別の取得器に替えれば、判定器以降はそのまま使える。
- ログの種類の追加: `DiagnosticLogWriter.Kind` に case を足すだけ。

**触る面が広い変更**
- **配布物に書き込む情報を 1 項目足す。** 作業ツリーの差分（`buildPath` の追加）がそのまま実例で、`build-local.js`・`distributionBundleAssembler.js`・`BuildInfo.swift`・`AppUpdateRunner.swift`・`BundleBuildProcedure.swift`・`AppDelegate.swift` とテスト 3 本の計 9 ファイルを触っている。原因は 2 つ。(a) `BuildInfo` をばらして `sourceFolder`／`searchPath` と引数で 1 つずつ運んでいる。(b) `writeBuildInfo` が項目を分割代入して並べ直している（`JSON.stringify(buildInfo)` で済む）。
- **手順を 1 つ足す（例: 組み立てた配布物の確認、入れ替え）。** `AppUpdateRunner.run` は `sync:`・`build:` を名前つき引数で受け、ログ文言も本体に直書きなので、シグネチャ・2 つのオーバーロード・テストを変えることになる。入れ替えが `AppUpdateRunner` の外にあるのもこの形のせい。
- **配布物の場所・手順の場所を変える。** R10 のとおり、過去のバージョンとの契約になっている。

## ロバストか

上の R1〜R12 が中心。それ以外で良い点:
- 分からないときは何も出さない方針が一貫している（`BuildInfo.load` → nil、`fetch` → `.unknown`、`resolve` → nil、`compose` → nil）。バンドル外起動（`swift run`）でも落ちない。
- `UpdateResolver.parse` は 3 つ組の数字以外（`nightly`、空、桁あふれ、`-beta` つき）をすべて nil にする。比較は数値で、`0.10.0 > 0.7.0` がテストされている。
- `GIT_TERMINAL_PROMPT=0` と標準入力の null 化で、認証の入力待ちで止まる経路を塞いでいる。
- 更新ログへの書き込みは `updateLogQueue` 1 本に並べられている。
- 入れ替え前にサーバーを止めている。入れ替えの最初の `moveItem` が失敗した場合は何も変わらない。

テストの穴（ロバスト性の裏付けが無い箇所）:
- **注釈つきタグの `^{}` を畳む分岐は一度も通っていない。** フィクスチャ（`AppUpdateFixtures.swift:48-49`）は `git tag v0.1.0` の軽量タグだけを作るので、「同じバージョンを重ねて返さない」は自明に通る。
- `CommandRunner` のタイムアウト経路（`timedOut`、`terminate()`）を通すテストが無い。`ReleasedVersionFetcher.fetch(timeout:)` の「超えたら分からないと答える」も未検証。
- `BundleReplacer` の失敗テストは「新しい配布物が無い」だけ。同じ場所の早期 return、コピー途中の失敗は未検証。
- `UpdateResolver` に、メジャー・マイナーをまたぐ比較（`1.0.0` と `0.99.9`）と、形が崩れた名前（`v1.2`、`1.2.3.4`、`v1.2.3-beta`）のケースが無い。
- `BundleBuildProcedureTests` は偽の手順に `mkdir -p dist-app/tenjuu99-blog.app` をさせて `builtBundleURL` を確かめている。本物の `build-local.js` の出力先と一致することは何も保証していない。
- テストは 1 関数に複数の場面を詰め、途中の `return` で後続の検査が飛ぶ（`SourceFolderSyncerTests`）。フィクスチャは利用者のグローバルな git 設定の影響を受ける。

## 匿名の処理

名前を持たず、単独で検査されていない処理は **およそ 12 か所**。うち `AppDelegate` の約 170 行が最大のかたまり。

| # | 場所 | 中身 | 判断 |
|---|------|------|------|
| 1 | `AppDelegate.relaunchWithNewBundle` | サーバー停止 → 入れ替え → 失敗時の復旧 → 終了を待って開き直すシェル 1 行 → 終了 | **正当でない。** 失敗すると最も困る段取りで、分岐もある。手順を差し込める形（`AppUpdateRunner` と同じ形）で切り出せばテストできる |
| 2 | `AppDelegate.startAppUpdate` | ログ書き出しの用意、キューへの橋渡し、状態の受け渡し、二重起動の防止 | **一部正当でない。** 二重起動の防止（R8）は振る舞いであり、検査されるべき |
| 3 | `AppDelegate.checkForNewVersion` | 取得 → 判定 → メインへ戻す | 正当（2 装置を繋ぐだけ） |
| 4 | `AppDelegate.refreshUpdateBar` | 表示の組み立て、操作 → セレクタの対応、スピナーの条件 | おおむね正当（AppKit 配線）。スピナーの条件だけは `UpdateDisplayContent` 側に寄せられる |
| 5 | `AppDelegate.makeRootView`／`setContent` | 更新通知バーと表示の置き場のレイアウト | 正当（見た目。手動検証が妥当） |
| 6 | `ReleasedVersionFetcher.fetch` 25-33 行 | `ls-remote` の出力からタグ名を取り出し、`^{}` を畳み、重複を除く | **正当でない。** 純粋な文字列処理なのに本物の git を通してしか検査できず、`^{}` の分岐が未検証のまま残った |
| 7 | `CommandRunner.run` | 読み取りスレッド、タイムアウト、2 秒の上限、UTF-8 変換 | **正当でない。** 3 装置が乗る土台で、R2・R3・R9 の不具合がすべてここにある。直接のテストが無い |
| 8 | `SourceFolderSyncer.sync` 25 行 | バージョン → タグ名（`"v\(version)"`） | **正当でない。** `UpdateResolver.parse` の逆変換で、対で名前を持つべき（R7） |
| 9 | `BundleBuildProcedure.run` 31-37 行 | ログインシェル経由の起動、`PATH` の渡し方 | 許容。ただし「なぜ zsh か」「どちらの探し場所が勝つか」がコードから読めない（R12） |
| 10 | `AppUpdateRunner.run(version:…)` | 本物の同期器・ビルド手順を差し込むクロージャ | 正当（配線のみ） |
| 11 | `writeBuildInfo` の後半 | Info.plist のバージョン書き換え（正規表現） | 許容。`assemble` 経由でテストされている。ただし 1 関数が 2 つのことをしている |
| 12 | `build-app.sh`／`build-local.js` | 3 段のビルド、`package.json` からのバージョン読み取り | 正当（手動確認と明記されている） |

## 範囲内の重複

**本質的な重複（同じ決まりを 2 か所以上に書いている）**

| 何が | どこに | 補足 |
|------|--------|------|
| `build-info.json` の置き場所 | `distributionBundleAssembler.js:52-55` と `BundleLayoutResolver.swift:42` | 言語をまたぐ契約。コメントで対応が示されているが、他の同梱物と違って `manifest.json` を通らず、両側を結ぶテストも無い |
| `BuildInfo` の項目 | JS の typedef、`writeBuildInfo` の分割代入と並べ直し、Swift の `BuildInfo`、JS テストの戻り値型 | 項目追加のたびに 4 か所 |
| 組み立てた配布物の場所 `dist-app/tenjuu99-blog.app` | `BundleBuildProcedure.builtBundleURL` と `build-local.js:15`（＋ `build-app.sh` のコメント、テストの偽手順） | R10 の契約そのもの |
| タグ名 ⇄ バージョンの変換 | `UpdateResolver.parse`（`v` を外す）と `SourceFolderSyncer.sync`（`v` を付ける） | 逆向きの対。食い違いが R7 |
| 「実行して成否を見る」 | `SourceFolderSyncer.swift:31-34`、`BundleBuildProcedure.swift:31-40`、`ReleasedVersionFetcher.swift:19-23` | `result.succeeded` を見て失敗にする処理が 3 回。成功必須の実行を `CommandRunner` に 1 つ置けば、エラーメッセージの粒度も揃う |
| `URL(fileURLWithPath: buildInfo.sourceFolder)` | `AppDelegate` の `checkForNewVersion`・`startAppUpdate`・`relaunchWithNewBundle` | `BuildInfo` が URL を返せば消える |
| ログのファイル名の決まり `"\(kind.rawValue)-"` | `DiagnosticLogWriter.swift:46, 49, 73` | 名前を付ける側と、名前で拾う側 |
| テスト用の git の身元指定（`git -c user.name=test …` の 1 行） | `AppUpdateFixtures.swift:45` と `SourceFolderSyncerTests.swift:28` | 一字一句同じ。「取得元に新しいバージョンを出す」をフィクスチャのメソッドにすべき |
| 「throw したか」を確かめる定型（`var failed = false; do { try … } catch { failed = true }`、および `catch { t.expect(false, …) }`） | `BundleBuildProcedureTests` 3 回、`SourceFolderSyncerTests` 3 回、`BundleReplacerTests` 2 回 | テストハーネスに該当の検査が無いための繰り返し |
| `BundleReplacerTests` の準備（一時フォルダ、`installed`、`siblings` の取得） | `testBundleReplacer` と `testBundleReplacerRestore` | 2 関数でほぼ同じ |
| 説明文「アプリから起動したプロセスはターミナルで使えるコマンドの場所を知らない」 | `BuildInfo.swift`、`BundleBuildProcedure.swift`（2 回）、`distributionBundleAssembler.js`、`BundleBuildProcedureTests.swift` | コメントの 5 重複 |

**偶然の一致（まとめなくてよい）**
- テストの `runShell`（`AppUpdateFixtures.swift`）と `CommandRunner.run`。どちらも `Process` を包むが、テストの準備が検査対象に依存しないための別実装で、正当。
- `AppUpdateRunner.run` の 2 つのオーバーロード。片方は進め方、片方は配線で、役割が違う。
- `UpdateDisplay`／`ErrorDisplay` がともに「内容を組み立てて `AppDelegate` が提示する」形であること。同じ設計の型を踏襲しているだけで、処理の重複ではない。
- `AppDelegate` の `ServerLifecycleBinding` の組み立てが起動時と `switchProject` で重なっているのは今回の差分より前からのもの。ただし今回、入れ替え失敗時の「サーバーの起動し直し」に `switchProject` を流用しており、名前と用途がずれた。

## 手当ての優先順位（提案）

1. R1: 同期の前に手元の変更の有無を調べ、あれば止めるか確認を取る
2. R2・R3・R9: `CommandRunner` の UTF-8 変換・タイムアウト・競合を直し、直接のテストを置く
3. R4・R5: 入れ替え〜開き直しを装置に切り出してテストし、入れ替えを「隣にコピー → 付け替え」にする。入れ替え失敗を組み立て失敗と区別する
4. R6・R7: 組み立てた配布物のバージョン照合と、タグ名 ⇄ バージョンの変換の一本化
5. `ls-remote` の解析を名前つきの関数にして、注釈つきタグのケースをテストする
