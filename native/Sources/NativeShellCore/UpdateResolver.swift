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
    guard case .known(let names) = released, let currentNumbers = parse(current) else { return nil }
    let latest = names.compactMap(parse).max { isOlder($0, than: $1) }
    guard let latest, isOlder(currentNumbers, than: latest) else { return nil }
    return latest.map(String.init).joined(separator: ".")
  }

  /// 「0.6.0」「v0.6.0」の形だけをバージョンとして読む。それ以外の名前（nightly 等）は nil
  private static func parse(_ name: String) -> [Int]? {
    let body = name.hasPrefix("v") ? String(name.dropFirst()) : name
    let parts = body.split(separator: ".", omittingEmptySubsequences: false)
    guard parts.count == 3 else { return nil }
    let numbers = parts.compactMap { part in
      part.allSatisfy(\.isNumber) ? Int(part) : nil
    }
    return numbers.count == 3 ? numbers : nil
  }

  private static func isOlder(_ lhs: [Int], than rhs: [Int]) -> Bool {
    lhs.lexicographicallyPrecedes(rhs)
  }
}
