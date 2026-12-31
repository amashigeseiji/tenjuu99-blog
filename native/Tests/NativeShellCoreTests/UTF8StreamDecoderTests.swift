import Foundation
import NativeShellCore

// コマンドの出力は途中で区切れて届く。区切りが文字の途中に当たっても、文字を欠かさずに読める
func testUTF8StreamDecoder(_ t: TestCase) {
  let text = "依存を取得します 🚀 done\n"
  let bytes = Array(text.utf8)

  // どこで 2 つに区切っても、つなげば元の文字列になる
  for cut in 0...bytes.count {
    var decoder = UTF8StreamDecoder()
    let decoded =
      decoder.decode(Data(bytes[..<cut])) + decoder.decode(Data(bytes[cut...])) + decoder.finish()
    if decoded != text {
      t.expect(false, "\(cut) バイト目で区切ると文字が欠ける（実際: \(decoded)）")
      return
    }
  }

  // 1 バイトずつ届いても読める
  var decoder = UTF8StreamDecoder()
  var decoded = ""
  for byte in bytes { decoded += decoder.decode(Data([byte])) }
  decoded += decoder.finish()
  t.expect(decoded == text, "1 バイトずつ届いても元の文字列になる（実際: \(decoded)）")

  // 文字として読めないバイトが混ざっても、止まらずに先へ進む
  var broken = UTF8StreamDecoder()
  let recovered = broken.decode(Data([0xFF, 0xFE] + Array("ok".utf8))) + broken.finish()
  t.expect(recovered.hasSuffix("ok"), "読めないバイトのあとの出力は失われない（実際: \(recovered)）")
}
