import http from 'http'
import url from 'url'
import fs from 'node:fs'
import { distDir, srcDir, serverDir } from './dir.js'
import { styleText } from 'node:util'
import handle from './tryServer.js'
import contentType from './contentType.js'
import config, { templateSetAvailability } from './config.js'
import { rootDir } from './dir.js'
import { createContentRootLinkEndpoint } from './github-link/linkScreenEndpoint.js'
import { decideReopenAfterLinking } from './github-link/startupModeResolver.js'

/**
 * @param {object} [options]
 * @param {() => void} [options.reopen] コンテンツルートを開き直す。渡されていれば、前に取り寄せたテンプレートで
 *   開いているとき（理由が認証情報）、GitHub につながったあとの開き直しの頼みに応じる
 * @returns {import('node:http').Server}
 */
const server = ({ reopen } = {}) => {
  // つなぐ画面は、開いているコンテンツルートからも同じものに来られる（止まった場面ではスタンバイサーバーが出す）
  const linkEndpoint = createContentRootLinkEndpoint({
    contentRoot: rootDir,
    siteConfig: config,
    contentRootOpened: true,
    ...(reopen ? { reopener: { needed: () => decideReopenAfterLinking(templateSetAvailability), run: reopen } } : {}),
  })
  return http.createServer(async (request, response) => {
    request.setEncoding('utf8')
    const url = new URL(`http://${request.headers.host}${request.url}`)
    let linkAnswer
    try {
      linkAnswer = await linkEndpoint.answer(request.method, url.pathname)
    } catch (e) {
      console.log(styleText('red', `[github-link ${request.method}] 500`), request.url, e?.message ?? e)
      response.writeHead(500, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ success: false, error: 'つなぐ画面を出せませんでした' }))
      return
    }
    if (linkAnswer) {
      console.log(styleText('blue', `[github-link ${request.method}]`), request.url)
      response.writeHead(linkAnswer.status, { 'content-type': linkAnswer.contentType, 'cache-control': 'no-store' })
      response.end(linkAnswer.body, () => linkAnswer.afterSent?.())
      return
    }
    const urlPathNameDecoded = decodeURIComponent(url.pathname)
    const isIndex = urlPathNameDecoded.match(/(.+)?\/$/)
    let path = isIndex ? `${urlPathNameDecoded}index.html` : urlPathNameDecoded
    if (!path.includes('.')) {
      const result = await handle(path, request, response)
      if (result) {
        return
      }
      path += '.html'
    }
    let filePath = `${distDir}${path}`
    if (!fs.existsSync(filePath)) {
      filePath = `${srcDir}${path}`
    }
    if (!fs.existsSync(filePath)) {
      console.log(styleText('red', `[${request.method}] 404`), request.url)
      const errorContent = fs.readFileSync(`${distDir}/404.html`)
      response.writeHead(404)
      response.end(errorContent)
      return
    }
    try {
      const content = fs.readFileSync(filePath, 'binary')

      const ext = path.split('.')[1]
      console.log(styleText('green', `[${request.method}] 200`), request.url)
      response.writeHead(200, { 'Content-Type': `${contentType(ext)}; charset=utf-8` })
      response.end(content, 'binary')
    } catch (e) {
      console.log(e)
      console.log(styleText('red', `[${request.method}] 500`), request.url)
      const errorContent = fs.readFileSync(`${distDir}/500.html`)
      response.writeHead(500)
      response.end(errorContent)
    }
  })
}

export default server
