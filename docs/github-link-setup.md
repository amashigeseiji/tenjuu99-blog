# GitHub につなぐアプリの登録を差し替える

「GitHub につなぐ」画面は、何も設定しなくても使えます。GitHub に登録済みのアプリの Client ID が、
既定値として入っているためです。**ふつうに使うぶんには、この手順は要りません。**

この手順が要るのは、自分で登録したアプリに差し替えたいときです
（たとえば、GitHub の許可の画面に出る名前を変えたい、既定のアプリが使えなくなった、など）。
GitHub にアプリを登録し、そこで得た Client ID を設定に入れます。所要時間の目安は 5 分です。

Client ID は、このアプリを使う全員に共通の、秘密ではない値です。

## 1. GitHub にアプリを登録する

1. GitHub の右上のアイコン → **Settings** → 左のメニューの一番下の **Developer settings** → **OAuth Apps** → **New OAuth App** を開きます。
2. フォームを次のように埋めます。

   | 項目 | 入れる値 |
   |---|---|
   | Application name | 好きな名前（GitHub の許可の画面に表示されます） |
   | Homepage URL | リポジトリの URL など（表示用です） |
   | Authorization callback URL | `http://127.0.0.1/` |
   | Enable Device Flow | **チェックを入れる** |

3. **Register application** を押します。
4. 表示された **Client ID** を控えます。

補足:

- **Authorization callback URL** は入力必須ですが、このアプリの方式（デバイスフロー）では使われません。
  関係のない外のサイトを指さないよう、`http://127.0.0.1/` を入れておきます。
- **Enable Device Flow** にチェックが無いと、つなぐ画面で「手続きを始められませんでした」になります。
- **Client secret** は作らなくて構いません。このアプリは使いません。
- Client ID は秘密の値ではありません。`blog.json` に書いてコミットしても問題ありません。

GitHub 公式の説明は、[Creating an OAuth app](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app) と
[Authorizing OAuth apps（Device flow の節）](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#device-flow) にあります。

## 2. Client ID を設定に入れる

コンテンツルートの `blog.json` に足します。

```json
{
  "github_link": { "client_id": "控えた Client ID" }
}
```

`blog.json` に書きたくないときは、環境変数でも渡せます（両方あるときは環境変数が優先されます）。

```bash
BLOG_GITHUB_CLIENT_ID=控えたClientID npm run dev
```

## 3. つないでみる

前提: 「GitHub につなぐ」への案内が出るのは、`blog.json` で GitHub を使う設定になっているコンテンツルートです
（`publish.means` が `github`、または `template_source.github` の指定がある）。

1. すでに認証情報がある場合は、コンテンツルートの `.blog/credentials.json` を別の名前にして一時的にどかします。
2. コンテンツルートを開きます（`npm run dev`、または Mac アプリ）。
3. 編集画面の代わりに「GitHub につなぐ」画面が出るので、ボタンを押します。
4. 表示された接続コードを、開いた GitHub の画面に入れて許可します。
5. 自動で編集画面に進めば成功です。`.blog/credentials.json` が新しく作られています。

認証情報が無くても開けるコンテンツルート（テンプレートを別の置き場から取り寄せていない場合）では、
編集画面がそのまま開き、フッターに「GitHub につながっていません。→ GitHub につなぐ」と表示されます。
そこから同じ画面に進めます。

## うまくいかないとき

| 画面の表示 | 確かめること |
|---|---|
| 「手続きを始められませんでした」 | 差し替えた場合: GitHub のアプリの設定で **Enable Device Flow** にチェックが入っているか。Client ID の写し間違いが無いか |
| 「GitHub と通信できませんでした」 | ネットワークの接続 |
| 「時間内に許可を確かめられなかった」 | 接続コードには期限があります。「もう一度つなぐ」でやり直します |
| 「つながりましたが、テンプレートの置き場には届きませんでした」 | つなぎ直しても解けません。テンプレートを管理している人に、読めるようにしてもらう必要があります |

## 取り消したいとき

- 手元: コンテンツルートの `.blog/credentials.json` を消します。
- GitHub 側: **Settings** → **Applications** → **Authorized OAuth Apps** から、登録したアプリの許可を取り消します。

このアプリが求める許可は `repo`（あなたが読み書きできるリポジトリ全体）です。
