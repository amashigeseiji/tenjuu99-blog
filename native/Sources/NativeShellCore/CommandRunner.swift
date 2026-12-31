import Foundation

/// 外部コマンドの実行結果
struct CommandResult {
  /// 終了コード
  let exitCode: Int32
  /// 標準出力と標準エラーを合わせた出力
  let output: String
  /// 制限時間を超えて打ち切ったかどうか
  let timedOut: Bool

  /// 制限時間内に、終了コード 0 で終わったかどうか
  var succeeded: Bool { exitCode == 0 && !timedOut }
}

/// 外部コマンドを最後まで実行し、出力と終了コードを受け取る内部の道具。
/// アプリ更新の装置（取得器・同期器・ビルド手順）が共通で使う。
enum CommandRunner {
  /// 時間切れのあと、終わるよう頼んでから強制的に止めるまでに待つ時間（秒）
  private static let terminationGrace: TimeInterval = 3

  /// 読み取り用のスレッドと呼び出し元の両方から触るため、鍵をかけて読み書きする
  private final class OutputBuffer {
    private let lock = NSLock()
    private var text = ""

    func append(_ addition: String) {
      lock.lock()
      text += addition
      lock.unlock()
    }

    func snapshot() -> String {
      lock.lock()
      defer { lock.unlock() }
      return text
    }
  }

  /// - Parameters:
  ///   - executableURL: 実行するコマンド
  ///   - arguments: 引数
  ///   - currentDirectoryURL: 実行する場所
  ///   - environment: 追加・上書きする環境変数
  ///   - timeout: 制限時間（秒）。nil なら終わるまで待つ
  ///   - onOutput: 出力を受け取るたびに呼ばれる。読み取り用のスレッドから呼ばれる
  /// - Returns: 実行結果
  /// - Throws: コマンドを起動できなかったとき
  static func run(
    executableURL: URL,
    arguments: [String],
    currentDirectoryURL: URL? = nil,
    environment: [String: String] = [:],
    timeout: TimeInterval? = nil,
    onOutput: ((String) -> Void)? = nil
  ) throws -> CommandResult {
    let process = Process()
    process.executableURL = executableURL
    process.arguments = arguments
    if let currentDirectoryURL {
      process.currentDirectoryURL = currentDirectoryURL
    }
    process.environment = ProcessInfo.processInfo.environment.merging(environment) { _, new in new }

    let pipe = Pipe()
    process.standardOutput = pipe
    process.standardError = pipe
    process.standardInput = FileHandle.nullDevice

    let exited = DispatchSemaphore(value: 0)
    process.terminationHandler = { _ in exited.signal() }
    try process.run()

    let buffer = OutputBuffer()
    let reading = DispatchSemaphore(value: 0)
    let handle = pipe.fileHandleForReading
    Thread.detachNewThread {
      // 出力は文字の途中で区切れて届くことがある。未完成の文字は次の分と合わせて読む
      var decoder = UTF8StreamDecoder()
      func deliver(_ text: String) {
        guard !text.isEmpty else { return }
        buffer.append(text)
        onOutput?(text)
      }
      while true {
        let data = handle.availableData
        if data.isEmpty { break }
        deliver(decoder.decode(data))
      }
      deliver(decoder.finish())
      reading.signal()
    }

    var timedOut = false
    if let timeout {
      if exited.wait(timeout: .now() + timeout) == .timedOut {
        timedOut = true
        process.terminate()
        // 終わるよう頼んでも止まらないコマンドは、強制的に止める（呼び出し元が戻れなくなるのを防ぐ）
        if exited.wait(timeout: .now() + terminationGrace) == .timedOut {
          kill(process.processIdentifier, SIGKILL)
          exited.wait()
        }
      }
    } else {
      exited.wait()
    }
    // 孫プロセスが出力の口を持ったまま残ると読み取りが終わらないため、待つ時間に上限を置く
    _ = reading.wait(timeout: .now() + 2)

    return CommandResult(
      exitCode: process.terminationStatus, output: buffer.snapshot(), timedOut: timedOut)
  }

  /// ソースフォルダの取得・同期に使うコマンドを実行する。
  /// 認証を求める入力待ちで止まらないようにする。
  static func runGit(
    _ arguments: [String],
    in sourceFolder: URL,
    timeout: TimeInterval? = nil,
    onOutput: ((String) -> Void)? = nil
  ) throws -> CommandResult {
    try run(
      executableURL: URL(fileURLWithPath: "/usr/bin/git"),
      arguments: ["-C", sourceFolder.path] + arguments,
      environment: ["GIT_TERMINAL_PROMPT": "0"],
      timeout: timeout,
      onOutput: onOutput
    )
  }
}
