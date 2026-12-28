import fs from 'node:fs'
import path from 'node:path'
import * as acorn from 'acorn'
import type { App } from './app.ts'
import { SKIP_FILES, collect, translate, type Problem } from './scan.ts'

export type Dict = Map<string, string>
export const DICT_FILE = path.join(import.meta.dirname, '../dict/zh-CN.json')
/** 词库：英文 → 中文。中文留空表示故意保留英文。 */
export const loadDict = (f = DICT_FILE): Dict => new Map(Object.entries(JSON.parse(fs.readFileSync(f, 'utf8')) as Record<string, string>))

/** 同一个英文词在不同页面意思不同时，按页面覆盖：{ "页面文件名前缀": { "Memory": "内存" } } */
const PAGE_FILE = path.join(import.meta.dirname, '../dict/by-page.json')
const byPage = Object.entries(JSON.parse(fs.readFileSync(PAGE_FILE, 'utf8')) as Record<string, Record<string, string>>)
export const dictFor = (rel: string, dict: Dict): Dict => {
  const hit = byPage.filter(([p]) => rel.startsWith(`assets/${p}-`))
  return hit.length ? new Map([...dict, ...hit.flatMap(([, d]) => Object.entries(d))]) : dict
}

const HAS_UI = /jsx|label:|title:|toast/
export const uiFiles = (app: App): string[] => fs.readdirSync(path.join(app.renderer, 'assets'))
  .filter(f => f.endsWith('.js') && !SKIP_FILES.test(f)).sort().map(f => `assets/${f}`)

export interface Plan { out: Map<string, string>; done: number; missing: Map<string, string[]>; problems: Problem[] }

/** 生成汉化后的界面文件。只读 Capy，不写入。 */
export function plan(app: App, dict: Dict): Plan {
  const p: Plan = { out: new Map(), done: 0, missing: new Map(), problems: [] }
  for (const rel of uiFiles(app)) {
    const src = app.read(rel).toString('utf8')
    if (!HAS_UI.test(src)) continue
    const r = translate(src, dictFor(rel, dict))
    r.missing.forEach(u => { const a = p.missing.get(u.key) ?? []; a.push(rel); p.missing.set(u.key, a) })
    p.problems.push(...r.problems)
    p.done += r.done
    if (r.code === src) continue
    try { acorn.parse(r.code, { ecmaVersion: 'latest', sourceType: 'module' }) } catch (e) { throw new Error(`${rel} 汉化后语法不对：${(e as Error).message}`) }
    p.out.set(rel, r.code)
  }
  return p
}

export function extract(app: App): Map<string, string[]> {
  const all = new Map<string, string[]>()
  for (const rel of uiFiles(app)) {
    const src = app.read(rel).toString('utf8')
    if (HAS_UI.test(src)) for (const u of collect(src).units) { const a = all.get(u.key) ?? []; if (!a.includes(rel)) a.push(rel); all.set(u.key, a) }
  }
  return all
}
