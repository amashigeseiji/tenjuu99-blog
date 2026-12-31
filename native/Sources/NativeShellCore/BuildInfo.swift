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
  /// この配布物を組み立てたときの、コマンドの探し場所（PATH）。
  /// アプリから起動したプロセスはターミナルで使えるコマンドの場所を知らないため、
  /// アプリ更新で組み立て直すときにこれを使う。書き込まれていない配布物では nil
  public let buildPath: String?

  public init(appVersion: String, sourceFolder: String, buildPath: String? = nil) {
    self.appVersion = appVersion
    self.sourceFolder = sourceFolder
    self.buildPath = buildPath
  }

  /// - Parameter url: 配布物の中の、情報が書き込まれた場所（BundleLayout.buildInfoURL）
  /// - Returns: 書き込まれた情報。書き込まれていない・読めないときは nil
  public static func load(from url: URL) -> BuildInfo? {
    guard let data = try? Data(contentsOf: url) else { return nil }
    return try? JSONDecoder().decode(BuildInfo.self, from: data)
  }
}
