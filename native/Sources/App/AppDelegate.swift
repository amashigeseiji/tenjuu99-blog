import AppKit
import NativeShellCore
import WebKit

/// @vocab アプリウィンドウ
/// AppKit/WKWebView に直結するため単体テストは行わず、実アプリの起動で手動検証する（test-tree.md 参照）
final class AppDelegate: NSObject, NSApplicationDelegate, WKUIDelegate {
  private static let serverPort = 8000
  private static let contentRootDefaultsKey = "ContentRootURL"

  private var window: NSWindow!
  private var webView: WKWebView!
  private var startupLabel: NSTextField!
  private var readinessTimer: Timer?
  private var serverLifecycle: ServerLifecycleBinding!
  private var logWriter: DiagnosticLogWriter!
  private var displayState: DisplayState = .startupWaiting
  /// エラー表示の detail に使う直近のサーバー出力（全文は診断ログにある）
  private var recentServerOutput = ""

  func applicationDidFinishLaunching(_ notification: Notification) {
    logWriter = DiagnosticLogWriter(directory: Self.diagnosticLogDirectory())
    Self.disableAutomaticTextSubstitutions()
    setUpMainMenu()
    setUpWindow()
    // フォルダ選択ダイアログ（モーダル）を表示する前にアプリを前面化する。
    // `swift run`/`open` はターミナルから起動するため、先に活性化しないとダイアログが裏に隠れる。
    NSApp.activate(ignoringOtherApps: true)

    guard let contentRootURL = resolveContentRootOrTerminate() else { return }

    // scripts/app-bundle/manifest.json の dest と対応する配置契約（BundleLayoutResolver参照）
    let layout = BundleLayoutResolver.resolve(bundleURL: Bundle.main.bundleURL)
    serverLifecycle = ServerLifecycleBinding(
      executableURL: layout.nodeExecutableURL,
      arguments: serverArguments(layout: layout),
      currentDirectoryURL: contentRootURL
    )

    startServerAndWait()
  }

  /// 編集画面での入力を macOS の自動置換が書き換えないようにする。
  /// 既定のままだと、文頭の `aaa` が `Aaa` になる（自動大文字化）、`---` がダッシュ 1 文字に
  /// 結合される（スマートダッシュ）など、Markdown やフロントマターの記述が壊れる。
  ///
  /// これらはアプリの UserDefaults で決まり、未設定ならシステム設定（キーボード > 入力ソース）に従う。
  /// WKWebView は生成時にこの値を読むため、ウィンドウを組み立てる前に呼ぶ。
  /// 値が未設定のときだけ書くので、利用者が編集欄の右クリックメニュー「自動置換」で
  /// 有効に戻した項目は次回起動でも保たれる。
  private static func disableAutomaticTextSubstitutions() {
    let keys = [
      // AppKit（NSSpellChecker）側の設定
      "NSAutomaticCapitalizationEnabled",
      "NSAutomaticDashSubstitutionEnabled",
      "NSAutomaticQuoteSubstitutionEnabled",
      "NSAutomaticPeriodSubstitutionEnabled",
      "NSAutomaticSpellingCorrectionEnabled",
      "NSAutomaticTextReplacementEnabled",
      // WebKit 側の設定（未設定なら上の AppKit 側の値に従う）
      "WebAutomaticDashSubstitutionEnabled",
      "WebAutomaticQuoteSubstitutionEnabled",
      "WebAutomaticSpellingCorrectionEnabled",
      "WebAutomaticTextReplacementEnabled",
    ]
    let defaults = UserDefaults.standard
    // `swift run` などバンドル外で起動すると bundleIdentifier は nil になり、
    // UserDefaults のアプリドメインはプロセス名になる。
    let domainName = Bundle.main.bundleIdentifier ?? ProcessInfo.processInfo.processName
    let saved = defaults.persistentDomain(forName: domainName) ?? [:]
    for key in keys where saved[key] == nil {
      defaults.set(false, forKey: key)
    }
  }

  func applicationWillTerminate(_ notification: Notification) {
    stopServer()
  }

  /// 通常の終了フロー（ウィンドウを閉じる/Cmd+Q）だけでなく、シグナルによる強制終了時にも
  /// サーバープロセスを残さないよう、main.swift のシグナルハンドラからも呼び出す。
  func stopServer() {
    readinessTimer?.invalidate()
    serverLifecycle?.stop()
  }

