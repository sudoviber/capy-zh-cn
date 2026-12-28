import assert from 'node:assert/strict'
import { test } from 'node:test'
import { collect, translate } from '../src/scan.ts'

const run = (src: string, d: Record<string, string>) => translate(src, new Map(Object.entries(d)))
const keys = (src: string) => collect(src).units.map(u => u.key)

test('替换界面属性，不碰内部状态值', () => {
  const src = 'const a={label:`Open`,kind:`Open`,value:x===`Open`?1:2,"data-x":`Open`,searchTerms:[`Open`]}'
  assert.equal(run(src, { Open: '打开' }).code, src.replace('label:`Open`', 'label:`打开`'))
})
test('变量可以调整顺序，复数后缀可以省略', () => {
  const src = 'f({title:`Move ${a} thread${n===1?``:`s`} to ${b}`})'
  assert.equal(run(src, { 'Move {0} thread{1} to {2}': '把 {0} 个对话移到 {2}' }).code, 'f({title:`把 ${a} 个对话移到 ${b}`})')
})
test('缺少真正的变量时报错，保留原文', () => {
  const src = 'f({title:`Hi ${a}`})'
  const r = run(src, { 'Hi {0}': '你好' })
  assert.equal(r.code, src)
  assert.equal(r.problems.length, 1)
})
test('拆开的 JSX 句子合成一条翻译', () => {
  const src = '(0,$.jsxs)(`p`,{children:[`Used `,n,` of `,(0,$.jsx)(`b`,{children:m})]})'
  assert.equal(run(src, { 'Used {0} of {1}': '共 {1}，已用 {0}' }).code,
    '(0,$.jsxs)(`p`,{children:[`共 `,(0,$.jsx)(`b`,{children:m}),`，已用 `,n]})')
})
test('句子里的条件小词和嵌套译文一起生效', () => {
  const src = 'f({title:`Sync is ${v?`on`:`off`} for ${w}`})'
  assert.equal(run(src, { 'Sync is {0} for {1}': '{1} 的同步{0}', on: '已开启', off: '已关闭' }).code,
    'f({title:`${w} 的同步${v?`已开启`:`已关闭`}`})')
})
test('参与比较的句子、AI 工具说明和开发者报错不提取', () => {
  assert.deepEqual(keys('let t=`Not found here`;if(e===`Not found here`)g()'), [])
  assert.deepEqual(keys('s.annotate({description:`Search the web now`})'), [])
  assert.deepEqual(keys('throw new Error(`Something broke here`)'), [])
  assert.deepEqual(keys('class A extends Error{constructor(e){super(`Invalid document: ${e}`)}}'), [])
})
test('译文里的反引号和 ${ 会转义', () => {
  assert.equal(run('f({title:`Run it now`})', { 'Run it now': '运行 `a` ${b}' }).code, 'f({title:`运行 \\`a\\` \\${b}`})')
})
test('Capy 用来做判断的状态文案只在纯显示位置翻译', () => {
  const src = 'const st=()=>`Update needs you`;(0,$.jsx)(`b`,{children:`Update needs you`})'
  assert.equal(run(src, { 'Update needs you': '更新需要你处理' }).code, src.replace('children:`Update needs you`', 'children:`更新需要你处理`'))
})
test('数字后面的名词用带量词的译文', () => {
  const src = 'f({title:`${n} ${n===1?`thread`:`threads`} left`,label:`Open ${v?`thread`:`project`}`})'
  assert.equal(run(src, { '{0} {1} left': '还剩 {0} {1}', 'Open {0}': '打开{0}', thread: '对话', 'thread#n': '个对话', 'threads#n': '个对话', project: '项目' }).code,
    'f({title:`还剩 ${n} ${n===1?`个对话`:`个对话`}`,label:`打开${v?`对话`:`项目`}`})')
})
test('标签表、条件文案和动词对里的单个词会翻，按键表不会', () => {
  assert.deepEqual(keys('const m={done:`Done`,todo:`Todo`}'), ['Done', 'Todo'])
  assert.deepEqual(keys('const m={enter:`Return`,ctrl:`Control`}'), [])
  assert.deepEqual(keys('const m={id:`Abc`,n:3}'), [])
  assert.deepEqual(keys('let a=v?`Show`:`Hide`'), ['Show', 'Hide'])
  assert.deepEqual(keys('g(v,`Searching`,`Searched`)'), ['Searching', 'Searched'])
})
test('给名词加复数的小函数：名词翻译并去掉 s', () => {
  const src = 'const q=(e,t)=>`${e} ${t}${e===1?``:`s`}`;f({title:`Read ${q(n,`file`)}`})'
  assert.equal(run(src, { 'Read {0}': '已读取 {0}', 'file#n': '个文件' }).code, 'const q=(e,t)=>`${e} ${t}${``}`;f({title:`已读取 ${q(n,`个文件`)}`})')
})
test('颜色名和同文件里用作对象键的文案不翻', () => {
  assert.deepEqual(keys('const a=[{label:`Sapphire Blue`,value:1}]'), [])
  assert.deepEqual(keys('const m={Idle:1};let s=v?`Idle`:`Running`'), ['Running'])
})
test('另一个文件按英文前缀截取的标签不翻', () => {
  assert.deepEqual(keys('const c=`You wrote `;f({label:`You picked ${e.label}`,title:`Pick one`})'), ['Pick one'])
})
test('识别界面文字的正则同时认中文', () => {
  assert.match(run('const x=e=>/keep awake|wake machine|waking/iu.test(e.label)', {}).code, /保持唤醒/)
})
test('日期库的语言表不翻', () => {
  const days = '[`Sunday`,`Monday`,`Tuesday`,`Wednesday`,`Thursday`,`Friday`,`Saturday`]'
  assert.deepEqual(keys(`const l={days:${days},label:\`Date\`}`), ['Date'])
  assert.equal(keys(`const l=${days}`).length, 7)
})
test('库的内部字段不翻', () => {
  assert.deepEqual(keys('const a={_id:`Duration`,_tag:`Error`,label:`Date`};const b={logLevel:`Info`,minimumLogLevel:`Info`}'), ['Date'])
})
test('页面标题要翻', () => {
  assert.deepEqual(keys('const h={meta:[{title:q(`Settings`)}]};g(`Settings`)'), ['Settings'])
})
test('先存进变量再传给界面的标题要翻，只在函数内部比较的不管', () => {
  assert.deepEqual(keys('function f(){let t=`Members`,k=`Active`;g(k);return jsx(P,{title:t})}'), ['Members'])
})
test('成对的选项要翻，键盘按键名不翻', () => {
  assert.deepEqual(keys('const a=[[`threads`,`Threads`],[`home`,`Home`]]'), ['Threads'])
})
