#!/bin/sh
# @vocab: 配布物ビルド手順
#
# ソースフォルダの今の中身から、新しい配布物（dist-app/Hangi.app）を組み立てる。
# アプリ更新のときは、アプリがソースフォルダを新しいバージョンの中身に合わせたあとで、
# その中身に入っているこの手順を動かす（手順そのものもバージョンと一緒に替わる）。
# 手で組み立てるときも、同じ手順を使える:
#
#   sh scripts/app-bundle/build-app.sh
#
# 入っている配布物（/Applications など）には触れない。
#
# バージョンをまたぐ約束: アプリ更新では、入っている古いアプリがこの手順を動かす。
# この手順の場所（scripts/app-bundle/build-app.sh）、引数なしで /bin/sh から動くこと、
# 配布物のできる場所（dist-app/Hangi.app）を変えると、過去のバージョンからの更新が壊れる。
# 詳しくは native/Sources/NativeShellCore/BundleBuildProcedure.swift を参照。
#
# アプリの名前を tenjuu99-blog から Hangi に変えたときに、配布物のできる場所も変えた。
# 古い名前のアプリ（0.7.1 まで）は dist-app/tenjuu99-blog.app を取りに行くので、
# そこからの更新は、組み立てのあとのバージョンの確認で失敗する
# （入れ直しの手順は docs/install-mac-app.md）。
set -e

cd "$(dirname "$0")/../.."

echo "==> 依存を取得します"
npm ci

echo "==> アプリ本体をビルドします"
(cd native && swift build -c release)

echo "==> 配布物を組み立てます"
node scripts/app-bundle/build-local.js
