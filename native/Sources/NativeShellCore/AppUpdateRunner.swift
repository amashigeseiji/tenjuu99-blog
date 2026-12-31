import Foundation

/// @vocab アプリ更新進行器
/// @test native/Tests/NativeShellCoreTests/AppUpdateRunnerTests.swift
public enum AppUpdateRunner {
  /// アプリ更新の手順 1 つ。経過の受け取り手を渡されて動き、失敗したら throw する
  public typealias Step = (_ onOutput: @escaping (String) -> Void) throws -> Void

  /// アプリ更新を始めから終わりまで進める。入っている配布物には触れない。
  /// - Parameters:
  ///   - sync: ソースフォルダを新しいバージョンの中身に合わせる手順
  ///   - build: 新しい配布物を組み立てる手順
  ///   - log: 経過の記録先
  ///   - onStateChange: アプリ更新の状態が変わるたびに呼ばれる
  /// - Returns: 進んだ先の状態（開き直し待ち、または失敗）
  @discardableResult
  public static func run(
    sync: Step,
    build: Step,
    log: @escaping (String) -> Void,
    onStateChange: (AppUpdateState) -> Void
  ) -> AppUpdateState {
    onStateChange(.updating)
    do {
      log("ソースフォルダを新しいバージョンの中身に合わせます\n")
      try sync(log)
      log("新しい配布物を組み立てます\n")
      try build(log)
    } catch {
      log("アプリ更新に失敗しました: \(error)\n")
      onStateChange(.failed)
      return .failed
    }
    log("新しい配布物の準備ができました\n")
    onStateChange(.awaitingRelaunch)
    return .awaitingRelaunch
  }

  /// ソースフォルダ同期器と配布物ビルド手順を使って、アプリ更新を進める。
  /// - Parameters:
  ///   - version: 替える先のアプリのバージョン
  ///   - sourceFolder: ソースフォルダ
  ///   - searchPath: 入っている配布物を組み立てたときの、コマンドの探し場所
  ///   - log: 経過の記録先
  ///   - onStateChange: アプリ更新の状態が変わるたびに呼ばれる
  /// - Returns: 進んだ先の状態（開き直し待ち、または失敗）
  @discardableResult
  public static func run(
    version: String,
    sourceFolder: URL,
    searchPath: String? = nil,
    log: @escaping (String) -> Void,
    onStateChange: (AppUpdateState) -> Void
  ) -> AppUpdateState {
    run(
      sync: { onOutput in
        try SourceFolderSyncer.sync(sourceFolder: sourceFolder, version: version, onOutput: onOutput)
      },
      build: { onOutput in
        try BundleBuildProcedure.run(
          sourceFolder: sourceFolder, searchPath: searchPath, onOutput: onOutput)
        try BundleBuildProcedure.verifyBuiltVersion(sourceFolder: sourceFolder, expected: version)
      },
      log: log,
      onStateChange: onStateChange
    )
  }
}
