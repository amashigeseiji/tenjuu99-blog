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

/// 更新通知バーが受ける操作
public enum UpdateAction: Equatable {
  /// アプリ更新を始める（失敗のあとのやり直しを含む）
  case startUpdate
  /// 新しい配布物でアプリを開き直す
  case relaunch
  /// アプリ更新の記録を見る
  case revealLog
}

/// 更新通知バーに並べる操作 1 つ
public struct UpdateDisplayAction: Equatable {
  /// 操作の入口に出す文言
  public let title: String
  public let action: UpdateAction

  public init(title: String, action: UpdateAction) {
    self.title = title
    self.action = action
  }
}

/// 更新通知バーに出す内容。組み立てまでがテスト対象で、実際の提示（AppKit 配線）は AppDelegate が行う。
public struct UpdateDisplayContent: Equatable {
  public let message: String
  public let actions: [UpdateDisplayAction]

  public init(message: String, actions: [UpdateDisplayAction]) {
    self.message = message
    self.actions = actions
  }
}

/// @vocab 更新表示
/// @test native/Tests/NativeShellCoreTests/UpdateDisplayTests.swift
public enum UpdateDisplay {
  /// - Parameters:
  ///   - newVersion: 使っているバージョンより新しいバージョン（更新判定器の結果）。無ければ nil
  ///   - state: アプリ更新の状態
  /// - Returns: 更新通知バーに出す内容。出すものが無いときは nil
  public static func compose(newVersion: String?, state: AppUpdateState) -> UpdateDisplayContent? {
    guard let newVersion else { return nil }
    switch state {
    case .notStarted:
      return UpdateDisplayContent(
        message: "新しいバージョン \(newVersion) があります",
        actions: [UpdateDisplayAction(title: "更新する", action: .startUpdate)])
    case .updating:
      return UpdateDisplayContent(
        message: "バージョン \(newVersion) に更新しています…（数分かかります。編集は続けられます）",
        actions: [])
    case .awaitingRelaunch:
      return UpdateDisplayContent(
        message: "バージョン \(newVersion) の準備ができました",
        actions: [UpdateDisplayAction(title: "開き直す", action: .relaunch)])
    case .failed:
      return UpdateDisplayContent(
        message: "バージョン \(newVersion) への更新に失敗しました。今のバージョンはそのまま使えます",
        actions: [
          UpdateDisplayAction(title: "もう一度試す", action: .startUpdate),
          UpdateDisplayAction(title: "ログを表示", action: .revealLog),
        ])
    }
  }
}
