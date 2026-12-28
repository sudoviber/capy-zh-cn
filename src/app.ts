import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex')

/** 已安装的 Capy。本工具只读取它，从不写入。 */
export class App {
  readonly root: string
  readonly renderer: string
  readonly exe: string
  constructor(root: string) {
    this.root = path.resolve(root)
    this.renderer = path.join(this.root, 'Contents/Resources/renderer')
    this.exe = path.join(this.root, 'Contents/MacOS/Capy')
    if (!fs.existsSync(path.join(this.renderer, '_shell.html')) || !fs.existsSync(this.exe)) throw new Error(`这里不是 Capy，或 Capy 的结构变了：${this.root}`)
  }

  get version(): string {
    return execFileSync('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', path.join(this.root, 'Contents/Info.plist')], { encoding: 'utf8' }).trim()
  }

  read(rel: string): Buffer { return fs.readFileSync(path.join(this.renderer, rel)) }

  /** 没运行 / 用本工具打开的中文版 / 直接打开的英文原版。 */
  running(): 'no' | 'zh' | 'en' {
    const lines = execFileSync('/bin/ps', ['-axwwo', 'command='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').filter(l => l === this.exe || l.startsWith(`${this.exe} `))
    return !lines.length ? 'no' : lines.some(l => l.includes('--remote-debugging-pipe')) ? 'zh' : 'en'
  }
}
