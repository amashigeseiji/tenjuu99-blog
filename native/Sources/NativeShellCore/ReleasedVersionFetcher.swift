import Foundation

/// 出ているアプリのバージョンの一覧。取得できなかったときは「分からない」。
public enum ReleasedVersions: Equatable {
  /// 取得できた。リリースのタグの名前の一覧
  case known([String])
  /// 取得できなかった（つながらない・ソースフォルダが無い等）
  case unknown
}

/// @vocab リリースバージョン取得器
/// @test native/Tests/NativeShellCoreTests/ReleasedVersionFetcherTests.swift
public enum ReleasedVersionFetcher {
  /// - Parameters:
  ///   - sourceFolder: ソースフォルダ。その取得元に出ているバージョンを調べる
  ///   - timeout: 調べるのにかけてよい時間（秒）。超えたら「分からない」と答える
  /// - Returns: 出ているバージョンの一覧、または「分からない」
  public static func fetch(sourceFolder: URL, timeout: TimeInterval = 15) -> ReleasedVersions {
    guard
      let result = try? CommandRunner.runGit(
        ["ls-remote", "--tags", "origin"], in: sourceFolder, timeout: timeout),
      result.succeeded
    else { return .unknown }

    let prefix = "refs/tags/"
    var names: [String] = []
    for line in result.output.split(separator: "\n") {
      guard let range = line.range(of: prefix) else { continue }
      var name = String(line[range.upperBound...])
      // 注釈つきタグは、タグ自身と指す先（^{}）の 2 行で現れる
      if name.hasSuffix("^{}") { name.removeLast(3) }
      if !names.contains(name) { names.append(name) }
    }
    return .known(names)
  }
}