  /// @vocab 同梱モジュール解決器
  /// コンテンツルートのコードからの `@tenjuu99/blog` への参照は、`--import` で差し込む
  /// 同梱モジュール解決器が同梱コードへ解決する。コンテンツルートには一切書き込まない
  /// （既存物保護）。実体の node_modules を持つ開発中プロジェクトを選んでも既存物は壊れない。
  private func serverArguments(layout: BundleLayout) -> [String] {
    [
      "--import", layout.moduleResolverRegistrationURL.path,
      layout.serverEntryURL.path,
    ]
  }

  /// コンテンツルート解決器のコアロジックに、永続化ストア（UserDefaults）と
  /// フォルダ選択ダイアログ（NSOpenPanel）を関数として注入する配線部分。
  /// 解決に失敗した場合はエラーダイアログを表示してアプリを終了する。
  private func resolveContentRootOrTerminate() -> URL? {
    let defaults = UserDefaults.standard
    let rememberedURL = defaults.string(forKey: Self.contentRootDefaultsKey).map(URL.init(fileURLWithPath:))

    let result = ContentRootResolver.resolve(
      rememberedURL: rememberedURL,
      blogJsonExists: { url in
        FileManager.default.fileExists(atPath: url.appendingPathComponent("blog.json").path)
      },
      pickFolder: Self.presentContentRootPicker
    )

    switch result {
    case .success(let url):
      defaults.set(url.path, forKey: Self.contentRootDefaultsKey)
      return url
    case .failure(let error):
      presentContentRootErrorAndTerminate(error)
      return nil
    }
  }

  /// コンテンツルート選択ダイアログ（手動検証のみ。単体テスト対象外）
  /// @vocab コンテンツルート選択ダイアログ
  private static func presentContentRootPicker() -> URL? {
    let panel = NSOpenPanel()
    panel.canChooseDirectories = true
    panel.canChooseFiles = false
    panel.allowsMultipleSelection = false
    panel.message = "blog.json を含むフォルダを選択してください"
    return panel.runModal() == .OK ? panel.url : nil
  }

  private func presentContentRootErrorAndTerminate(_ error: ContentRootResolutionError) {
    let alert = NSAlert()
    switch error {
    case .blogJsonNotFound(let url):
      alert.messageText = "blog.json が見つかりません"
      alert.informativeText = "選択されたフォルダ（\(url.path)）に blog.json がありません。"
    case .userCancelled:
      alert.messageText = "コンテンツフォルダが選択されませんでした"
      alert.informativeText = "起動するには blog.json を含むフォルダの選択が必要です。"
    }
    alert.runModal()
    NSApp.terminate(nil)
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
    true
  }

  /// @vocab コンテンツルート切り替えメニュー
  /// コンテンツルート切り替えの入口をアプリの通常操作（メニューバー）として提示する（手動検証のみ）
  private func setUpMainMenu() {
    let mainMenu = NSMenu()

    let appMenuItem = NSMenuItem()
    mainMenu.addItem(appMenuItem)
    let appMenu = NSMenu()
    appMenu.addItem(
      withTitle: "tenjuu99-blog を終了",
      action: #selector(NSApplication.terminate(_:)),
      keyEquivalent: "q"
    )
    appMenuItem.submenu = appMenu

    let fileMenuItem = NSMenuItem()
    mainMenu.addItem(fileMenuItem)
    let fileMenu = NSMenu(title: "ファイル")
    let switchItem = NSMenuItem(
      title: "コンテンツフォルダを変更…",
      action: #selector(changeContentRoot(_:)),
      keyEquivalent: "O"
    )
    switchItem.target = self
    fileMenu.addItem(switchItem)
    fileMenuItem.submenu = fileMenu

    mainMenu.addItem(makeEditMenuItem())

    NSApp.mainMenu = mainMenu
  }

