import Foundation

/// アプリ更新のテストで使う、リリースのタグつきの取得元と、そこから取得したソースフォルダ。
struct ReleaseFixture {
  let root: URL
  /// 取得元（タグ v0.1.0・v0.2.0・nightly を持つ。v0.2.0 は注釈つきのタグ）
  let origin: URL
  /// 取得元から取得し、v0.1.0 の中身にしてあるソースフォルダ
  let sourceFolder: URL

  func remove() {
    try? FileManager.default.removeItem(at: root)
  }
}

/// シェルのコマンドを実行し、成功したかどうかを返す（テストの準備用）
@discardableResult
func runShell(_ command: String, in directory: URL) -> Bool {
  let process = Process()
  process.executableURL = URL(fileURLWithPath: "/bin/sh")
  process.arguments = ["-c", command]
  process.currentDirectoryURL = directory
  process.standardOutput = FileHandle.nullDevice
  process.standardError = FileHandle.nullDevice
  do {
    try process.run()
  } catch {
    return false
  }
  process.waitUntilExit()
  return process.terminationStatus == 0
}

/// version.txt の中身がタグごとに違う取得元を作る
func makeReleaseFixture() -> ReleaseFixture? {
  let root = FileManager.default.temporaryDirectory
    .appendingPathComponent("app-update-\(UUID().uuidString)")
  let origin = root.appendingPathComponent("origin")
  let sourceFolder = root.appendingPathComponent("source")
  do {
    try FileManager.default.createDirectory(at: origin, withIntermediateDirectories: true)
  } catch {
    return nil
  }
  let git = "git -c user.name=test -c user.email=test@example.com -c commit.gpgsign=false -c tag.gpgsign=false"
  let prepared =
    runShell("git init -q -b main", in: origin)
    && runShell("echo 0.1.0 > version.txt && git add . && \(git) commit -q -m v0.1.0 && \(git) tag v0.1.0", in: origin)
    && runShell("echo 0.2.0 > version.txt && \(git) commit -q -am v0.2.0 && \(git) tag -a -m v0.2.0 v0.2.0 && \(git) tag nightly", in: origin)
    && runShell("git clone -q origin source && cd source && git checkout -q v0.1.0", in: root)
  return prepared ? ReleaseFixture(root: root, origin: origin, sourceFolder: sourceFolder) : nil
}
