import Foundation
import NativeShellCore

private struct StepError: Error {}

// アプリ更新進行器は、アプリ更新を「更新中」から「開き直し待ち」または「失敗」へ進められる
func testAppUpdateRunner(_ t: TestCase) {
  // 始めると利用者のものや動いているアプリを書き換えてしまう置き方のときは、始める前に理由を返す
  let source = URL(fileURLWithPath: "/Users/someone/tenjuu99-blog")
  let installed = URL(fileURLWithPath: "/Applications/tenjuu99-blog.app")
  t.expect(
    AppUpdateRunner.blockingReason(
      sourceFolder: source, contentRoot: URL(fileURLWithPath: "/Users/someone/my-blog"),
      installedBundle: installed) == nil,
    "コンテンツルートがソースフォルダの外にあり、配布物が別の場所に入っていれば、始められる")
  t.expect(
    AppUpdateRunner.blockingReason(sourceFolder: source, contentRoot: nil, installedBundle: installed)
      == nil,
    "コンテンツルートがまだ決まっていなくても、始められる")
  t.expect(
    AppUpdateRunner.blockingReason(sourceFolder: source, contentRoot: source, installedBundle: installed)
      != nil,
    "コンテンツルートがソースフォルダそのものなら、始めない（同期が記事を書き換えてしまう）")
  t.expect(
    AppUpdateRunner.blockingReason(
      sourceFolder: source, contentRoot: source.appendingPathComponent("sites/mine/"),
      installedBundle: installed) != nil,
    "コンテンツルートがソースフォルダの中にあれば、始めない")
  t.expect(
    AppUpdateRunner.blockingReason(
      sourceFolder: source, contentRoot: URL(fileURLWithPath: "/Users/someone/tenjuu99-blog-posts"),
      installedBundle: installed) == nil,
    "名前の頭が同じだけの別のフォルダは、ソースフォルダの中とはみなさない")
  t.expect(
    AppUpdateRunner.blockingReason(
      sourceFolder: source, contentRoot: URL(fileURLWithPath: "/Users/someone/my-blog"),
      installedBundle: BundleBuildProcedure.builtBundleURL(sourceFolder: source)) != nil,
    "動いている配布物が組み立ての出力先そのものなら、始めない（組み立てが動いているアプリを書き換えてしまう）")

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
