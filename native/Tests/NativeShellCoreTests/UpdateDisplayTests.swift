import Foundation
import NativeShellCore

// 更新表示は、新しいバージョンの知らせの内容を組み立てられる
func testUpdateDisplayNotice(_ t: TestCase) {
  let notice = UpdateDisplay.compose(newVersion: "0.7.0", state: .notStarted)
  t.expect(notice != nil, "新しいバージョンがあるときは知らせを出す")
  t.expect(notice?.message.contains("0.7.0") == true, "どのバージョンが出ているかが分かる")
  t.expect(notice?.actions.map(\.action) == [.startUpdate], "更新を始める操作だけを受ける")

  t.expect(
    UpdateDisplay.compose(newVersion: nil, state: .notStarted) == nil,
    "新しいバージョンが無いとき・分からないときは何も出さない")
}

// 更新表示は、アプリ更新の状態ごとに知らせの内容を組み立てられる
func testUpdateDisplayStates(_ t: TestCase) {
  let updating = UpdateDisplay.compose(newVersion: "0.7.0", state: .updating)
  t.expect(updating?.actions.isEmpty == true, "更新中は操作を受けない")
  t.expect(updating?.message.contains("0.7.0") == true, "更新中もどのバージョンかが分かる")

  let awaiting = UpdateDisplay.compose(newVersion: "0.7.0", state: .awaitingRelaunch)
  t.expect(awaiting?.actions.map(\.action) == [.relaunch], "開き直し待ちは、開き直す操作を受ける")

  let failed = UpdateDisplay.compose(newVersion: "0.7.0", state: .failed)
  t.expect(
    failed?.actions.map(\.action) == [.startUpdate, .revealLog],
    "失敗のときは、やり直す操作とログを見る操作を受ける")

  let messages = [updating, awaiting, failed].compactMap { $0?.message }
  t.expect(Set(messages).count == 3, "状態は文言で区別できる（実際: \(messages)）")
}
