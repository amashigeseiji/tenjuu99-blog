import Foundation

/// アプリ更新の手順が失敗したことを表すエラー
public struct AppUpdateStepError: Error, CustomStringConvertible {
  public let description: String

  public init(_ description: String) {
    self.description = description
  }
}

/// @vocab ソースフォルダ同期器
/// @test native/Tests/NativeShellCoreTests/SourceFolderSyncerTests.swift
public enum SourceFolderSyncer {
  /// ソースフォルダを、指定したバージョンの中身に合わせる。
  /// 手元の変更が残っていても、指定したバージョンの中身に揃える。
  /// - Parameters:
  ///   - sourceFolder: ソースフォルダ
  ///   - version: 合わせる先のアプリのバージョン（例: 0.7.0）
  ///   - onOutput: 経過を受け取る
  /// - Throws: 取得元に届かない・そのバージョンが出ていないとき
  public static func sync(
    sourceFolder: URL, version: String, onOutput: @escaping (String) -> Void
  ) throws {
    let tag = "v\(version)"
    let steps: [[String]] = [
      ["fetch", "--tags", "--force", "origin"],
      ["checkout", "--force", "--detach", "refs/tags/\(tag)"],
    ]
    for arguments in steps {
      let result = try CommandRunner.runGit(arguments, in: sourceFolder, onOutput: onOutput)
      guard result.succeeded else {
        throw AppUpdateStepError("ソースフォルダをバージョン \(version) に合わせられませんでした")
      }
    }
  }
}
