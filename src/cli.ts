#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { App } from './app.ts'
import { launch, translated } from './launch.ts'
import { extract, loadDict, plan } from './patch.ts'
import { shortcut } from './shortcut.ts'

const HELP = `Capy 简体中文补丁（不修改 Capy 的任何文件）

用法：node src/cli.ts <命令> [--app /Applications/Capy.app]

  launch    打开中文版 Capy。本命令要一直运行到 Capy 退出
  shortcut  生成“Capy 中文.app”，以后双击它打开；--out <文件夹>，默认 ~/Applications
  status    查看 Capy 现在是中文版还是英文版
  check     检查漏翻和译文错误；--out <文件> 导出漏翻清单
  extract   导出全部英文文案；--out <文件>
`
const { values: o, positionals: [cmd] } = parseArgs({
  allowPositionals: true,
  options: { app: { type: 'string', default: '/Applications/Capy.app' }, out: { type: 'string' }, gui: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
})

async function main() {
  if (o.help || !cmd) return console.log(HELP)
  const app = new App(o.app)
  switch (cmd) {
    case 'launch': {
      const now = app.running()
      if (now === 'zh') return void execFileSync('/usr/bin/open', ['-a', app.root]) // 已经是中文版，切到它的窗口
      if (now === 'en') throw new Error('Capy 正在以英文原版运行。请先完全退出 Capy（⌘Q），再打开中文版。')
      const files = translated(app)
      const { child, link } = launch(app, files, { log: s => console.error(s) })
      // 关掉终端或按 Ctrl+C 时不能留下一个加载不了页面的 Capy，让它一起正常退出。
      for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(s, () => child.kill('SIGTERM'))
      console.log(`已打开中文版 Capy ${app.version}（准备了 ${files.size} 个界面文件）。`)
      const code = await new Promise<number | null>((res, rej) => { child.on('exit', res); child.on('error', rej) })
      return console.log(`Capy 已退出（${code ?? '信号'}），共换上 ${link.served.size} 个中文界面文件。`)
    }
    case 'shortcut': return console.log(`已生成：${shortcut(app, path.resolve(o.out ?? path.join(os.homedir(), 'Applications')))}`)
    case 'status': return console.log(`Capy ${app.version}：${{ no: '没有运行', zh: '正在运行中文版', en: '正在运行英文原版' }[app.running()]}`)
    case 'check': {
      const p = plan(app, loadDict())
      console.log(`Capy ${app.version}：可替换 ${p.done} 处，漏翻 ${p.missing.size} 条，译文错误 ${p.problems.length} 条。`)
      p.problems.slice(0, 50).forEach(x => console.log(`  ${x.why}：${x.key} → ${x.zh}`))
      if (o.out) fs.writeFileSync(o.out, JSON.stringify(Object.fromEntries([...p.missing.keys()].sort().map(k => [k, ''])), null, 2) + '\n')
      else [...p.missing].slice(0, 20).forEach(([k, f]) => console.log(`  漏翻：${k}  (${f[0]})`))
      if (p.problems.length) process.exitCode = 1
      return
    }
    case 'extract': {
      const all = extract(app)
      if (o.out) fs.writeFileSync(o.out, JSON.stringify(Object.fromEntries(all), null, 1) + '\n')
      return console.log(`共 ${all.size} 条文案${o.out ? `，已写入 ${o.out}` : ''}`)
    }
    default: console.log(HELP); process.exitCode = 1
  }
}

main().catch((e: Error) => {
  console.error(e.message)
  if (o.gui) execFileSync('/usr/bin/osascript', ['-e', 'on run a', '-e', 'display alert "无法打开中文版 Capy" message (item 1 of a)', '-e', 'end run', e.message])
  process.exitCode = 1
})
