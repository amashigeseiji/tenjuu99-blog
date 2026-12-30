/**
 * テスト用の、GitHub のテンプレートの置き場のふりをする通信の関数。
 * 置き場の内容と版を持ち、update で内容を差し替えると版が進む。呼ばれた内容を calls に残す。
 * どのブランチを聞かれても同じ版を返す。
 * @param {Record<string, string>} initialFiles パス → 内容
 * @param {{ owner?: string, repo?: string, apiBase?: string }} [options]
 * @returns {{
 *   fetch: typeof fetch,
 *   calls: Array<{ method: string, path: string }>,
 *   update: (files: Record<string, string>) => void,
 *   version: () => string,
 *   designation: (branch?: string) => { means: 'github', github: { owner: string, repo: string, branch?: string, api_base: string } },
 * }}
 */
export function createFakeGitHubSource(initialFiles, { owner = 'maker', repo = 'look', apiBase = 'https://api.test' } = {}) {
  let files = { ...initialFiles }
  let revision = 1
  const calls = []
  const prefix = `${apiBase}/repos/${owner}/${repo}/git/`
  const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  const version = () => `commit${revision}`

  const fetch = async (url, init = {}) => {
    const path = String(url).replace(prefix, '')
    calls.push({ method: (init.method ?? 'GET').toUpperCase(), path })
    const names = Object.keys(files)
    if (path.startsWith('ref/heads/')) return json({ object: { sha: version() } })
    if (path === `commits/${version()}`) return json({ tree: { sha: `tree${revision}` } })
    if (path.startsWith(`trees/tree${revision}`)) {
      return json({ truncated: false, tree: names.map((n, i) => ({ path: n, type: 'blob', sha: `blob${revision}-${i}`, mode: '100644' })) })
    }
    const blob = path.match(/^blobs\/blob(\d+)-(\d+)$/)
    if (blob && Number(blob[1]) === revision) {
      return json({ encoding: 'base64', content: Buffer.from(files[names[Number(blob[2])]]).toString('base64') })
    }
    return new Response('{"message":"Not Found"}', { status: 404 })
  }

  return {
    fetch,
    calls,
    update: (next) => { files = { ...next }; revision += 1 },
    version,
    designation: (branch) => ({ means: 'github', github: { owner, repo, ...(branch ? { branch } : {}), api_base: apiBase } }),
  }
}
