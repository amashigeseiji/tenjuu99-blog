import Foundation
import NativeShellCore

// リリースバージョン取得器は、出ているアプリのバージョンの一覧を取得できる
func testReleasedVersionFetcher(_ t: TestCase) {
  guard let fixture = makeReleaseFixture() else {
    t.expect(false, "テスト用の取得元を用意できなかった")
    return
  }
  defer { fixture.remove() }

  let released = ReleasedVersionFetcher.fetch(sourceFolder: fixture.sourceFolder)
  guard case .known(let names) = released else {
    t.expect(false, "取得元に届くときは一覧が取得できる（実際: \(released)）")
    return
  }
  t.expect(names.contains("v0.1.0"), "出ているバージョンを含む（実際: \(names)）")
  t.expect(names.contains("v0.2.0"), "ソースフォルダの中身より新しいバージョンも含む（実際: \(names)）")
  t.expect(Set(names).count == names.count, "同じバージョンを重ねて返さない（実際: \(names)）")
}

// リリースバージョン取得器は、取得できないときに「分からない」と答えられる
func testReleasedVersionFetcherUnknown(_ t: TestCase) {
  let missing = FileManager.default.temporaryDirectory
    .appendingPathComponent("app-update-missing-\(UUID().uuidString)")
  t.expect(
    ReleasedVersionFetcher.fetch(sourceFolder: missing) == .unknown,
    "ソースフォルダが無いときは「分からない」")

  guard let fixture = makeReleaseFixture() else {
    t.expect(false, "テスト用の取得元を用意できなかった")
    return
  }
  defer { fixture.remove() }
  try? FileManager.default.removeItem(at: fixture.origin)
  t.expect(
    ReleasedVersionFetcher.fetch(sourceFolder: fixture.sourceFolder) == .unknown,
    "取得元に届かないときは「分からない」")
}
