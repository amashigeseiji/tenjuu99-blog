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

  /// 更新通知バーと、その下の表示（起動待ち表示・編集画面・エラー表示）の置き場
  private var updateBar: NSStackView!
  private var updateBarHeight: NSLayoutConstraint!
  private var contentContainer: NSView!
  /// 今のコンテンツルート。アプリ更新の入れ替えに失敗したとき、サーバーを起動し直すのに使う
  private var currentContentRootURL: URL?
  /// 配布物に書き込まれたアプリのバージョンとソースフォルダの場所。`swift run` などバンドル外では nil
  private var buildInfo: BuildInfo?
  /// 使っているバージョンより新しいバージョン。無い・分からないときは nil
  private var newVersion: String?
  private var updateState: AppUpdateState = .notStarted
  private var updateLogWriter: DiagnosticLogWriter?
  /// アプリ更新の経過は複数のスレッドから届くため、記録は 1 本の列に並べる
  private let updateLogQueue = DispatchQueue(label: "tenjuu99-blog.app-update-log")

  func applicationDidFinishLaunching(_ notification: Notification) {
    logWriter = DiagnosticLogWriter(directory: Self.diagnosticLogDirectory())
    Self.disableAutomaticTextSubstitutions()
    setUpMainMenu()
    setUpWindow()
    // フォルダ選択ダイアログ（モーダル）を表示する前にアプリを前面化する。
    // `swift run`/`open` はターミナルから起動するため、先に活性化しないとダイアログが裏に隠れる。
    NSApp.activate(ignoringOtherApps: true)

    // scripts/app-bundle/manifest.json の dest と対応する配置契約（BundleLayoutResolver参照）
    let layout = BundleLayoutResolver.resolve(bundleURL: Bundle.main.bundleURL)
    buildInfo = BuildInfo.load(from: layout.buildInfoURL)

    guard let contentRootURL = resolveContentRootOrTerminate() else { return }
    currentContentRootURL = contentRootURL

    serverLifecycle = ServerLifecycleBinding(
      executableURL: layout.nodeExecutableURL,
      arguments: serverArguments(layout: layout),
      currentDirectoryURL: contentRootURL
    )

    startServerAndWait()
    checkForNewVersion()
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
    let aboutItem = NSMenuItem(
      title: "tenjuu99-blog について",
      action: #selector(showAbout(_:)),
      keyEquivalent: ""
    )
    aboutItem.target = self
    appMenu.addItem(aboutItem)
    appMenu.addItem(.separator())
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
      currentContentRootURL = url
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
    setContent(startupLabel)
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

    window.contentView = makeRootView(frame: contentRect)
    setContent(startupLabel)
    window.makeKeyAndOrderFront(nil)
  }

  /// ウィンドウの中身の土台を組み立てる。上の端に更新通知バー、その下に表示の置き場を並べる。
  /// 更新通知バーは出すものが無いあいだ高さ 0 で隠れ、表示の置き場がウィンドウ全体を占める。
  private func makeRootView(frame: NSRect) -> NSView {
    let root = NSView(frame: frame)

    updateBar = NSStackView()
    updateBar.orientation = .horizontal
    updateBar.alignment = .centerY
    updateBar.spacing = 12
    updateBar.edgeInsets = NSEdgeInsets(top: 0, left: 16, bottom: 0, right: 16)
    updateBar.wantsLayer = true
    updateBar.layer?.backgroundColor = NSColor.controlAccentColor.withAlphaComponent(0.15).cgColor
    updateBar.isHidden = true
    updateBar.translatesAutoresizingMaskIntoConstraints = false

    contentContainer = NSView()
    contentContainer.translatesAutoresizingMaskIntoConstraints = false

    root.addSubview(updateBar)
    root.addSubview(contentContainer)
    updateBarHeight = updateBar.heightAnchor.constraint(equalToConstant: 0)
    NSLayoutConstraint.activate([
      updateBar.topAnchor.constraint(equalTo: root.topAnchor),
      updateBar.leadingAnchor.constraint(equalTo: root.leadingAnchor),
      updateBar.trailingAnchor.constraint(equalTo: root.trailingAnchor),
      updateBarHeight,
      contentContainer.topAnchor.constraint(equalTo: updateBar.bottomAnchor),
      contentContainer.leadingAnchor.constraint(equalTo: root.leadingAnchor),
      contentContainer.trailingAnchor.constraint(equalTo: root.trailingAnchor),
      contentContainer.bottomAnchor.constraint(equalTo: root.bottomAnchor),
    ])
    return root
  }

  /// 表示の置き場の中身（起動待ち表示・編集画面・エラー表示）を入れ替える。更新通知バーはそのまま残る。
  private func setContent(_ view: NSView) {
    contentContainer.subviews.forEach { $0.removeFromSuperview() }
    view.translatesAutoresizingMaskIntoConstraints = true
    view.frame = contentContainer.bounds
    view.autoresizingMask = [.width, .height]
    contentContainer.addSubview(view)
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
    setContent(stack)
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
    setContent(webView)
    webView.load(URLRequest(url: URL(string: "http://127.0.0.1:\(Self.serverPort)/editor.html")!))
  }

  // MARK: - アプリ更新

  /// 「tenjuu99-blog について」を開き、使っているアプリのバージョンを示す（手動検証のみ）。
  /// バンドル外で起動したとき（`swift run` など）は、配布物ではないことが分かる表記にする。
  @objc private func showAbout(_ sender: Any?) {
    NSApp.orderFrontStandardAboutPanel(options: [
      .applicationVersion: buildInfo?.appVersion ?? "開発中（配布物ではありません）",
      .version: "",
    ])
    NSApp.activate(ignoringOtherApps: true)
  }

  /// 新しいバージョンが出ているかを調べ、出ていれば更新通知バーで知らせる（手動検証のみ）。
  /// 調べるのは裏で行い、起動を待たせない。つながらない・分からないときは何も出さない
  /// （判定は ReleasedVersionFetcher と UpdateResolver がテスト済み）。
  private func checkForNewVersion() {
    guard let buildInfo else { return }
    DispatchQueue.global(qos: .utility).async { [weak self] in
      let released = ReleasedVersionFetcher.fetch(
        sourceFolder: URL(fileURLWithPath: buildInfo.sourceFolder))
      let newVersion = UpdateResolver.resolve(current: buildInfo.appVersion, released: released)
      DispatchQueue.main.async {
        self?.newVersion = newVersion
        self?.refreshUpdateBar()
      }
    }
  }

  /// @vocab 更新通知バー
  /// 新しいバージョンの知らせとアプリ更新の状態を、更新通知バーに示す（手動検証のみ）。
  /// 出す文言と受ける操作は、テスト済みの UpdateDisplay が決める。
  private func refreshUpdateBar() {
    updateBar.arrangedSubviews.forEach { $0.removeFromSuperview() }
    guard let content = UpdateDisplay.compose(newVersion: newVersion, state: updateState) else {
      updateBar.isHidden = true
      updateBarHeight.constant = 0
      return
    }

    let label = NSTextField(labelWithString: content.message)
    label.lineBreakMode = .byTruncatingTail
    label.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
    updateBar.addArrangedSubview(label)
    if updateState == .updating {
      let spinner = NSProgressIndicator()
      spinner.style = .spinning
      spinner.controlSize = .small
      spinner.startAnimation(nil)
      updateBar.addArrangedSubview(spinner)
    }
    // 文言を左に、操作を右に寄せる
    let spacer = NSView()
    spacer.setContentHuggingPriority(.defaultLow, for: .horizontal)
    updateBar.addArrangedSubview(spacer)
    for action in content.actions {
      let button = NSButton(title: action.title, target: self, action: nil)
      button.bezelStyle = .rounded
      switch action.action {
      case .startUpdate: button.action = #selector(startAppUpdate(_:))
      case .relaunch: button.action = #selector(relaunchWithNewBundle(_:))
      case .revealLog: button.action = #selector(revealUpdateLog(_:))
      }
      updateBar.addArrangedSubview(button)
    }

    updateBarHeight.constant = 40
    updateBar.isHidden = false
  }

  /// アプリ更新を始める（手動検証のみ）。組み立ては裏で進み、編集は続けられる。
  /// 入っている配布物には触れない（進め方は AppUpdateRunner がテスト済み）。
  @objc private func startAppUpdate(_ sender: Any?) {
    guard let buildInfo, let newVersion, updateState != .updating else { return }

    // 始めると利用者の記事や動いているアプリを書き換えてしまう置き方のときは、始めずに理由を示す
    if let reason = AppUpdateRunner.blockingReason(
      sourceFolder: URL(fileURLWithPath: buildInfo.sourceFolder),
      contentRoot: currentContentRootURL,
      installedBundle: Bundle.main.bundleURL)
    {
      let alert = NSAlert()
      alert.messageText = "このままでは更新できません"
      alert.informativeText = reason
      alert.addButton(withTitle: "OK")
      alert.runModal()
      return
    }

    let writer = DiagnosticLogWriter(directory: Self.diagnosticLogDirectory(), kind: .appUpdate)
    // ログ開始に失敗しても更新は続ける（記録なしで進む）
    try? writer.startSession()
    updateLogWriter = writer
    // 進行器からの知らせは遅れて届く。そのあいだに二度目が始まらないよう、ここで更新中にしておく
    updateState = .updating
    refreshUpdateBar()
    let logQueue = updateLogQueue
    let sourceFolder = URL(fileURLWithPath: buildInfo.sourceFolder)

    DispatchQueue.global(qos: .utility).async { [weak self] in
      AppUpdateRunner.run(
        version: newVersion,
        sourceFolder: sourceFolder,
        searchPath: buildInfo.buildPath,
        log: { text in logQueue.async { writer.append(text) } },
        onStateChange: { state in
          DispatchQueue.main.async {
            self?.updateState = state
            self?.refreshUpdateBar()
          }
        }
      )
    }
  }

  /// 入っている配布物を新しい配布物に入れ替え、アプリを開き直す（手動検証のみ）。
  /// 入れ替えに失敗したときは、元の配布物が元の場所に戻る（BundleReplacer がテスト済み）ので、
  /// サーバーを起動し直して、それまでのバージョンのまま使い続けられるようにする。
  @objc private func relaunchWithNewBundle(_ sender: Any?) {
    guard let buildInfo, updateState == .awaitingRelaunch else { return }
    let installedURL = Bundle.main.bundleURL
    let builtURL = BundleBuildProcedure.builtBundleURL(
      sourceFolder: URL(fileURLWithPath: buildInfo.sourceFolder))

    // 入れ替えの最中に、サーバーが古い配布物の中身を読みに行かないよう、先に止める
    stopServer()
    startupLabel.stringValue = "新しいバージョンに入れ替えています…"
    setContent(startupLabel)
    // 入れ替えのあいだ、開き直す操作をもう一度受けないよう、更新中の表示に戻す
    updateState = .updating
    refreshUpdateBar()

    // 配布物の写しには数秒かかるため、画面を止めないよう裏で行う
    DispatchQueue.global(qos: .userInitiated).async { [weak self] in
      let result = Result { try BundleReplacer.replace(installed: installedURL, with: builtURL) }
      DispatchQueue.main.async {
        switch result {
        case .success:
          self?.relaunch(at: installedURL)
        case .failure(let error):
          self?.recoverFromReplaceFailure(error)
        }
      }
    }
  }

  /// 入れ替えに失敗したあと、それまでのバージョンのまま使い続けられるようにする（手動検証のみ）。
  private func recoverFromReplaceFailure(_ error: Error) {
    let writer = updateLogWriter
    updateLogQueue.async { writer?.append("配布物を入れ替えられませんでした: \(error)\n") }
    updateState = .failed
    refreshUpdateBar()
    if let currentContentRootURL {
      switchProject(to: currentContentRootURL)
    }
  }

  /// このアプリを終了し、同じ場所の新しい配布物を開く（手動検証のみ）。
  private func relaunch(at installedURL: URL) {
    // このアプリが終わるのを待ってから、同じ場所の新しい配布物を開く
    let relauncher = Process()
    relauncher.executableURL = URL(fileURLWithPath: "/bin/sh")
    relauncher.arguments = [
      "-c", "while kill -0 \"$0\" 2>/dev/null; do sleep 0.2; done; open \"$1\"",
      String(ProcessInfo.processInfo.processIdentifier), installedURL.path,
    ]
    do {
      try relauncher.run()
    } catch {
      // 入れ替えは済んでいるが、開き直しを頼めなかった。黙って閉じず、手で開き直すよう伝える
      let writer = updateLogWriter
      updateLogQueue.async { writer?.append("アプリを開き直せませんでした: \(error)\n") }
      let alert = NSAlert()
      alert.messageText = "新しいバージョンに入れ替えました"
      alert.informativeText = "自動で開き直せませんでした。アプリを終了するので、もう一度開いてください。"
      alert.addButton(withTitle: "終了")
      alert.runModal()
    }
    NSApp.terminate(nil)
  }

  @objc private func revealUpdateLog(_ sender: Any?) {
    guard let url = updateLogWriter?.currentLogURL else { return }
    NSWorkspace.shared.activateFileViewerSelecting([url])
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
