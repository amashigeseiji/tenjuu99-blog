import Foundation
import NativeShellCore

private func makeBundle(at url: URL, marker: String) {
  let resources = url.appendingPathComponent("Contents/Resources")
  try? FileManager.default.createDirectory(at: resources, withIntermediateDirectories: true)
  try? marker.write(
    to: resources.appendingPathComponent("marker.txt"), atomically: true, encoding: .utf8)
}

private func marker(of url: URL) -> String {
  (try? String(
    contentsOf: url.appendingPathComponent("Contents/Resources/marker.txt"), encoding: .utf8)) ?? ""
}

// 配布物入れ替え器は、入っている配布物を新しい配布物に入れ替えられる
func testBundleReplacer(_ t: TestCase) {
  let root = FileManager.default.temporaryDirectory
    .appendingPathComponent("bundle-replacer-\(UUID().uuidString)")
  defer { try? FileManager.default.removeItem(at: root) }
  let installed = root.appendingPathComponent("Applications/tenjuu99-blog.app")
  let built = root.appendingPathComponent("source/dist-app/tenjuu99-blog.app")
  makeBundle(at: installed, marker: "old")
  try? "leftover".write(
    to: installed.appendingPathComponent("Contents/Resources/only-in-old.txt"),
    atomically: true, encoding: .utf8)
  makeBundle(at: built, marker: "new")

  do {
    try BundleReplacer.replace(installed: installed, with: built)
  } catch {
    t.expect(false, "入れ替えが失敗した: \(error)")
    return
  }
  t.expect(marker(of: installed) == "new", "入っている場所に新しい配布物がある")
  t.expect(
    !FileManager.default.fileExists(
      atPath: installed.appendingPathComponent("Contents/Resources/only-in-old.txt").path),
    "古い配布物の中身は残らない")
  let siblings = (try? FileManager.default.contentsOfDirectory(
    atPath: installed.deletingLastPathComponent().path)) ?? []
  t.expect(siblings == ["tenjuu99-blog.app"], "入れ替えのための一時的なものを残さない（実際: \(siblings)）")
}

// 配布物入れ替え器は、入れ替えに失敗したときに元の配布物を戻せる
func testBundleReplacerRestore(_ t: TestCase) {
  let root = FileManager.default.temporaryDirectory
    .appendingPathComponent("bundle-replacer-\(UUID().uuidString)")
  defer { try? FileManager.default.removeItem(at: root) }
  let installed = root.appendingPathComponent("Applications/tenjuu99-blog.app")
  let missing = root.appendingPathComponent("source/dist-app/tenjuu99-blog.app")
  makeBundle(at: installed, marker: "old")

  var failed = false
  do {
    try BundleReplacer.replace(installed: installed, with: missing)
  } catch {
    failed = true
  }
  t.expect(failed, "新しい配布物が無ければ失敗として知らせる")
  t.expect(marker(of: installed) == "old", "元の配布物が元の場所に残る")

  // 新しい配布物の写しを取る途中で失敗しても、入っている配布物には手を付けていない
  let unreadable = root.appendingPathComponent("source/dist-app/tenjuu99-blog.app")
  makeBundle(at: unreadable, marker: "new")
  let locked = unreadable.appendingPathComponent("Contents/Resources/locked")
  try? FileManager.default.createDirectory(at: locked, withIntermediateDirectories: true)
  try? "secret".write(to: locked.appendingPathComponent("file.txt"), atomically: true, encoding: .utf8)
  try? FileManager.default.setAttributes([.posixPermissions: 0o000], ofItemAtPath: locked.path)
  defer { try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: locked.path) }
  var copyFailed = false
  do {
    try BundleReplacer.replace(installed: installed, with: unreadable)
  } catch {
    copyFailed = true
  }
  t.expect(copyFailed, "写しを取れなければ失敗として知らせる")
  t.expect(marker(of: installed) == "old", "写しを取る途中で失敗しても、元の配布物が元の場所に残る")
  let siblings = (try? FileManager.default.contentsOfDirectory(
    atPath: installed.deletingLastPathComponent().path)) ?? []
  t.expect(siblings == ["tenjuu99-blog.app"], "失敗したときも一時的なものを残さない（実際: \(siblings)）")
}
