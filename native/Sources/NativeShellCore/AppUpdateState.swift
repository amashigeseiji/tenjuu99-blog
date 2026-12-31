import Foundation

/// @vocab アプリ更新
/// アプリ更新の状態。
public enum AppUpdateState: Equatable {
  /// まだ始めていない
  case notStarted
  /// 更新中
  case updating
  /// 開き直し待ち
  case awaitingRelaunch
  /// 失敗
  case failed
}

/// アプリ更新の手順が失敗したことを表すエラー
public struct AppUpdateStepError: Error, CustomStringConvertible {
  public let description: String

  public init(_ description: String) {
    self.description = description
  }
}
