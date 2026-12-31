import Foundation

/// @vocab アプリのバージョン
/// @vocab ソースフォルダ
/// @test native/Tests/NativeShellCoreTests/BuildInfoTests.swift
///
/// 配布物組み立て器が組み立てのときに配布物へ書き込んだ情報。
public struct BuildInfo: Equatable, Decodable {
  /// この配布物のアプリのバージョン
  public let appVersion: String
  /// この配布物を組み立てたソースフォルダの場所
  public let sourceFolder: String

  public init(appVersion: String, sourceFolder: String) {
    self.appVersion = appVersion
    self.sourceFolder = sourceFolder
  }

  /// - Parameter url: 配布物の中の、情報が書き込まれた場所（BundleLayout.buildInfoURL）
  /// - Returns: 書き込まれた情報。書き込まれていない・読めないときは nil
  public static func load(from url: URL) -> BuildInfo? {
    guard let data = try? Data(contentsOf: url) else { return nil }
    return try? JSONDecoder().decode(BuildInfo.self, from: data)
  }
}
