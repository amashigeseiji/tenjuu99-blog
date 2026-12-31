import Foundation

/// @vocab 配布物入れ替え器
/// @test native/Tests/NativeShellCoreTests/BundleReplacerTests.swift
public enum BundleReplacer {
  /// 入っている配布物を、新しく組み立てた配布物に入れ替える。
  ///
  /// 時間のかかる写しは、入っている配布物に手を付ける前に、隣の場所へ取る。
  /// 入っている場所に対して行うのは名前の付け替えだけなので、途中で止まっても半端な配布物が残らない。
  /// 途中で失敗したときは、元の配布物を元の場所に戻してから throw する。
  /// - Parameters:
  ///   - installed: 入っている配布物の場所
  ///   - newBundle: 新しく組み立てた配布物の場所（入れ替えたあとも残る）
  /// - Throws: 入れ替えられなかったとき
  public static func replace(installed: URL, with newBundle: URL) throws {
    let fm = FileManager.default
    // 新しい配布物が入っている場所そのものなら、入れ替えるものが無い
    if installed.standardizedFileURL == newBundle.standardizedFileURL { return }

    // 写しと退避は同じフォルダに置く（別のボリュームをまたぐと、名前の付け替えで済まなくなる）
    let folder = installed.deletingLastPathComponent()
    let token = UUID().uuidString
    let staged = folder.appendingPathComponent(".\(installed.lastPathComponent).new-\(token)")
    let backup = folder.appendingPathComponent(".\(installed.lastPathComponent).previous-\(token)")

    do {
      try fm.copyItem(at: newBundle, to: staged)
    } catch {
      try? fm.removeItem(at: staged)
      throw error
    }

    do {
      try fm.moveItem(at: installed, to: backup)
    } catch {
      try? fm.removeItem(at: staged)
      throw error
    }
    do {
      try fm.moveItem(at: staged, to: installed)
    } catch {
      try? fm.moveItem(at: backup, to: installed)
      try? fm.removeItem(at: staged)
      throw error
    }
    try? fm.removeItem(at: backup)
  }
}
