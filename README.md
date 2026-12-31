# @tenjuu99/blog

静的なブログを作るのにどうして React を必要としてしまったんですか

`@tenjuu99/blog` は、Markdownファイルから静的HTMLサイトを生成する軽量な静的サイトジェネレーターです。

## クイックスタート

```bash
npm i @tenjuu99/blog
npx create-blog
npx server
```

詳細な使い方は [チュートリアル](docs/tutorial.md) をご覧ください。

## ドキュメント

- **[チュートリアル (docs/tutorial.md)](docs/tutorial.md)** - 初めての方向けの入門ガイド
- **[技術仕様書 (docs/spec.md)](docs/spec.md)** - 詳細な技術仕様とリファレンス
- **[開発ガイド (docs/develop.md)](docs/develop.md)** - ライブラリ開発者向けガイド
- **[CLAUDE.md](CLAUDE.md)** - AI開発アシスタント向け参照ドキュメント

## 主な特徴

- Markdownファイルベースのコンテンツ管理
- フロントマターによるメタデータ定義
- テンプレートエンジン機能（変数展開、条件分岐、スクリプト実行）
- ホットリロード対応の開発サーバー
- CSSの自動結合・minify・キャッシュバスト
- ヘルパー関数による拡張性
- パッケージシステムによる機能拡張
  - **category パッケージ**: 階層型カテゴリーの自動ページ生成、複数カテゴリーシステムのサポート

## Mac アプリ「Hangi」

`@tenjuu99/blog` は、Mac アプリとしても使えます。アプリの名前は Hangi（版木）です。
開発サーバーと編集画面を、ひとつの Mac のウィンドウとして開きます。

インストールの手順は [docs/install-mac-app.md](docs/install-mac-app.md) をご覧ください。

npm のパッケージ名は `@tenjuu99/blog` のままです。Hangi は Mac アプリの名前です。

## システム要件

- Node.js >= 21.7

## ライセンス

MIT
