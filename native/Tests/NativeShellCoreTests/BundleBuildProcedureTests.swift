import Foundation
import NativeShellCore

// 配布物ビルド手順は、ソースフォルダから新しい配布物を組み立てられる
// 実際の組み立て（依存の取得・アプリ本体のビルド）は手動確認のみ。ここでは、ソースフォルダの手順を動かして
// 成否と経過を受け取れることだけを確かめる。
func testBundleBuildProcedure(_ t: TestCase) {
  let sourceFolder = FileManager.default.temporaryDirectory
    .appendingPathComponent("build-procedure-\(UUID().uuidString)")
  defer { try? FileManager.default.removeItem(at: sourceFolder) }
  let script = BundleBuildProcedure.scriptURL(sourceFolder: sourceFolder)
  try? FileManager.default.createDirectory(
    at: script.deletingLastPathComponent(), withIntermediateDirectories: true)

  try? "echo building; mkdir -p dist-app/tenjuu99-blog.app\n".write(
    to: script, atomically: true, encoding: .utf8)
  var output = ""
  do {
    try BundleBuildProcedure.run(sourceFolder: sourceFolder, onOutput: { output += $0 })
  } catch {
    t.expect(false, "手順が成功したのに失敗として扱われた: \(error)")
  }
  t.expect(output.contains("building"), "手順の経過を受け取れる（実際: \(output)）")
  t.expect(
    FileManager.default.fileExists(
      atPath: BundleBuildProcedure.builtBundleURL(sourceFolder: sourceFolder).path),
    "手順はソースフォルダの中で動き、組み立てた配布物の場所が分かる")

  try? "echo broken >&2; exit 1\n".write(to: script, atomically: true, encoding: .utf8)
  var failed = false
  do {
    try BundleBuildProcedure.run(sourceFolder: sourceFolder, onOutput: { _ in })
  } catch {
    failed = true
  }
  t.expect(failed, "手順が失敗したら、失敗として知らせる")
}
