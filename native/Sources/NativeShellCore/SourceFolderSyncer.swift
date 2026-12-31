import Foundation

/// @vocab ソースフォルダ同期器
/// @test native/Tests/NativeShellCoreTests/SourceFolderSyncerTests.swift
public enum SourceFolderSyncer {
  /// 取得元とのやりとり 1 回にかけてよい時間（秒）。超えたら失敗として扱う
  private static let commandTimeout: TimeInterval = 300

  /// ソースフォルダを、指定したバージョンの中身に合わせる。
  /// 手元の変更が残っていたら、消さずに退避してから（git の stash に入れる）、指定したバージョンの中身に揃える。
  /// 追跡されていないファイルには触れない。
  /// - Parameters:
  ///   - sourceFolder: ソースフォルダ
  ///   - version: 合わせる先のアプリのバージョン（例: 0.7.0）
  ///   - onOutput: 経過を受け取る
  /// - Throws: 取得元に届かない・そのバージョンが出ていない・時間切れのとき
  public static func sync(
    sourceFolder: URL, version: String, onOutput: @escaping (String) -> Void
  ) throws {
    let failure = AppUpdateStepError("ソースフォルダをバージョン \(version) に合わせられませんでした")
    func git(_ arguments: [String]) throws -> CommandResult {
      let result = try CommandRunner.runGit(
        arguments, in: sourceFolder, timeout: commandTimeout, onOutput: onOutput)
      guard result.succeeded else { throw failure }
      return result
    }

    _ = try git(["fetch", "--tags", "--force", "origin"])

    let status = try git(["status", "--porcelain", "--untracked-files=no"])
    if !status.output.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
      onOutput("ソースフォルダに手元の変更があります。退避してから進めます（git stash list で確認できます）\n")
      // 退避は記録（コミット）を作る。利用者の名前の設定が無くても進められるよう、ここで名前を与える
      _ = try git([
        "-c", "user.name=tenjuu99-blog", "-c", "user.email=app-update@localhost",
        "stash", "push", "--message", "tenjuu99-blog: バージョン \(version) への更新の前の変更",
      ])
    }

    _ = try git(["checkout", "--detach", "refs/tags/\(ReleaseTag.name(for: version))"])
  }
}
