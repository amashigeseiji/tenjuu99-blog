# Mac アプリのインストール手順（git からビルド）

`Hangi.app` を、インストール先の Mac 上で git から取得してビルドする手順です。
コマンドはすべて「ターミナル」アプリに貼り付けて実行します。

所要時間の目安は 10〜20 分です（大半はダウンロードとビルドの待ち時間）。

## 1. 必要なものを入れる

必要なのは次の 3 つです。

- macOS 13 以上
- Xcode Command Line Tools（git と swift が入ります）
- Node.js 22 以上

### 1-1. Xcode Command Line Tools

```bash
xcode-select --install
```

ダイアログが出るので「インストール」を押します。
「すでにインストールされています」という内容のエラーが出た場合は、そのまま次へ進んでください。

### 1-2. Node.js

<https://nodejs.org/> から LTS 版のインストーラー（`.pkg`）をダウンロードして実行します。

> Homebrew で入れた Node は勧めません。ビルドに使った Node がそのままアプリに同梱されるため、
> 後で Homebrew を更新したときにアプリが起動しなくなる恐れがあります。

### 1-3. 確認

```bash
git --version
```

```bash
swift --version
```

```bash
node -v
```

3 つともバージョンが表示され、`node -v` が `v22` 以上なら準備完了です。
Node を入れた直後は、ターミナルを開き直してから確認してください。

## 2. ソースコードを取得する

```bash
git clone https://github.com/amashigeseiji/tenjuu99-blog.git ~/tenjuu99-blog
```

ホームフォルダの直下に `tenjuu99-blog` フォルダができます。

## 3. ビルドする

上から順に 1 つずつ実行します。

```bash
cd ~/tenjuu99-blog && npm ci
```

```bash
cd ~/tenjuu99-blog/native && swift build -c release
```

```bash
cd ~/tenjuu99-blog && node scripts/app-bundle/build-local.js
```

最後に `Assembled: .../dist-app/Hangi.app` と表示されれば成功です。

## 4. アプリケーションフォルダに置く

```bash
cp -R ~/tenjuu99-blog/dist-app/Hangi.app /Applications/
```

## 5. ブログ用のフォルダを用意する

アプリは起動時に「`blog.json` というファイルが入ったフォルダ」を選ぶよう求めます。
アプリ側では新規作成してくれないので、先に用意します。どちらか一方を選んでください。

### A. まず試してみるだけの場合

用意は不要です。手順 6 で、手順 2 で作った `tenjuu99-blog` フォルダ（ホームフォルダの直下）を選びます。
サンプルの記事が入っています。

### B. 自分のブログを新しく作る場合

```bash
mkdir ~/my-blog && cd ~/my-blog && npm i @tenjuu99/blog && npx create-blog
```

ホームフォルダの直下に `my-blog` フォルダができ、その中に `blog.json` と `src` フォルダが作られます。
手順 6 ではこの `my-blog` フォルダを選びます。

## 6. 起動する

```bash
open /Applications/Hangi.app
```

（Finder の「アプリケーション」からダブルクリックしても同じです）

1. フォルダを選ぶダイアログが出るので、手順 5 で決めたフォルダを選びます。
2. しばらく待つと編集画面が表示されます。

選んだフォルダは記憶されるので、次回からはダイアログは出ません。
別のフォルダに切り替えたいときは、メニューの「ファイル」→「コンテンツフォルダを変更…」を使います。

## うまくいかないとき

### 「サーバーの起動に失敗しました」と表示される

ログの置き場所を開いて、一番新しいファイルの内容を確認します。

```bash
open ~/Library/Logs/Hangi/
```

### 「開発元を確認できない」などの警告で開けない

この手順どおり自分の Mac でビルドした場合は通常出ません。
出た場合は、Finder でアプリを右クリック →「開く」を選ぶか、
「システム設定」→「プライバシーとセキュリティ」の「このまま開く」を押してください。

### ビルドをやり直したい

手順 3 と 4 をもう一度実行します。

## 新しいバージョンに更新する

新しいバージョンが出ていると、アプリを開いたときに、ウィンドウのいちばん上に
「新しいバージョン 0.7.0 があります」のような知らせが出ます。

1. 知らせの右にある「更新する」を押します。
2. 知らせが「更新しています…」に変わります。数分かかります。そのあいだも編集は続けられます。
3. 「準備ができました」に変わったら、「開き直す」を押します。
4. アプリがいったん閉じて、新しいバージョンで自動的に開き直します。

ブログ用のフォルダの中身は変わりません。開き直したあとも、同じフォルダが開きます。

今のバージョンは、メニューの「Hangi」→「Hangi について」で確認できます。

> 更新には、手順 2 で作った `tenjuu99-blog` フォルダ（ホームフォルダの直下）を使います。
> このフォルダは消したり、別の場所へ動かしたりしないでください。
> 無くなると、新しいバージョンの知らせが出なくなります。

### 「このままでは更新できません」と表示されたとき

手順 5 で A（まず試してみるだけ）を選び、`tenjuu99-blog` フォルダをそのままブログ用に使っている場合に出ます。
このフォルダは更新のときに新しいバージョンの中身に置き換わるため、記事を守るために更新を止めています。

