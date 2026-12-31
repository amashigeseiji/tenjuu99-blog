#!/bin/sh
# @vocab: 配布物ビルド手順
#
# ソースフォルダの今の中身から、新しい配布物（dist-app/tenjuu99-blog.app）を組み立てる。
# アプリ更新のときは、アプリがソースフォルダを新しいバージョンの中身に合わせたあとで、
# その中身に入っているこの手順を動かす（手順そのものもバージョンと一緒に替わる）。
# 手で組み立てるときも、同じ手順を使える:
#
#   sh scripts/app-bundle/build-app.sh
#
# 入っている配布物（/Applications など）には触れない。
set -e

cd "$(dirname "$0")/../.."

echo "==> 依存を取得します"
npm ci

echo "==> アプリ本体をビルドします"
(cd native && swift build -c release)

echo "==> 配布物を組み立てます"
node scripts/app-bundle/build-local.js
