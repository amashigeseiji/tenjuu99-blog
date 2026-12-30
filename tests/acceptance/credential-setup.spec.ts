import { test } from '@playwright/test'

// 出典: plans/credential-setup/user-story.md（2026-12-31）
// スケルトン。シナリオの本文は /tdd-userstory run で実体化する。

test.describe('US-01: トークンを知らずに、アプリの中の操作だけで GitHub に届く状態にする', () => {
  test.fixme('シナリオ 1: 開けなかったコンテンツルートを、GitHub につないで開く', async () => {})
  test.fixme('シナリオ 2: 一度つなげば、そのまま公開できる', async () => {})
  test.fixme('シナリオ 3: 開いているコンテンツルートで、公開できない場面からつなぐ', async () => {})
  test.fixme('シナリオ 4: 前に取り寄せたテンプレートで開いているときに、つなぎ直す', async () => {})
  test.fixme('シナリオ 5: GitHub の画面で許可しなかった', async () => {})
  test.fixme('シナリオ 6: つないだが、テンプレートの置き場を読む許しが無い', async () => {})
  test.fixme('シナリオ 7: 用意された認証情報は手元だけに置かれる', async () => {})
})
