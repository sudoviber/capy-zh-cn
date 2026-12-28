import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { App } from './app.ts'

const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`
const ID = 'local.capy-zh-cn.launcher'

/** 生成“Capy 中文.app”：双击就用本工具打开 Capy。里面只有一个脚本和 Capy 的图标。 */
export function shortcut(app: App, dir: string): string {
  const to = path.join(dir, 'Capy 中文.app'), plist = path.join(to, 'Contents/Info.plist')
  if (fs.existsSync(to) && !(fs.existsSync(plist) && fs.readFileSync(plist, 'utf8').includes(ID))) throw new Error(`已经有别的“Capy 中文.app”，不覆盖：${to}`)
  fs.rmSync(to, { recursive: true, force: true })
  fs.mkdirSync(path.join(to, 'Contents/MacOS'), { recursive: true })
  fs.mkdirSync(path.join(to, 'Contents/Resources'))
  const icon = execFileSync('/usr/bin/plutil', ['-extract', 'CFBundleIconFile', 'raw', path.join(app.root, 'Contents/Info.plist')], { encoding: 'utf8' }).trim().replace(/(\.icns)?$/, '.icns')
  fs.copyFileSync(path.join(app.root, 'Contents/Resources', icon), path.join(to, 'Contents/Resources/icon.icns'))
  const keys = { CFBundleExecutable: 'launcher', CFBundleIconFile: 'icon', CFBundleIdentifier: ID, CFBundleName: 'Capy 中文', CFBundlePackageType: 'APPL', CFBundleShortVersionString: '1.0' }
  fs.writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
${Object.entries(keys).map(([k, v]) => `<key>${k}</key><string>${v}</string>`).join('\n')}
<key>LSUIElement</key><true/>
</dict></plist>
`)
  // 启动器要一直在后台运行到 Capy 退出，所以脱离这个 .app，下次双击才会再次执行。
  fs.writeFileSync(path.join(to, 'Contents/MacOS/launcher'), `#!/bin/sh
LOG="$HOME/Library/Logs/capy-zh-cn.log"
nohup ${q(process.execPath)} ${q(path.join(import.meta.dirname, 'cli.ts'))} launch --gui --app ${q(app.root)} >"$LOG" 2>&1 </dev/null &
`, { mode: 0o755 })
  return to
}
