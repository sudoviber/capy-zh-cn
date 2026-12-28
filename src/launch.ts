import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { type App, sha } from './app.ts'
import { loadDict, plan } from './patch.ts'

export const DATA = path.join(os.homedir(), 'Library/Application Support/capy-zh-cn')
const HERE = import.meta.dirname
const ORIGIN = 'capy://app/'

/** 汉化后的界面文件。生成一次要几秒，按 Capy 文件、词库和代码的内容缓存，任何一样变了就重新生成。 */
export function translated(app: App, dir = path.join(DATA, 'cache')): Map<string, string> {
  const assets = path.join(app.renderer, 'assets')
  const stamp = fs.readdirSync(assets).sort().map(f => { const s = fs.statSync(path.join(assets, f)); return `${f}:${s.size}:${s.mtimeMs}` })
  const own = ['scan.ts', 'patch.ts', '../dict/zh-CN.json', '../dict/by-page.json'].map(f => sha(fs.readFileSync(path.join(HERE, f))))
  const file = path.join(dir, `${sha([...stamp, ...own].join('\n')).slice(0, 16)}.json`)
  if (fs.existsSync(file)) try { return new Map(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))) } catch { /* 缓存坏了就重新生成 */ }
  const p = plan(app, loadDict())
  if (p.problems.length) throw new Error(`词库里有 ${p.problems.length} 条译文的占位符不对，先运行 check 查看。`)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(Object.fromEntries(p.out)))
  fs.renameSync(`${file}.tmp`, file)
  return p.out
}

type Msg = { id?: number; method?: string; params?: any; sessionId?: string; result?: any; error?: { message: string } }
export interface Link { send(method: string, params?: object, sessionId?: string): Promise<Msg>; pages: Set<string>; served: Set<string> }

/** 通过管道（Chrome 调试协议，消息以 \0 分隔）接管界面文件的加载。只拦 Capy 自己的界面文件，不看网页内容。 */
export function connect(w: Writable, r: Readable, files: Map<string, string>, log: (s: string) => void = () => {}): Link {
  const waiting = new Map<number, (m: Msg) => void>()
  const link: Link = {
    pages: new Set(), served: new Set(),
    send: (method, params = {}, sessionId) => new Promise(res => { waiting.set(++id, res); w.write(`${JSON.stringify({ id, method, params, sessionId })}\0`) }),
  }
  let id = 0, buf = ''
  const tell = (method: string, params: object, sessionId?: string) => void link.send(method, params, sessionId).then(m => { if (m.error) log(`${method}：${m.error.message}`) })
  const on = (m: Msg) => {
    if (m.method === 'Target.attachedToTarget') {
      const s = m.params.sessionId
      link.pages.add(s)
      // 页面此时是暂停的，要连续发送，不能等前一条的回复。
      tell('Fetch.enable', { patterns: [{ urlPattern: `${ORIGIN}assets/*.js*` }] }, s)
      tell('Runtime.runIfWaitingForDebugger', {}, s)
    } else if (m.method === 'Target.detachedFromTarget') link.pages.delete(m.params.sessionId)
    else if (m.method === 'Fetch.requestPaused') {
      const { requestId, request } = m.params
      const rel = request.url.startsWith(ORIGIN) ? decodeURIComponent(new URL(request.url).pathname).slice(1) : ''
      const code = files.get(rel)
      if (code === undefined) return tell('Fetch.continueRequest', { requestId }, m.sessionId)
      link.served.add(rel)
      tell('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/javascript; charset=utf-8' }], body: Buffer.from(code).toString('base64') }, m.sessionId)
    }
  }
  r.setEncoding('utf8')
  r.on('data', (d: string) => {
    buf += d
    for (let i; (i = buf.indexOf('\0')) >= 0;) {
      const m = JSON.parse(buf.slice(0, i)) as Msg
      buf = buf.slice(i + 1)
      if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id) } else on(m)
    }
  })
  w.on('error', () => {}) // Capy 退出时管道会断
  r.on('error', () => {})
  tell('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'page' }] })
  return link
}

/** 编译一个小启动器，让 macOS 把麦克风、文件等权限算在 Capy 头上，而不是终端或本工具。没有编译器就直接启动。 */
export function helper(dir = DATA): string | null {
  const src = path.join(HERE, 'spawn.c'), bin = path.join(dir, `spawn-${sha(fs.readFileSync(src)).slice(0, 12)}`)
  if (fs.existsSync(bin)) return bin
  try {
    fs.mkdirSync(dir, { recursive: true })
    execFileSync('/usr/bin/xcode-select', ['-p'], { stdio: 'ignore' }) // 没装命令行工具时，直接跑 cc 会弹安装窗口
    execFileSync('/usr/bin/cc', ['-O1', '-o', bin, src], { stdio: 'ignore' })
    return bin
  } catch { return null }
}

/** 和从程序坞打开时一样干净的环境，不把终端里的变量带进去。 */
const cleanEnv = () => ({
  PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
  ...Object.fromEntries(['HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'SSH_AUTH_SOCK', '__CF_USER_TEXT_ENCODING'].flatMap(k => process.env[k] ? [[k, process.env[k]!]] : [])),
})

export function launch(app: App, files: Map<string, string>, o: { args?: string[]; env?: Record<string, string>; log?: (s: string) => void } = {}): { child: ChildProcess; link: Link } {
  const args = ['--remote-debugging-pipe', ...(o.args ?? [])], bin = helper()
  const child = spawn(bin ?? app.exe, bin ? [app.exe, ...args] : args, { cwd: '/', detached: true, env: { ...cleanEnv(), ...o.env }, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
  return { child, link: connect(child.stdio[3] as Writable, child.stdio[4] as Readable, files, o.log) }
}
