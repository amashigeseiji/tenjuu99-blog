import Foundation

/// @vocab 配布物ビルド手順
/// @test native/Tests/NativeShellCoreTests/BundleBuildProcedureTests.swift
///
/// 手順の中身はソースフォルダの scripts/app-bundle/build-app.sh にある。
/// 合わせた先のバージョンの手順で組み立てるため、アプリ側には手順を持たない。
public enum BundleBuildProcedure {
  /// - Returns: ソースフォルダの中の、手順の場所
  public static func scriptURL(sourceFolder: URL) -> URL {
    sourceFolder.appendingPathComponent("scripts/app-bundle/build-app.sh")
  }

  /// - Returns: 手順が組み立てた新しい配布物の場所
  public static func builtBundleURL(sourceFolder: URL) -> URL {
    sourceFolder.appendingPathComponent("dist-app/tenjuu99-blog.app")
  }

  /// ソースフォルダの今の中身から、新しい配布物を組み立てる。
  /// - Parameters:
  ///   - sourceFolder: ソースフォルダ
  ///   - onOutput: 経過を受け取る
  /// - Throws: 手順が失敗したとき
  public static func run(sourceFolder: URL, onOutput: @escaping (String) -> Void) throws {
    // アプリから起動したプロセスは、ターミナルで使えるコマンドの場所を知らない。
    // ログインシェルを通して、利用者の環境の設定を読み込んでから手順を動かす。
    let result = try CommandRunner.run(
      executableURL: URL(fileURLWithPath: "/bin/zsh"),
      arguments: ["-l", "-c", "exec /bin/sh \"$0\"", scriptURL(sourceFolder: sourceFolder).path],
      currentDirectoryURL: sourceFolder,
      onOutput: onOutput
    )
    guard result.succeeded else {
      throw AppUpdateStepError("新しい配布物を組み立てられませんでした（終了コード \(result.exitCode)）")
    }
  }
}
