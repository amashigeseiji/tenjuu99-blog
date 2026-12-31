import http from 'node:http'
import { spawn as nodeSpawn } from 'node:child_process'
import { LINK_SCREEN_PATH } from './linkScreenEndpoint.js'

/** 開き直しを頼む入口（つなぐ画面が、つながったあとに頼む） */
export const REOPEN_PATH = `${LINK_SCREEN_PATH}/reopen`

/**
 * @vocab スタンバイサーバー
 * @test tests/github-link/standbyServer.test.js
 * コンテンツルートを開けないあいだ、編集画面の代わりにつなぐ画面だけを出すサーバーを作る。
 * つなぐ画面への問い合わせはつなぐ画面エンドポイントに取り次ぎ、編集画面を開こうとしたら
 * つなぐ画面に案内する。開き直しを頼まれたら、応じてから待ち受けをやめ（入口を空け）、reopen を呼ぶ。
 * 開き直すのは一度だけ（続けて頼まれても、二つめ以降は応じるだけで何もしない）。
 * @param {object} deps
 * @param {ReturnType<typeof import('./linkScreenEndpoint.js').createLinkScreenEndpoint>} deps.endpoint つなぐ画面エンドポイント
 * @param {() => void} deps.reopen コンテンツルートを開き直す
 * @returns {import('node:http').Server} まだ待ち受けていないサーバー（listen は呼び出し側が行う）
 */
export function serveLinkScreen({ endpoint, reopen }) {
  /** 開き直しをもう頼まれたか */
  let reopening = false
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost')
    try {
      if (request.method === 'POST' && url.pathname === REOPEN_PATH) {
        const first = !reopening
        reopening = true
        response.writeHead(202, { 'content-type': 'application/json', connection: 'close' })
        response.end(JSON.stringify({ reopening: true }), () => {
          if (!first) return
          server.close(() => reopen())
          server.closeAllConnections()
        })
        return
      }
      const answer = await endpoint.answer(request.method, url.pathname)
      if (answer) {
        response.writeHead(answer.status, { 'content-type': answer.contentType, 'cache-control': 'no-store' })
        response.end(answer.body)
        return
      }
      if (request.method === 'GET') {
        response.writeHead(302, { location: `${LINK_SCREEN_PATH}?return=${encodeURIComponent(url.pathname + url.search)}` })
        response.end()
        return
      }
      response.writeHead(503, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ success: false, error: 'GitHub につなぐまで、コンテンツルートを開けません' }))
    } catch (e) {
      console.log(e)
      response.writeHead(500, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ success: false, error: 'つなぐ画面を出せませんでした' }))
    }
  })
  return server
}

/**
 * @vocab スタンバイサーバー
 * @test tests/github-link/standbyServer.test.js
 * コンテンツルートを開き直す。起動したときと同じやり方で、同じコンテンツルートをもう一度開く。
 * いまのプロセスは残り、止める合図を取り次ぎ、開き直した側が終わったら一緒に終わる
 * （起動した側からは、一つのサーバーが動き続けているように見える）。
 * @param {object} [deps]
 * @param {typeof import('node:child_process').spawn} [deps.spawn] プロセスを起こす関数（テスト等での注入用）
 * @param {Pick<NodeJS.Process, 'execPath'|'execArgv'|'argv'|'cwd'|'env'|'on'|'exit'>} [deps.process] いまのプロセス（テスト等での注入用）
 * @returns {void}
 */
export function reopenContentRoot({ spawn = nodeSpawn, process: proc = process } = {}) {
  const child = spawn(proc.execPath, [...proc.execArgv, ...proc.argv.slice(1)], {
    cwd: proc.cwd(),
    env: proc.env,
    stdio: 'inherit',
  })
  for (const signal of ['SIGINT', 'SIGTERM']) {
    proc.on(signal, () => child.kill(signal))
  }
  child.on('exit', (code) => proc.exit(code ?? 1))
}
