import Foundation
import NativeShellCore

private struct StepError: Error {}

// アプリ更新進行器は、アプリ更新を「更新中」から「開き直し待ち」または「失敗」へ進められる
func testAppUpdateRunner(_ t: TestCase) {
  // 同期も組み立ても成功すれば、開き直し待ちになる
  var states: [AppUpdateState] = []
  var order: [String] = []
  var log = ""
  let succeeded = AppUpdateRunner.run(
    sync: { onOutput in
      order.append("sync")
      onOutput("synced\n")
    },
    build: { onOutput in
      order.append("build")
      onOutput("built\n")
    },
    log: { log += $0 },
    onStateChange: { states.append($0) }
  )
  t.expect(succeeded == .awaitingRelaunch, "成功すれば開き直し待ち")
  t.expect(states == [.updating, .awaitingRelaunch], "更新中を経て開き直し待ちへ進む（実際: \(states)）")
  t.expect(order == ["sync", "build"], "ソースフォルダを合わせてから組み立てる")
  t.expect(log.contains("synced") && log.contains("built"), "経過を記録に渡す")

  // 同期で失敗したら、組み立てずに失敗になる
  states = []
  var built = false
  log = ""
  let syncFailed = AppUpdateRunner.run(
    sync: { _ in throw StepError() },
    build: { _ in built = true },
    log: { log += $0 },
    onStateChange: { states.append($0) }
  )
  t.expect(syncFailed == .failed, "同期の失敗は失敗")
  t.expect(states == [.updating, .failed], "更新中を経て失敗へ進む（実際: \(states)）")
  t.expect(!built, "同期に失敗したら組み立てない")
  t.expect(!log.isEmpty, "失敗したことを記録に渡す")

  // 組み立てで失敗したら、失敗になる
  let buildFailed = AppUpdateRunner.run(
    sync: { _ in },
    build: { _ in throw StepError() },
    log: { _ in },
    onStateChange: { _ in }
  )
  t.expect(buildFailed == .failed, "組み立ての失敗は失敗")
}
