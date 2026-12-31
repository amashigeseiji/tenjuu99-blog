import Foundation

/// @vocab 配布物入れ替え器
/// @test native/Tests/NativeShellCoreTests/BundleReplacerTests.swift
public enum BundleReplacer {
  /// 入っている配布物を、新しく組み立てた配布物に入れ替える。
  /// 途中で失敗したときは、元の配布物を元の場所に戻してから throw する。
  /// - Parameters:
  ///   - installed: 入っている配布物の場所
  ///   - newBundle: 新しく組み立てた配布物の場所（入れ替えたあとも残る）
  /// - Throws: 入れ替えられなかったとき
  public static func replace(installed: URL, with newBundle: URL) throws {
    let fm = FileManager.default
    // 新しい配布物が入っている場所そのものなら、入れ替えるものが無い
    if installed.standardizedFileURL == newBundle.standardizedFileURL { return }

    // 退避先は同じフォルダに置く（別のボリュームへの移動は丸ごとのコピーになり、途中で失敗しうる）
    let backup = installed.deletingLastPathComponent()
      .appendingPathComponent(".\(installed.lastPathComponent).previous-\(UUID().uuidString)")
    try fm.moveItem(at: installed, to: backup)
    do {
      try fm.copyItem(at: newBundle, to: installed)
    } catch {
      try? fm.removeItem(at: installed)
      try? fm.moveItem(at: backup, to: installed)
      throw error
    }
    try? fm.removeItem(at: backup)
  }
}
