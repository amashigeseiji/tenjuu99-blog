import Foundation
import NativeShellCore

// 更新判定器は、使っているバージョンより新しいバージョンがあるかを判定できる
func testUpdateResolver(_ t: TestCase) {
  let newer = UpdateResolver.resolve(
    current: "0.6.0", released: .known(["v0.5.0", "v0.6.0", "v0.7.0", "v0.10.0", "nightly"]))
  t.expect(newer == "0.10.0", "いちばん新しいバージョンを数の大きさで選ぶ（実際: \(String(describing: newer))）")

  t.expect(
    UpdateResolver.resolve(current: "0.6.0", released: .known(["v0.5.0", "v0.6.0"])) == nil,
    "使っているバージョンがいちばん新しいときは「無い」")
  t.expect(
    UpdateResolver.resolve(current: "0.6.0", released: .known([])) == nil,
    "何も出ていないときは「無い」")
  t.expect(
    UpdateResolver.resolve(current: "0.6.0", released: .unknown) == nil,
    "一覧が「分からない」ときは「無い」と同じに扱う")
  t.expect(
    UpdateResolver.resolve(current: "", released: .known(["v0.7.0"])) == nil,
    "使っているバージョンが読めないときは「無い」と同じに扱う")
  t.expect(
    UpdateResolver.resolve(current: "0.6.0", released: .known(["0.7.0", "release-0.8.0"])) == nil,
    "リリースのタグの形（v に続けて番号）でない名前は、バージョンとして数えない")

  // 判定したバージョンは、そのままリリースのタグの名前に戻せる（同期器が同じ対応を使う）
  t.expect(ReleaseTag.name(for: "0.10.0") == "v0.10.0", "バージョンからタグの名前が決まる")
  t.expect(ReleaseTag.version(of: "v0.10.0") == "0.10.0", "タグの名前からバージョンが決まる")
  t.expect(ReleaseTag.version(of: "nightly") == nil, "リリースのタグでない名前にバージョンは無い")
}
