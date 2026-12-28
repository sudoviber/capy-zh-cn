import * as acorn from 'acorn'
import MagicString from 'magic-string'

/** 这些属性的值会直接显示在界面上。 */
export const UI_KEYS = new Set([
  'children', 'label', 'title', 'description', 'placeholder', 'aria-label', 'aria-description', 'aria-roledescription',
  'aria-valuetext', 'emptyLabel', 'loadingLabel', 'tooltip', 'hint', 'note', 'alt', 'heading', 'subtitle', 'summary',
  'confirmLabel', 'cancelLabel', 'actionLabel', 'caption', 'header', 'footer', 'trailing', 'empty', 'helper', 'help',
  'detail', 'body', 'subheading', 'cta', 'tagline', 'blurb', 'headline', 'hintLabel', 'triggerLabel', 'submitLabel',
  'doneLabel', 'backLabel', 'clearLabel', 'chooseLabel', 'submittingLabel', 'editLabel', 'deleteLabel', 'allLabel', 'addLabel', 'finishLabel',
  'waitLabel', 'phaseLabel', 'ariaLabel', 'navLabel', 'badge', 'word', 'property', 'chip', 'sentence', 'pending', 'pendingLabel', 'successLabel', 'errorLabel', 'closeLabel', 'searchPlaceholder', 'emptyText', 'unit', 'suffix', 'prefix',
])
/** 可能显示，也可能参与程序判断：只翻带空格的句子，并避开出现在比较里的文本。 */
const SOFT_KEYS = new Set(['message', 'text', 'reason', 'status', 'error', 'success', 'loading', 'content', 'name', 'value'])
/** 这些属性下的内容一律不碰。 */
const DENY_KEYS = new Set([
  'className', 'searchTerms', 'keywords', 'aliases', 'prompt', 'systemPrompt', 'instructions', 'pattern', 'regex', 'href',
  'src', 'url', 'command', 'code', 'css', 'style', 'event', '_tag', 'type', 'kind', 'id', 'key', 'examples', 'displayName',
  'name', 'doc', 'adminDescription', 'authorization', 'Authorization', 'mono', 'sans', 'serif', 'fontFamily', 'userAgent',
  'model', 'modelName', 'provider', 'd', 'path', 'cliDescription', 'refusal', 'log', 'span', 'method',
])
const DENY_CALLS = new Set([
  'annotate', 'annotations', 'annotateKey', 'describe', 'meta', 'includes', 'startsWith', 'endsWith', 'indexOf', 'has',
  'get', 'set', 'delete', 'split', 'replace', 'replaceAll', 'match', 'test', 'getItem', 'setItem', 'removeItem', 'querySelector',
  'addEventListener', 'capture', 'track', 'log', 'warn', 'debug', 'info', 'invariant', 'withSpan', 'fn', 'literal', 'for',
  'localeCompare', 'createElement', 'getElementById', 'die', 'dieMessage', 'logWarning', 'logError', 'logInfo', 'logDebug',
])
/** 内部设计演示（/design）、语法高亮、代码主题、WASM、三维与图表库、插件开发报错。按“有没有被产品页面引用”核实过，不能只看名字。 */
export const SKIP_FILES = /^(design-|langs-bundle|diff-themes|emacs|cpp-|wasm|draco|model-view|store\.worker|ghostty|src-|math-|web-|worker-|manifest-|runtime-atoms|[A-Z0-9]{8}-|\w*[dD]iagram-)/

export type Tier = 'ui' | 'sentence'
export interface Hit { key: string; tier: Tier; prop: string }
type Node = any

const isStr = (n: Node) => (n.type === 'Literal' && typeof n.value === 'string') || n.type === 'TemplateLiteral'
const keyName = (p: Node): string => String(p.key?.name ?? p.key?.value ?? '')
export const textOf = (n: Node): string => n.type === 'Literal'
  ? n.value
  : n.quasis.map((q: Node, i: number) => q.value.cooked + (i < n.expressions.length ? `{${i}}` : '')).join('')