  /// 「編集」メニューを組み立てる（手動検証のみ）。
  /// macOS では ⌘X/⌘C/⌘V などはメニュー項目のキー操作として処理されるため、
  /// このメニューが無いと編集画面（WKWebView）でカット・コピー・ペースト等が効かない。
  /// 各項目は target を指定せず、フォーカスのあるビューへレスポンダチェーン経由で届ける。
  private func makeEditMenuItem() -> NSMenuItem {
    let editMenuItem = NSMenuItem()
    let editMenu = NSMenu(title: "編集")

    editMenu.addItem(withTitle: "取り消す", action: Selector(("undo:")), keyEquivalent: "z")
    // 大文字の keyEquivalent は Shift 併用（⇧⌘Z）を意味する
    editMenu.addItem(withTitle: "やり直す", action: Selector(("redo:")), keyEquivalent: "Z")
    editMenu.addItem(.separator())
    editMenu.addItem(withTitle: "カット", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
    editMenu.addItem(withTitle: "コピー", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
    editMenu.addItem(withTitle: "ペースト", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
    editMenu.addItem(
      withTitle: "すべてを選択", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")

    editMenuItem.submenu = editMenu
    return editMenuItem
  }

  /// コンテンツルート切り替え: 選びなおしの切り替え結果に応じて、コンテンツルート記憶を書き換え
  /// サーバーと表示を新しいプロジェクトで入れ替える配線（手動検証のみ）。
  /// 初回解決と異なり、取りやめ・拒否はアプリ終了ではなく現在のプロジェクトの継続になる。
  @objc private func changeContentRoot(_ sender: Any?) {
    let outcome = ContentRootResolver.reselect(
      blogJsonExists: { url in
        FileManager.default.fileExists(atPath: url.appendingPathComponent("blog.json").path)
      },
      pickFolder: Self.presentContentRootPicker
    )

    switch outcome {
    case .cancelled:
      return
    case .rejected(let url):
      let alert = NSAlert()
      alert.messageText = "blog.json が見つかりません"
      alert.informativeText =
        "選択されたフォルダ（\(url.path)）に blog.json がありません。現在のプロジェクトを使い続けます。"
      alert.runModal()
    case .switched(let url):
      UserDefaults.standard.set(url.path, forKey: Self.contentRootDefaultsKey)
      switchProject(to: url)
    }
  }

  /// 確定した新しいコンテンツルートでサーバーと表示を入れ替える。
  /// 旧サーバーの停止（stop は終了を同期的に待つ）→ 新しい作業場所でのサーバー起動 →
  /// 起動待ち表示から編集画面へ、の順で initial 起動と同じ流れを辿る。
  private func switchProject(to contentRootURL: URL) {
    readinessTimer?.invalidate()
    serverLifecycle?.stop()

    let layout = BundleLayoutResolver.resolve(bundleURL: Bundle.main.bundleURL)
    serverLifecycle = ServerLifecycleBinding(
      executableURL: layout.nodeExecutableURL,
      arguments: serverArguments(layout: layout),
      currentDirectoryURL: contentRootURL
    )

    startupLabel.stringValue = "サーバーを起動しています…"
    window.contentView = startupLabel
    startServerAndWait()
  }

  private func setUpWindow() {
    let contentRect = NSRect(x: 0, y: 0, width: 1200, height: 800)
    window = NSWindow(
      contentRect: contentRect,
      styleMask: [.titled, .closable, .miniaturizable, .resizable],
      backing: .buffered,
      defer: false
    )
    window.title = "tenjuu99-blog"
    window.center()

    startupLabel = NSTextField(labelWithString: "サーバーを起動しています…")
    startupLabel.alignment = .center
    startupLabel.frame = contentRect
    startupLabel.autoresizingMask = [.width, .height]

    let configuration = WKWebViewConfiguration()
    webView = WKWebView(frame: contentRect, configuration: configuration)
    webView.autoresizingMask = [.width, .height]
    // uiDelegate が無いと編集画面の <input type="file"> が無反応になる（ファイル選択要求の受け口）
    webView.uiDelegate = self

    window.contentView = startupLabel
    window.makeKeyAndOrderFront(nil)
  }

  private func startServerAndWait() {
    displayState = .startupWaiting
    recentServerOutput = ""
    // ログ開始に失敗しても起動は続ける（診断ログなしで動く。currentLogURL が nil のまま）
    try? logWriter.startSession()

    // 観測ハンドラは start() 前に配線する。onOutput は読み取りスレッドから呼ばれる。
    serverLifecycle.onOutput = { [weak self] text in
      guard let self else { return }
      self.logWriter.append(text)
      DispatchQueue.main.async {
        self.recentServerOutput = String((self.recentServerOutput + text).suffix(8000))
      }
    }
    serverLifecycle.onUnexpectedExit = { [weak self] _ in
      DispatchQueue.main.async { self?.handleUnexpectedServerExit() }
    }

    do {
      try serverLifecycle.start()
    } catch {
      // プロセスを起動すらできなかった（実行ファイル欠損など）。起動失敗として提示する。
      displayState = .failed(.beforeStartup)
      showError(ErrorDisplay.compose(
        stage: .beforeStartup,
        errorOutput: "\(error)",
        logURL: logWriter.currentLogURL
      ))
      return
    }

    readinessTimer = Timer.scheduledTimer(withTimeInterval: 0.2, repeats: true) { [weak self] timer in
      guard let self else { return }
      if case .failed = self.displayState {
        timer.invalidate()
        return
      }
      let ready = ServerReadinessDetector.isReady(port: Self.serverPort)
      if DisplayStateResolver.resolve(serverReady: ready) == .editor {
        timer.invalidate()
        self.showEditor()
      }
    }
  }

  /// サーバーの予期しない終了を失敗段階つきの表示状態に反映し、エラー表示を提示する。
  /// 呼び出し時点で終了までの出力は onOutput へ配信済み（ServerLifecycleBinding が保証）。
  private func handleUnexpectedServerExit() {
    readinessTimer?.invalidate()
    displayState = DisplayStateResolver.resolve(
      current: displayState, serverReady: false, serverAlive: false)
    guard case .failed(let stage) = displayState else { return }
    showError(ErrorDisplay.compose(
      stage: stage,
      errorOutput: recentServerOutput,
      logURL: logWriter.currentLogURL
    ))
  }

  /// エラー表示（手動検証のみ。組み立てロジックは ErrorDisplay がテスト済み）
  private func showError(_ content: ErrorDisplayContent) {
    let title = NSTextField(labelWithString: content.title)
    title.font = .boldSystemFont(ofSize: 16)
    title.alignment = .center

    let detail = NSTextField(wrappingLabelWithString: content.detail)
    detail.font = .monospacedSystemFont(ofSize: 11, weight: .regular)
    detail.isSelectable = true
    detail.preferredMaxLayoutWidth = 700

    let logLabel = NSTextField(labelWithString: content.logLocation)
    logLabel.textColor = .secondaryLabelColor
    logLabel.isSelectable = true

    let openLogButton = NSButton(
      title: "ログを表示", target: self, action: #selector(revealDiagnosticLog(_:)))

    let stack = NSStackView(views: [title, detail, logLabel, openLogButton])
    stack.orientation = .vertical
    stack.alignment = .centerX
    stack.spacing = 16
    stack.edgeInsets = NSEdgeInsets(top: 40, left: 40, bottom: 40, right: 40)
    window.contentView = stack
  }

  @objc private func revealDiagnosticLog(_ sender: Any?) {
    guard let url = logWriter.currentLogURL else { return }
    NSWorkspace.shared.activateFileViewerSelecting([url])
  }

  private static func diagnosticLogDirectory() -> URL {
    FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("Logs/tenjuu99-blog", isDirectory: true)
  }

  private func showEditor() {
    displayState = .editor
    window.contentView = webView
    webView.load(URLRequest(url: URL(string: "http://127.0.0.1:\(Self.serverPort)/editor.html")!))
  }

  /// @vocab アプリウィンドウ
  /// 画面が別のウィンドウで開こうとした場所（つなぐ画面の「GitHub の画面を開く」など）を、
  /// ふだんのブラウザで開く。アプリウィンドウの中では開かない（手動検証のみ）。
  /// uiDelegate にこの受け口が無いと、別ウィンドウで開く入口は無反応になる。
  func webView(
    _ webView: WKWebView,
    createWebViewWith configuration: WKWebViewConfiguration,
    for navigationAction: WKNavigationAction,
    windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    if let url = navigationAction.request.url, ["http", "https"].contains(url.scheme ?? "") {
      NSWorkspace.shared.open(url)
    }
    return nil
  }

  /// @vocab ファイル選択応答器
  /// 編集画面からのファイル選択要求（<input type="file"> 等）への応答の配線。
  /// 応答の整合はテスト済みの FileSelectionResponder が担い、ここはパネル表示の注入のみ（手動検証）。
  func webView(
    _ webView: WKWebView,
    runOpenPanelWith parameters: WKOpenPanelParameters,
    initiatedByFrame frame: WKFrameInfo,
    completionHandler: @escaping ([URL]?) -> Void
  ) {
    let request = FileSelectionRequest(allowsMultipleSelection: parameters.allowsMultipleSelection)
    completionHandler(
      FileSelectionResponder.respond(request: request, pickFiles: Self.presentFilePicker))
  }

  /// ファイル選択パネル（手動検証のみ。単体テスト対象外）
  private static func presentFilePicker(_ request: FileSelectionRequest) -> [URL]? {
    let panel = NSOpenPanel()
    panel.canChooseFiles = true
    panel.canChooseDirectories = false
    panel.allowsMultipleSelection = request.allowsMultipleSelection
    return panel.runModal() == .OK ? panel.urls : nil
  }
}
