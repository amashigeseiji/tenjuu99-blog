import Foundation

/// @vocab 配布物ビルド手順
/// @test native/Tests/NativeShellCoreTests/BundleBuildProcedureTests.swift
///
/// 手順の中身はソースフォルダの scripts/app-bundle/build-app.sh にある。
/// 合わせた先のバージョンの手順で組み立てるため、アプリ側には手順を持たない。
///
/// ## バージョンをまたぐ約束
///
/// アプリ更新では、**入っている古いアプリ**が、**新しいバージョンのソースフォルダ**の手順を動かす。
/// 次のことは古いアプリが決め打ちで知っているため、変えると過去のバージョンからの更新が壊れる。
///
/// - 手順の場所: scripts/app-bundle/build-app.sh（引数なしで /bin/sh から動く）
/// - 組み立てた配布物の場所: dist-app/Hangi.app
///   （0.7.1 までは dist-app/tenjuu99-blog.app。アプリの名前を変えたときに一度だけこの約束を破ったので、
///   0.7.1 までのアプリからは、アプリの中の操作では更新できない。手で入れ直す）
/// - 配布物に書き込む情報の場所と形: Contents/Resources/build-info.json（BuildInfo）
/// - リリースのタグの名前: v に続けてバージョン（ReleaseTag）。package.json のバージョンと同じにする
public enum BundleBuildProcedure {
  /// 手順にかけてよい時間（秒）の既定値。超えたら失敗として扱う（「更新中」のまま止まらないようにする）
  public static let defaultTimeout: TimeInterval = 30 * 60

  /// - Returns: ソースフォルダの中の、手順の場所
  public static func scriptURL(sourceFolder: URL) -> URL {
    sourceFolder.appendingPathComponent("scripts/app-bundle/build-app.sh")
  }

  /// - Returns: 手順が組み立てた新しい配布物の場所
  public static func builtBundleURL(sourceFolder: URL) -> URL {
    sourceFolder.appendingPathComponent("dist-app/Hangi.app")
  }

  /// ソースフォルダの今の中身から、新しい配布物を組み立てる。
  /// - Parameters:
  ///   - sourceFolder: ソースフォルダ
  ///   - searchPath: 入っている配布物を組み立てたときの、コマンドの探し場所（BuildInfo.buildPath）
  ///   - timeout: 手順にかけてよい時間（秒）
  ///   - onOutput: 経過を受け取る
  /// - Throws: 手順が失敗したとき・時間切れのとき
  public static func run(
    sourceFolder: URL,
    searchPath: String? = nil,
    timeout: TimeInterval = defaultTimeout,
    onOutput: @escaping (String) -> Void
  ) throws {
    // アプリから起動したプロセスは、ターミナルで使えるコマンドの場所を知らない。
    // 前に組み立てたときの探し場所を引き継ぎ、さらにログインシェルを通して
    // 利用者の環境の設定を読み込んでから手順を動かす（ログインシェルは、引き継いだ探し場所を残したまま
    // システムの既定の場所を足す）。
    let result = try CommandRunner.run(
      executableURL: URL(fileURLWithPath: "/bin/zsh"),
      arguments: ["-l", "-c", "exec /bin/sh \"$0\"", scriptURL(sourceFolder: sourceFolder).path],
      currentDirectoryURL: sourceFolder,
      environment: searchPath.map { ["PATH": $0] } ?? [:],
      timeout: timeout,
      onOutput: onOutput
    )
    if result.timedOut {
      throw AppUpdateStepError("新しい配布物の組み立てが \(Int(timeout)) 秒で終わらなかったため、打ち切りました")
    }
    guard result.succeeded else {
      throw AppUpdateStepError("新しい配布物を組み立てられませんでした（終了コード \(result.exitCode)）")
    }
  }

  /// 組み立てた配布物のバージョンが、替える先のバージョンと同じかを確かめる。
  /// リリースのタグの名前と、組み立てに使われるバージョンの表記がずれていると、
  /// 入れ替えたあとも「新しいバージョンがあります」が出続けるため、入れ替える前に止める。
  /// - Parameters:
  ///   - sourceFolder: ソースフォルダ
  ///   - expected: 替える先のアプリのバージョン
  /// - Throws: 配布物が無い・バージョンが違うとき
  public static func verifyBuiltVersion(sourceFolder: URL, expected: String) throws {
    let layout = BundleLayoutResolver.resolve(bundleURL: builtBundleURL(sourceFolder: sourceFolder))
    guard let built = BuildInfo.load(from: layout.buildInfoURL) else {
      throw AppUpdateStepError("組み立てた配布物から、バージョンを読み取れませんでした")
    }
    guard built.appVersion == expected else {
      throw AppUpdateStepError(
        "組み立てた配布物のバージョンが \(built.appVersion) で、替える先の \(expected) と違います"
          + "（リリースのタグの名前と package.json のバージョンがずれています）")
    }
  }
}