const hasWords = (t: string) => /[A-Za-z]{2}/.test(t.replace(/\{\d+\}/g, ''))
const looksCode = (t: string) =>
  /^[a-z][\w-]*([.:/#][\w.-]+)+$/.test(t) || /https?:\/\/\S+$|=>|<\/?[a-z]|&&|\bfunction\b|[{;]\s*\n|^[\w.-]+@/.test(t) || /^[A-Z0-9_]+_[A-Z0-9_]+$/.test(t)
const isSentence = (t: string) => {
  const s = t.trim()
  return /^(["“]?[A-Z]|\{0\} [a-z])/.test(s) && /\s/.test(s) && /[a-z]{2}/.test(s.replace(/\{\d+\}/g, '')) && s.length < 900
}

/** `${n===1?``:`s`}` 这类复数后缀，译文里可以省掉。 */
export function isPlural(n: Node): boolean {
  if (n.type === 'ConditionalExpression') return [n.consequent, n.alternate].every((x: Node) =>
    isPlural(x) || (isStr(x) && /^(|s|es|y|ies|is|are|has|have|was|were|it|them|this|these|that|those|its|their|a|an)$/.test(textOf(x).trim())))
  return false
}

function children(n: Node): Node[] {
  const out: Node[] = []
  for (const k in n) {
    if (k === 'type' || k === 'start' || k === 'end') continue
    const v = n[k]
    if (Array.isArray(v)) { for (const x of v) if (x?.type) out.push(x) } else if (v?.type) out.push(v)
  }
  return out
}

const isJsxCall = (n: Node) => {
  if (n?.type !== 'CallExpression') return false
  const c = n.callee.type === 'SequenceExpression' ? n.callee.expressions.at(-1) : n.callee
  return /^jsxs?$/.test(c.property?.name ?? c.name ?? '')
}
const calleeName = (n: Node): string => {
  const c = n.callee.type === 'SequenceExpression' ? n.callee.expressions.at(-1) : n.callee
  return c.property?.name ?? c.name ?? ''
}

const litOf = (n: Node): string | null => n && isStr(n) && !(n.expressions?.length) ? textOf(n) : null
const isCap = (n: Node) => /^[A-Z]/.test(litOf(n) ?? '')
/** { done: 'Done', in_progress: 'In progress' } 这种标签表；键盘按键表除外。 */
const isLabelMap = (o: Node) => o?.type === 'ObjectExpression' && o.properties.length >= 2 &&
  o.properties.every((p: Node) => p.type === 'Property' && (isCap(p.value) || /^\d+ px$/.test(litOf(p.value) ?? ''))) &&
  !o.properties.some((p: Node) => /^(arrow\w+|ctrl|shift|meta|enter|escape|\d+)$/i.test(keyName(p)))
/** 条件表达式里没有小写的字符串分支；有的话多半是内部值。 */
const allCap = (n: Node): boolean => n.type === 'ConditionalExpression' ? allCap(n.consequent) && allCap(n.alternate) : litOf(n) === null || litOf(n) === '' || isCap(n)
/** 星期、月份表。 */
const isDates = (n: Node) => n.elements.length >= 7 && /^(Sunday|Monday|January|Sun|Mon|Jan)$/.test(litOf(n.elements[0]) ?? '')
/** 日期格式化库自己的语言表，解析用户数据时也要用，不翻。 */
const DATE_LOCALE = /^(short)?(days|months)$/i
/** f(verb(done, 'Reading', 'Read'), 'thread')：跟在动词后面的宾语，小写也是文案。 */
const followsVerb = (args: Node[]) => args[0]?.type === 'CallExpression' && isVerbPair(args[0].arguments)
/** f(done, 'Searching', 'Searched') 这种“进行中 / 已完成”成对的动词。 */
const isVerbPair = (args: Node[]) => args.some((a, i) => /^[A-Z][a-z]+ing\b/.test(litOf(a) ?? '') && isCap(args[i + 1]))

const KEYS = /^(return|enter|tab|esc|escape|space|backspace|delete|forwarddelete|home|end|pageup|pagedown)$/
/** 用量图表标题和卡片里拼接用的小写短语，只用于显示。 */
const PHRASES = /^(per (hour|day|week|month)|by (source|model|member|token type)|shared and private|read from cache)$/

/** 判断字符串所处的位置。返回 null 表示不能动。 */
function classify(n: Node, anc: Node[]): { tier: Tier; prop: string; word?: boolean; loose?: boolean } | null {
  let c = n
  let soft = false
  let word = false
  for (let i = anc.length - 1; i >= 0; i--) {
    const p = anc[i]
    switch (p.type) {
      case 'ConditionalExpression': if (p.test === c) return null; c = p; continue
      case 'ArrayExpression':
        // [`captains`, `Captains`]：内部名和显示名成对的选项；键盘按键名除外。
        if (!KEYS.test(litOf(p.elements[0]) ?? '') && c === p.elements[1] && isCap(c) && /^[a-z][a-z_-]*$/.test(litOf(p.elements[0]) ?? '')) return { tier: 'ui', prop: 'pair' }
        if (isVerbPair(p.elements) || (isDates(p) && !DATE_LOCALE.test(keyName(anc[i - 1] ?? {})))) word = true; c = p; continue
      case 'LogicalExpression': if (p.right === c && p.operator !== '&&') word = true; c = p; continue
      case 'SpreadElement': case 'SequenceExpression': case 'ChainExpression': c = p; continue
      case 'AssignmentExpression': case 'AssignmentPattern': if (p.right !== c) return null; soft = true; break
      case 'VariableDeclarator': case 'ReturnStatement': case 'ArrowFunctionExpression': soft = true; break
      case 'TemplateLiteral': soft = true; break
      case 'Property': {
        if (p.value !== c) return null
        const k = keyName(p)
        if (DENY_KEYS.has(k) || /^(data-|_|logLevel$|minimumLogLevel$)/.test(k)) return null
        const obj = anc[i - 1], call = anc[i - 2]
        if (call?.type === 'CallExpression' && DENY_CALLS.has(calleeName(call))) return null
        // 埋点登记表：{ label, screen, route_pattern }，只发给 Capy 做统计。
        if (obj?.properties?.some((x: Node) => keyName(x) === 'route_pattern')) return null
        // 筛选标签：{ property: `Creator`, operator, value: `Me` }。
        if (k === 'value' && isCap(c) && obj?.properties?.some((x: Node) => keyName(x) === 'operator')) return { tier: 'ui', prop: 'inner' }
        // 用量图表：{ by: `by model`, item: `Model` }，item 是表头。
        if (k === 'item' && obj?.properties?.some((x: Node) => keyName(x) === 'by')) return { tier: 'ui', prop: k }
        if (UI_KEYS.has(k)) return { tier: 'ui', prop: k }
        return { tier: 'sentence', prop: k, word: word || isLabelMap(obj) || (c.type === 'ConditionalExpression' && allCap(c)) }
      }
      case 'CallExpression': case 'NewExpression': {
        if (p.callee === c || p.callee.type === 'Super') return null
        const name = calleeName(p)
        if (DENY_CALLS.has(name)) return null
        if (p.type === 'NewExpression' && /^(Error|TypeError|RangeError|RegExp|URL|Set|Map|Worker|DOMException|Blob|SyntaxError)$/.test(name)) return null
        // 侧边栏分组标题：{ content: heading(`Threads`, …) } 和 heading(…, …, `px-2`)。只用于显示。
        if (c === p.arguments[0] && allCap(c) && ((anc[i - 1]?.type === 'Property' && keyName(anc[i - 1]) === 'content') || litOf(p.arguments[2]) === 'px-2')) return { tier: 'ui', prop: 'inner' }
        // { title: pageTitle('Settings') }：页面标题，也是标签页的名字。
        if (p.arguments.length === 1 && anc[i - 1]?.type === 'Property' && keyName(anc[i - 1]) === 'title') return { tier: 'ui', prop: 'title' }
        return { tier: 'sentence', prop: 'arg', loose: followsVerb(p.arguments) && c !== p.arguments[0], word: word || isVerbPair(p.arguments) || (c.type === 'ConditionalExpression' && allCap(c)) }
      }
      default: return null
    }
    if (soft) return { tier: 'sentence', prop: p.type, word: word || c.type === 'ConditionalExpression' && allCap(c) }
  }
  return null
}

/** 第三方库和协议层的报错，用户看不到，或看到时保留英文更便于排查。 */
const LIB_NOISE = /^(Invalid (index|secret|VITE|scrollback|shortcut override)|Unsupported (response|framed|callout|flag|control)|Expected (a |an |\{|one|string|number|object|array|at |exactly)|Unexpected |Assertion|Effect\.|Schema |Unable to (remove|encode|decode) item|Multipart|The fiber|Failed to (execute|construct|decode|encode|parse)|Cannot (read|set|call|destructure|convert)|Possible EventEmitter|Paper Shaders|React |Minified |Rendered |Hook|Maximum (call|update)|\{0\} (must be|is not a (valid|function)|is not defined|requires exactly))/

/**
 * Capy 会拿这些英文原文做判断（决定状态颜色、按钮、报错分支），翻了会改变行为。
 * 只在纯显示的位置（见 DISPLAY_ONLY）翻译。Capy 升级后用 `=== \`…\`` 和 `startsWith(\`…\`)` 重新核对。
 */
const GUARDED = /^(Connected\b.*|Needs .*|No review needed.*|You attached .*|Capy (Lite|Pro|Max)\b.*|Clipboard write.*|Update needs you|Hooks need approval|Not checked|Other machines|Something went wrong, try again|Device not found|Dock not found|This device is offline|Couldn't connect to the terminal|Capy's response|Capy credits|My workspace|\{0\}'s workspace|Parent|Exclude paths.*|Remote Cache is .*|Vercel (did not answer|issued a login).*|Cloud access token unavailable.*|Captain template not found.*|Could not seed Captain template.*)$/
/** 任何位置都不能翻：颜色名（按名字去另一个文件查色值，翻了对话页打不开）；“You wrote …”（另一个文件按英文前缀和固定长度截取）；导入 MCP 时按英文过滤的提示。 */
const NEVER = /^(You (wrote|picked|added|marked|attached)( .*)?|.* references do not contain values.*|Sapphire Blue|Galaxy Purple|Blushing Pink|Godmode Red|Pelican Orange|Yuzu Yellow|Olive Hay|Grass Green|Envious Emerald)$/
/** Capy 用正则去认界面文字的地方：正则里同时加上中文。 */
export const REGEX_EDITS: [string, string][] = [
  ['/keep awake|wake machine|waking/iu', '/keep awake|wake machine|waking|保持唤醒|唤醒/iu'],
  ['/^(Running|Up on)/u', '/^(Running|Up on|正在运行|运行中|已在)/u'],
]
const DISPLAY_ONLY = new Set(['children', 'aria-label', 'placeholder', 'inner'])

export interface Unit { key: string; tier: Tier; prop: string; node: Node; parts: Node[]; kind: 'string' | 'group'; counted?: boolean; lead: string; tail: string }

const trimKey = (t: string) => {
  const lead = t.match(/^\s*/)![0], tail = t.trim() === '' ? '' : t.match(/\s*$/)![0]
  return { key: t.trim(), lead, tail }
}

/** (n, noun) => `${n} ${noun}${n===1?'':'s'}`：给名词加复数的小函数。返回要去掉的 s 的位置。 */
function pluralizer(f: Node): { at: Node; text: string } | null {
  if (f?.type !== 'ArrowFunctionExpression' || f.params.length < 2 || f.params[1].type !== 'Identifier') return null
  const noun = f.params[1].name, d = f.params[2]
  if (d?.type === 'AssignmentPattern' && d.right.type === 'TemplateLiteral' && d.right.expressions[0]?.name === noun && textOf(d.right) === '{0}s') return { at: d.right, text: noun }
  const b = f.body
  if (f.params.length !== 2 || b.type !== 'TemplateLiteral') return null
  const i = b.expressions.findIndex((e: Node) => e.type === 'Identifier' && e.name === noun), s = b.expressions[i + 1]
  return i >= 0 && s?.type === 'ConditionalExpression' && isPlural(s) && b.quasis[i + 1].value.cooked === '' ? { at: s, text: '``' } : null
}

export function collect(src: string): { units: Unit[]; compared: Set<string>; edits: { at: Node; text: string }[] } {
  const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module' })
  const units: Unit[] = []
  const compared = new Set<string>()
  const anc: Node[] = []
  const grouped = new Set<Node>()
  const counted = new Set<Node>()

  const push = (n: Node, tier: Tier, prop: string, word = false, loose = false) => {
    const { key, lead, tail } = trimKey(textOf(n))
    if (!hasWords(key) || looksCode(key) || (tier === 'sentence' && LIB_NOISE.test(key))) return
    const ok = prop === 'children' || loose ? true
      : tier === 'ui' ? /^["“(]?[A-Z{0-9]/.test(key) || /\s/.test(key)
      : isSentence(key) || (word && /^[A-Z][A-Za-z/-]+$/.test(key))
    if (ok) units.push({ key, tier, prop, node: n, parts: n.expressions ?? [], kind: 'string', lead, tail })
  }

  // 只处理没有导出的，导出的还有别的文件在用。
  const plurals = new Map<string, { at: Node; text: string }>()
  const exported = new Set((ast.body as Node[]).flatMap(n => n.type === 'ExportNamedDeclaration' ? n.specifiers.map((x: Node) => x.local.name) : []))
  for (const st of ast.body as Node[]) if (st.type === 'VariableDeclaration') for (const v of st.declarations) {
    const e = pluralizer(v.init)
    if (e && !exported.has(v.id.name)) plurals.set(v.id.name, e)
  }

  // let t = `Members`; … jsx(Page, { title: t })：先存进变量，再传给界面。
  const held: { fn: Node; name: string; node: Node }[] = []
  const shown = new Map<Node, Map<string, string>>()
  const fnOf = () => anc.findLast(x => /Function/.test(x.type))

  const visit = (n: Node) => {
    if (n.type === 'Property' && !n.computed && n.value.type === 'Identifier' && (UI_KEYS.has(keyName(n)) || keyName(n) === 'children')) {
      const m = shown.get(fnOf()) ?? new Map<string, string>()
      m.set(n.value.name, keyName(n)); shown.set(fnOf(), m)
    }
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && plurals.has(n.callee.name)) for (const a of n.arguments.slice(1)) {
      const t = litOf(a)
      if (t && hasWords(t)) { grouped.add(a); counted.add(a); units.push({ key: t, tier: 'ui', prop: 'inner', node: a, parts: [], kind: 'string', lead: '', tail: '' }) }
    }
    // 同一文件里拿显示文字当对象的键来查表，翻了就查不到。
    if (n.type === 'Property' && !n.computed && n.value.type !== 'FunctionExpression' && /^[A-Z][a-z]/.test(keyName(n))) compared.add(keyName(n))
    if (n.type === 'BinaryExpression' && /^[!=]==?$/.test(n.operator)) for (const s of [n.left, n.right]) if (isStr(s)) compared.add(textOf(s).trim())
    // `${n} ${n===1?`thread`:`threads`}`：数字后面的名词，中文要带量词。
    if (n.type === 'ConditionalExpression' && /^[!=]==?$/.test(n.test.operator ?? '') && n.test.right.value === 1) { counted.add(n.consequent); counted.add(n.alternate) }
    if (n.type === 'SwitchCase' && n.test && isStr(n.test)) compared.add(textOf(n.test).trim())

    // JSX 里 [`共 `, x, ` 个`] 这种拆开的句子，合成一条来翻，译文才能调整语序。
    if (n.type === 'Property' && keyName(n) === 'children' && n.value.type === 'ArrayExpression' && isJsxCall(anc.at(-2))) {
      const els: Node[] = n.value.elements
      const strs = els.filter(e => e && isStr(e) && hasWords(textOf(e)))
      if (els.every(e => e && e.type !== 'SpreadElement') && strs.length >= 1 && els.length > strs.length &&
        (strs.length >= 2 || strs.some(s => /^\s|\s$/.test(textOf(s))))) {
        let i = 0
        const parts: Node[] = []
        const raw = els.map(e => {
          if (e.type === 'Literal' && typeof e.value === 'string') return e.value
          if (e.type === 'TemplateLiteral') return e.quasis.map((q: Node, j: number) => {
            if (j >= e.expressions.length) return q.value.cooked
            parts.push(e.expressions[j]); return q.value.cooked + `{${i++}}`
          }).join('')
          parts.push(e); return `{${i++}}`
        }).join('')
        const { key, lead, tail } = trimKey(raw)
        if (!looksCode(key)) {
          units.push({ key, tier: 'ui', prop: 'children', node: n.value, parts, kind: 'group', lead, tail })
          for (const s of strs) grouped.add(s)
        }
      }
    }
    if (isStr(n) && PHRASES.test(litOf(n) ?? '') && !grouped.has(n)) push(n, 'ui', 'phrase', false, true)
    else if (isStr(n) && !grouped.has(n)) {
      const at = classify(n, anc)
      if (at) push(n, at.tier, at.prop, at.word, at.loose)
      if (at?.prop === 'AssignmentExpression' || at?.prop === 'VariableDeclarator') {
        const to = anc.findLast(x => x.type === at.prop), name = (to.left ?? to.id).name
        if (name && fnOf() && /^[A-Z][a-z]/.test(textOf(n))) held.push({ fn: fnOf(), name, node: n })
      }
    }
    anc.push(n)
    if (n.type === 'TaggedTemplateExpression') visit(n.tag)
    else for (const c of children(n)) visit(c)
    anc.pop()
  }
  visit(ast)
  const taken = new Set(units.map(u => u.node))
  for (const h of held) { const prop = shown.get(h.fn)?.get(h.name); if (prop && !taken.has(h.node)) push(h.node, 'ui', prop) }

  // 句子里 `${on?`on`:`off`}` 这样的小词，跟着外层句子一起翻。
  const known = new Set(units.map(u => u.node))
  const inner = (n: Node, parent: Unit) => {
    if (isPlural(n)) return
    if (n.type === 'ConditionalExpression') { inner(n.consequent, parent); inner(n.alternate, parent) }
    else if (n.type === 'LogicalExpression') inner(n.right, parent)
    else if (isStr(n) && !known.has(n)) {
      const { key, lead, tail } = trimKey(textOf(n))
      if (!hasWords(key) || looksCode(key)) return
      known.add(n)
      const u: Unit = { key, tier: 'ui', prop: 'inner', node: n, parts: n.expressions ?? [], kind: 'string', lead, tail }
      units.push(u)
      u.parts.forEach(x => inner(x, u))
    }
  }
  for (const u of [...units]) if (u.parts.length) u.parts.forEach(x => inner(x, u))
  for (const u of units) if (counted.has(u.node)) u.counted = true
  return {
    compared, edits: [...plurals.values()],
    units: units.filter(u => !NEVER.test(u.key) && !(GUARDED.test(u.key) && !DISPLAY_ONLY.has(u.prop)) && !(compared.has(u.key) && (u.tier === 'sentence' || SOFT_KEYS.has(u.prop)))),
  }
}

export interface Problem { key: string; zh: string; why: string }

/** 译文里 {n} 的使用是否合法；合法返回 null。 */
export function placeholderProblem(u: Pick<Unit, 'parts'>, zh: string): string | null {
  const used = [...zh.matchAll(/\{(\d+)\}/g)].map(m => +m[1]!)
  if (used.some(i => i >= u.parts.length)) return '用了不存在的占位符'
  if (new Set(used).size !== used.length) return '占位符重复'
  const lost = u.parts.map((_, i) => i).filter(i => !used.includes(i) && !isPlural(u.parts[i]))
  return lost.length ? `缺少占位符 ${lost.map(i => `{${i}}`).join(' ')}` : null
}

const esc = (t: string) => t.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${')

export function translate(src: string, dict: Map<string, string>): { code: string; done: number; missing: Unit[]; problems: Problem[] } {
  const { units, edits } = collect(src)
  const s = new MagicString(src)
  for (const e of edits) s.overwrite(e.at.start, e.at.end, e.text)
  for (const [from, to] of REGEX_EDITS) for (let i = src.indexOf(from); i >= 0; i = src.indexOf(from, i + 1)) s.overwrite(i, i + from.length, to)
  const missing: Unit[] = []
  const problems: Problem[] = []
  let done = 0
  // 由内到外，外层重建时能带上内层已替换的内容。
  for (const u of units.sort((a, b) => (a.node.end - a.node.start) - (b.node.end - b.node.start))) {
    const zh = (u.counted ? dict.get(`${u.key}#n`) : undefined) ?? dict.get(u.key)
    if (zh === undefined) { missing.push(u); continue }
    if (zh === '' || zh === u.key) continue
    const why = placeholderProblem(u, zh)
    if (why) { problems.push({ key: u.key, zh, why }); continue }
    const segs = (u.lead + zh + u.tail).split(/\{(\d+)\}/)
    const part = (i: string) => { const p = u.parts[+i]; return s.slice(p.start, p.end) }
    const out = u.kind === 'group'
      ? '[' + segs.map((x, i) => i % 2 ? part(x) : x && '`' + esc(x) + '`').filter(Boolean).join(',') + ']'
      : '`' + segs.map((x, i) => i % 2 ? '${' + part(x) + '}' : esc(x)).join('') + '`'
    s.overwrite(u.node.start, u.node.end, out)
    done++
  }
  return { code: s.toString(), done, missing, problems }
}
