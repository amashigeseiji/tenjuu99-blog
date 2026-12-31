import Foundation

/// 途中で区切れて届くバイト列を、文字を欠かさずに文字列へ読む道具。
/// コマンドの出力は区切りが文字の途中に当たることがあり、かたまりごとに読むとその文字が失われる。
///
/// @test native/Tests/NativeShellCoreTests/UTF8StreamDecoderTests.swift
public struct UTF8StreamDecoder {
  /// まだ文字として完成していない末尾のバイト
  private var pending: [UInt8] = []

  public init() {}

  /// - Parameter data: 新しく届いたバイト列
  /// - Returns: ここまでに完成した文字。末尾の未完成の文字は、次に届く分と合わせて読む
  public mutating func decode(_ data: Data) -> String {
    pending.append(contentsOf: data)
    let complete = Self.completePrefixLength(of: pending)
    let text = String(decoding: pending[..<complete], as: UTF8.self)
    pending.removeFirst(complete)
    return text
  }

  /// これ以上届かないときに呼ぶ。
  /// - Returns: 残っていたバイトを読んだ文字列（未完成のまま終わった文字は置き換え文字になる）
  public mutating func finish() -> String {
    defer { pending = [] }
    return String(decoding: pending, as: UTF8.self)
  }

  /// 末尾に未完成の文字があれば、その手前までの長さを返す
  private static func completePrefixLength(of bytes: [UInt8]) -> Int {
    // 1 文字は最大 4 バイト。末尾 3 バイトの中に先頭バイトがあれば、その文字が完成しているかを見る
    for offset in 1...3 where offset <= bytes.count {
      let index = bytes.count - offset
      let byte = bytes[index]
      if byte & 0b1100_0000 == 0b1000_0000 { continue }  // 続きのバイト
      let expected: Int
      if byte & 0b1000_0000 == 0 {
        expected = 1
      } else if byte & 0b1110_0000 == 0b1100_0000 {
        expected = 2
      } else if byte & 0b1111_0000 == 0b1110_0000 {
        expected = 3
      } else if byte & 0b1111_1000 == 0b1111_0000 {
        expected = 4
      } else {
        expected = 1  // 文字として読めないバイト。待たずに読み進める
      }
      return offset < expected ? index : bytes.count
    }
    return bytes.count
  }
}
