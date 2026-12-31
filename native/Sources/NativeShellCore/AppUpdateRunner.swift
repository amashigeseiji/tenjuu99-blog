import Foundation

/// @vocab アプリ更新進行器
/// @test native/Tests/NativeShellCoreTests/AppUpdateRunnerTests.swift
public enum AppUpdateRunner {
  /// アプリ更新の手順 1 つ。経過の受け取り手を渡されて動き、失敗したら throw する
  public typealias Step = (_ onOutput: @escaping (String) -> Void) throws -> Void

  /// アプリ更新を始めてよい置き方かを確かめる。
  ///
  /// アプリ更新は、ソースフォルダの中身を新しいバージョンに合わせ、その中の出力先に新しい配布物を組み立てる。
  /// そのため次の置き方では、始めると利用者のものや動いているアプリを書き換えてしまう。
  /// - コンテンツルートがソースフォルダ（またはその中）にある: 同期が、保存した記事を作業フォルダから退避してしまう
  /// - 動いている配布物が組み立ての出力先そのものである: 組み立てが、動いているアプリを書き換えてしまう
  /// - Parameters:
  ///   - sourceFolder: ソースフォルダ
  ///   - contentRoot: 開いているコンテンツルート（まだ決まっていなければ nil）
  ///   - installedBundle: 動いている配布物の場所
  /// - Returns: 始められない理由（アプリ利用者に示す文）。始めてよければ nil
  public static func blockingReason(
    sourceFolder: URL, contentRoot: URL?, installedBundle: URL
  ) -> String? {
    func components(_ url: URL) -> [String] {
      url.resolvingSymlinksInPath().standardizedFileURL.pathComponents
    }
    let source = components(sourceFolder)
    if let contentRoot, components(contentRoot).starts(with: source) {
      return "ブログ用のフォルダが、アプリのソースのフォルダ（\(sourceFolder.path)）の中にあるため、"
        + "アプリの中からは更新できません。更新すると、保存した記事が書き換わるおそれがあります。"
        + "ブログ用のフォルダを別の場所に用意して「コンテンツフォルダを変更…」で切り替えるか、ターミナルで更新してください。"
    }
    let built = BundleBuildProcedure.builtBundleURL(sourceFolder: sourceFolder)
    if components(installedBundle) == components(built) {
      return "このアプリは、組み立ての出力先（\(built.path)）から直接開かれているため、"
        + "アプリの中からは更新できません。更新すると、動いているアプリ自身が書き換わります。"
        + "アプリをアプリケーションフォルダなど別の場所に置いて開き直すか、ターミナルで更新してください。"
    }
    return nil
  }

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
