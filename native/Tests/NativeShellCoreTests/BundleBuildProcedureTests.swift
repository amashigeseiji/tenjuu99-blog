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

  // 組み立てたときのコマンドの探し場所を渡すと、手順はそこからコマンドを探せる
  // （アプリから起動したプロセスは、ターミナルで使えるコマンドの場所を知らない）
  try? "echo \"PATH=$PATH\"\n".write(to: script, atomically: true, encoding: .utf8)
  var pathOutput = ""
  do {
    try BundleBuildProcedure.run(
      sourceFolder: sourceFolder, searchPath: "/custom/build/bin:/usr/bin:/bin",
      onOutput: { pathOutput += $0 })
  } catch {
    t.expect(false, "探し場所を渡したときに手順が失敗した: \(error)")
  }
  t.expect(
    pathOutput.contains("/custom/build/bin"),
    "渡した探し場所が手順に届く（実際: \(pathOutput)）")

  // 手順が終わらないときは、時間切れで失敗として知らせる（「更新中」のまま止まらない）
  try? "sleep 20\n".write(to: script, atomically: true, encoding: .utf8)
  let startedAt = Date()
  var timedOut = false
  do {
    try BundleBuildProcedure.run(sourceFolder: sourceFolder, timeout: 0.5, onOutput: { _ in })
  } catch {
    timedOut = true
  }
  t.expect(timedOut, "時間切れは失敗として知らせる")
  t.expect(Date().timeIntervalSince(startedAt) < 10, "時間切れのあと、手順が終わるのを待ち続けない")

  // 終わるよう頼んでも止まらない手順は、強制的に止める（「更新中」のまま戻らないことがない）
  try? "trap '' TERM\nsleep 40\n".write(to: script, atomically: true, encoding: .utf8)
  let stubbornStartedAt = Date()
  var stubbornFailed = false
  do {
    try BundleBuildProcedure.run(sourceFolder: sourceFolder, timeout: 0.5, onOutput: { _ in })
  } catch {
    stubbornFailed = true
  }
  t.expect(stubbornFailed, "止まらない手順の時間切れも、失敗として知らせる")
  t.expect(
    Date().timeIntervalSince(stubbornStartedAt) < 20,
    "終わるよう頼んでも止まらない手順を、待ち続けない（実際: \(Date().timeIntervalSince(stubbornStartedAt)) 秒）")

  // 組み立てた配布物のバージョンが、替える先のバージョンと同じかを確かめられる
  // （リリースのタグと、組み立てに使われるバージョンの表記がずれていると、更新後も知らせが出続ける）
  let resources = BundleBuildProcedure.builtBundleURL(sourceFolder: sourceFolder)
    .appendingPathComponent("Contents/Resources")
  try? FileManager.default.createDirectory(at: resources, withIntermediateDirectories: true)
  try? #"{"appVersion":"0.7.0","sourceFolder":"/src"}"#.write(
    to: resources.appendingPathComponent("build-info.json"), atomically: true, encoding: .utf8)
  var verified = true
  do {
    try BundleBuildProcedure.verifyBuiltVersion(sourceFolder: sourceFolder, expected: "0.7.0")
  } catch {
    verified = false
  }
  t.expect(verified, "同じバージョンなら通る")
  var mismatched = false
  do {
    try BundleBuildProcedure.verifyBuiltVersion(sourceFolder: sourceFolder, expected: "0.8.0")
  } catch {
    mismatched = true
  }
  t.expect(mismatched, "違うバージョンの配布物ができていたら、失敗として知らせる")

  try? "echo broken >&2; exit 1\n".write(to: script, atomically: true, encoding: .utf8)
  var failed = false
  do {
    try BundleBuildProcedure.run(sourceFolder: sourceFolder, onOutput: { _ in })
  } catch {
    failed = true
  }
  t.expect(failed, "手順が失敗したら、失敗として知らせる")
}
