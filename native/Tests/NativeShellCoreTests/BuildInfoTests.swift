import Foundation
import NativeShellCore

// 配布物に書き込まれたアプリのバージョンとソースフォルダの場所を読み取れる
func testBuildInfo(_ t: TestCase) {
  let dir = FileManager.default.temporaryDirectory
    .appendingPathComponent("build-info-\(UUID().uuidString)")
  defer { try? FileManager.default.removeItem(at: dir) }
  try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
  let url = dir.appendingPathComponent("build-info.json")

  try? #"{"appVersion":"0.6.0","sourceFolder":"/Users/someone/tenjuu99-blog"}"#.write(
    to: url, atomically: true, encoding: .utf8)
  let info = BuildInfo.load(from: url)
  t.expect(info?.appVersion == "0.6.0", "アプリのバージョンを読み取れる")
  t.expect(info?.sourceFolder == "/Users/someone/tenjuu99-blog", "ソースフォルダの場所を読み取れる")
  t.expect(info?.buildPath == nil, "コマンドの探し場所が書き込まれていない配布物も読み取れる")

  try? #"{"appVersion":"0.6.0","sourceFolder":"/src","buildPath":"/custom/bin:/usr/bin"}"#.write(
    to: url, atomically: true, encoding: .utf8)
  t.expect(
    BuildInfo.load(from: url)?.buildPath == "/custom/bin:/usr/bin",
    "組み立てたときのコマンドの探し場所を読み取れる")

  t.expect(
    BuildInfo.load(from: dir.appendingPathComponent("missing.json")) == nil,
    "書き込まれていない配布物では「無い」と答える")
  try? "not json".write(to: url, atomically: true, encoding: .utf8)
  t.expect(BuildInfo.load(from: url) == nil, "読めない内容のときも「無い」と答える")
}
