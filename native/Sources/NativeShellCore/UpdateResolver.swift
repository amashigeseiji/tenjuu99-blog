import Foundation

/// @vocab 更新判定器
/// @test native/Tests/NativeShellCoreTests/UpdateResolverTests.swift
public enum UpdateResolver {
  /// - Parameters:
  ///   - current: 使っているアプリのバージョン
  ///   - released: 出ているバージョンの一覧（リリースバージョン取得器の結果）
  /// - Returns: 使っているバージョンより新しいもののうち、いちばん新しいバージョン。無ければ nil。
  ///   一覧が「分からない」とき・使っているバージョンが読めないときも nil
  public static func resolve(current: String, released: ReleasedVersions) -> String? {
    guard case .known(let tagNames) = released,
      let currentNumbers = ReleaseTag.numbers(of: current)
    else { return nil }

    // リリースのタグの形でない名前（nightly 等）は、バージョンとして数えない
    let latest = tagNames
      .compactMap(ReleaseTag.version(of:))
      .compactMap { version in ReleaseTag.numbers(of: version).map { (version, $0) } }
      .max { $0.1.lexicographicallyPrecedes($1.1) }
    guard let latest, currentNumbers.lexicographicallyPrecedes(latest.1) else { return nil }
    return latest.0
  }
}
