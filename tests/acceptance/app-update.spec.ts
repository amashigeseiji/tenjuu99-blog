import { test } from '@playwright/test'

// 出典: plans/app-update/user-story.md（2026-12-31）
//
// 受け入れの骨組み。シナリオの本文は、実装のあと /tdd-userstory run で書く。

test.describe('US-01: 新しいバージョンが出たことを、アプリを開けば知れる', () => {
  test.fixme('シナリオ 1: 新しいバージョンが出ているとき、開くと知らせが出る', async () => {})
  test.fixme('シナリオ 2: 使っているバージョンがいちばん新しいとき、知らせは出ない', async () => {})
  test.fixme('シナリオ 3: ネットにつながらないときも、いつもどおり開く', async () => {})
  test.fixme('シナリオ 4: 知らせが出ても、替えないまま使い続けられる', async () => {})
})

test.describe('US-02: アプリの中の操作だけで新しいバージョンに替えられる', () => {
  test.fixme('シナリオ 1: 知らせから更新して、新しいバージョンで開き直す', async () => {})
  test.fixme('シナリオ 2: 替えるのに失敗しても、それまでのバージョンがそのまま使える', async () => {})
  test.fixme('シナリオ 3: バージョンを替えても、手元のものは変わらない', async () => {})
})
