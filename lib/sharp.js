/**
 * sharp の再エクスポート。
 *
 * packages/ 配下のサーバーコードは利用側プロジェクトの .cache/server へ複製されてから
 * 実行されるため、そこから直接 `import sharp from 'sharp'` すると、利用側プロジェクトの
 * node_modules を起点に解決される。pnpm のように依存の依存をトップへ置かない
 * パッケージマネージャーでは sharp が見つからない。
 *
 * lib/ は複製されず @tenjuu99/blog パッケージの中で実行されるので、sharp の import を
 * ここ 1 か所に置き、packages/ 側は `@tenjuu99/blog/lib/sharp.js` 経由で使う。
 */
export { default } from 'sharp'