手順 5 の B でブログ用のフォルダを別に作り、メニューの「ファイル」→「コンテンツフォルダを変更…」で切り替えてから、もう一度「更新する」を押してください。
残したい記事があれば、先に新しいフォルダへ移してください。

### 「更新に失敗しました」と表示されたとき

今のバージョンは、そのまま使えます。

- 「もう一度試す」を押すと、更新をやり直します。ネットワークが一時的に切れていた場合などは、これで通ります。
- 「ログを表示」を押すと、更新の記録が Finder で開きます。原因を調べるときや、人に相談するときに使います。

### 知らせが出ないバージョンから更新する

アプリの中から更新できるのは、この仕組みが入ったバージョンからです。
それより前のアプリを使っている場合は、一度だけ、ターミナルで更新します。アプリを終了してから実行してください。

```bash
cd ~/tenjuu99-blog && git checkout main && git pull && sh scripts/app-bundle/build-app.sh
```

```bash
rm -rf /Applications/Hangi.app /Applications/tenjuu99-blog.app && cp -R ~/tenjuu99-blog/dist-app/Hangi.app /Applications/
```

次からは、アプリの中から更新できます。

### 「tenjuu99-blog」という名前のアプリから更新する

このアプリは、以前は「tenjuu99-blog」という名前でした（バージョン 0.7.1 まで）。
名前が変わったため、「tenjuu99-blog」からは、アプリの中の「更新する」では更新できません。
「更新する」を押すと、しばらくして「更新に失敗しました」と表示されます。今のバージョンは、そのまま使えます。

一度だけ、ターミナルで入れ直します。アプリを終了してから実行してください。

```bash
cd ~/tenjuu99-blog && git checkout main && git pull && sh scripts/app-bundle/build-app.sh
```

```bash
rm -rf /Applications/tenjuu99-blog.app && cp -R ~/tenjuu99-blog/dist-app/Hangi.app /Applications/
```

アプリケーションフォルダの「Hangi」を開きます。ブログ用のフォルダは、前と同じものが開きます。
次からは、アプリの中から更新できます。

> ログの場所も `~/Library/Logs/Hangi/` に変わりました。前のログは `~/Library/Logs/tenjuu99-blog/` に残ります。不要なら Finder から削除してください。

## アンインストール

アプリを削除します。

```bash
rm -rf /Applications/Hangi.app
```

ブログ用のフォルダ（`~/my-blog` など）は消えません。不要なら Finder から削除してください。

ソースコードのフォルダ（`~/tenjuu99-blog`）も不要なら、Finder から削除してください。

> 手順 5 で A（まず試してみるだけ）を選んだ場合、書いた記事は `~/tenjuu99-blog` の中にあります。
> 残したい記事があれば、削除する前に別の場所へ移してください。

## 付録: GitHub に SSH キーを設定する

アプリのインストール自体には不要です。自分のブログを GitHub に push するときなど、
GitHub に SSH で接続したい場合に行います。GitHub のアカウントが必要です。

### 1. すでにキーがあるか確認する

```bash
ls ~/.ssh/id_ed25519.pub
```

ファイル名が表示されたら、すでにキーがあります。手順 2 を飛ばして手順 3 へ進んでください。
`No such file or directory` と出たら、手順 2 へ進みます。

### 2. キーを作る

```bash
ssh-keygen -t ed25519
```

質問が 3 回出ます。

1. `Enter file in which to save the key` … 何も入力せず Enter
2. `Enter passphrase` … キーを守るためのパスフレーズを入力して Enter（入力中の文字は表示されません）
3. `Enter same passphrase again` … 同じものをもう一度入力して Enter

### 3. キーを Mac に覚えさせる

パスフレーズを毎回入力しなくて済むように、設定を追加してキーチェーンに登録します。

```bash
mkdir -p ~/.ssh && cat >> ~/.ssh/config <<'EOF'

Host github.com
  AddKeysToAgent yes
  UseKeychain yes
  IdentityFile ~/.ssh/id_ed25519
EOF
```

```bash
ssh-add --apple-use-keychain ~/.ssh/id_ed25519
```

パスフレーズを聞かれたら、手順 2 で決めたものを入力します。

### 4. 公開鍵をコピーする

```bash
pbcopy < ~/.ssh/id_ed25519.pub
```

何も表示されませんが、クリップボードにコピーされています。
コピーするのは `.pub` が付いたほう（公開鍵）です。付いていないほうは他人に渡さないでください。

### 5. GitHub に登録する

1. ブラウザで <https://github.com/settings/ssh/new> を開きます（サインインが必要です）。
2. 「Title」に、どの Mac のキーかわかる名前を入れます（例: `MacBook Air`）。
3. 「Key type」は `Authentication Key` のままにします。
4. 「Key」の欄に貼り付けます（Command + V）。
5. 「Add SSH key」を押します。

### 6. 接続を確認する

```bash
ssh -T git@github.com
```

初回は `Are you sure you want to continue connecting (yes/no/[fingerprint])?` と聞かれるので、
`yes` と入力して Enter を押します。

`Hi （自分のユーザー名）! You've successfully authenticated, but GitHub does not provide shell access.`
と表示されれば成功です。

`Permission denied (publickey)` と出た場合は、手順 4 と 5 をやり直してください。
