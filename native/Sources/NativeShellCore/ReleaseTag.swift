import Foundation

/// @vocab アプリのバージョン
/// @test native/Tests/NativeShellCoreTests/UpdateResolverTests.swift
///
/// リリースのタグの名前と、アプリのバージョンの対応。
/// リリースのタグは「v」に続けてバージョン（例: v0.7.0）と名付ける約束で、判定と同期が同じ対応を使う。
public enum ReleaseTag {
  /// - Returns: そのバージョンのリリースのタグの名前（0.7.0 → v0.7.0）
  public static func name(for version: String) -> String {
    "v\(version)"
  }

  /// - Returns: タグの名前が表すバージョン（v0.7.0 → 0.7.0）。リリースのタグの形でなければ nil
  public static func version(of tagName: String) -> String? {
    guard tagName.hasPrefix("v") else { return nil }
    let version = String(tagName.dropFirst())
    return numbers(of: version) == nil ? nil : version
  }

  /// - Returns: バージョンを数の並びにしたもの（0.10.0 → [0, 10, 0]）。「数.数.数」の形でなければ nil
  static func numbers(of version: String) -> [Int]? {
    let parts = version.split(separator: ".", omittingEmptySubsequences: false)
    guard parts.count == 3 else { return nil }
    let numbers = parts.compactMap { part in
      part.allSatisfy(\.isASCII) && part.allSatisfy(\.isNumber) ? Int(part) : nil
    }
    return numbers.count == 3 ? numbers : nil
  }
}
