import Foundation
import NativeShellCore

// ソースフォルダ同期器は、ソースフォルダを指定したバージョンの中身に合わせられる
func testSourceFolderSyncer(_ t: TestCase) {
  guard let fixture = makeReleaseFixture() else {
    t.expect(false, "テスト用の取得元を用意できなかった")
    return
  }
  defer { fixture.remove() }
  let versionFile = fixture.sourceFolder.appendingPathComponent("version.txt")
  func content() -> String {
    ((try? String(contentsOf: versionFile, encoding: .utf8)) ?? "")
      .trimmingCharacters(in: .whitespacesAndNewlines)
  }

  // 手元の変更が残っていても、指定したバージョンの中身に揃える
  try? "local change\n".write(to: versionFile, atomically: true, encoding: .utf8)
  do {
    try SourceFolderSyncer.sync(sourceFolder: fixture.sourceFolder, version: "0.2.0", onOutput: { _ in })
  } catch {
    t.expect(false, "同期が失敗した: \(error)")
    return
  }
  t.expect(content() == "0.2.0", "指定したバージョンの中身になる（実際: \(content())）")

  // 取得したあとで出たバージョンにも合わせられる
  let git = "git -c user.name=test -c user.email=test@example.com -c commit.gpgsign=false -c tag.gpgsign=false"
  runShell("echo 0.3.0 > version.txt && \(git) commit -q -am v0.3.0 && \(git) tag v0.3.0", in: fixture.origin)
  do {
    try SourceFolderSyncer.sync(sourceFolder: fixture.sourceFolder, version: "0.3.0", onOutput: { _ in })
  } catch {
    t.expect(false, "あとから出たバージョンへの同期が失敗した: \(error)")
    return
  }
  t.expect(content() == "0.3.0", "あとから出たバージョンの中身になる（実際: \(content())）")

  // 出ていないバージョンは失敗として知らせる
  var failed = false
  do {
    try SourceFolderSyncer.sync(sourceFolder: fixture.sourceFolder, version: "9.9.9", onOutput: { _ in })
  } catch {
    failed = true
  }
  t.expect(failed, "出ていないバージョンへの同期は失敗する")
  t.expect(content() == "0.3.0", "失敗したとき、中身はそれまでのまま")
}
