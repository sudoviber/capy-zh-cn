import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { connect } from '../src/launch.ts'

const tick = () => new Promise(r => setImmediate(r))
function setup(files: Record<string, string>) {
  const w = new PassThrough(), r = new PassThrough(), sent: any[] = []
  w.setEncoding('utf8'); w.on('data', (d: string) => d.split('\0').filter(Boolean).forEach(x => sent.push(JSON.parse(x))))
  const link = connect(w, r, new Map(Object.entries(files)))
  return { link, sent, r, event: (m: object) => r.write(`${JSON.stringify(m)}\0`) }
}

test('页面先设好拦截再继续，不等回复', async () => {
  const { sent, event } = setup({})
  event({ method: 'Target.attachedToTarget', params: { sessionId: 'S', targetInfo: { type: 'page' } } }); await tick(); await tick()
  assert.deepEqual(sent.map(m => m.method), ['Target.setAutoAttach', 'Fetch.enable', 'Runtime.runIfWaitingForDebugger'])
  assert.equal(sent[1].sessionId, 'S')
})
test('只换有译文的界面文件，其余原样放行', async () => {
  const { sent, link, event } = setup({ 'assets/a.js': 'f("设置")' })
  for (const [requestId, url] of [['1', 'capy://app/assets/a.js'], ['2', 'capy://app/assets/b.js'], ['3', 'https://example.com/assets/a.js']]) event({ method: 'Fetch.requestPaused', sessionId: 'S', params: { requestId, request: { url } } })
  await tick(); await tick()
  assert.deepEqual(sent.slice(1).map(m => [m.params.requestId, m.method]), [['1', 'Fetch.fulfillRequest'], ['2', 'Fetch.continueRequest'], ['3', 'Fetch.continueRequest']])
  assert.equal(Buffer.from(sent[1].params.body, 'base64').toString(), 'f("设置")')
  assert.deepEqual([...link.served], ['assets/a.js'])
})
test('消息被切断在汉字中间也能拼回来', async () => {
  const { link, sent, r } = setup({})
  const p = link.send('X'); await tick()
  const b = Buffer.from(`${JSON.stringify({ id: sent.at(-1).id, result: { t: '设置' } })}\0`), cut = b.indexOf(Buffer.from('设')) + 1
  r.write(b.subarray(0, cut)); await tick(); r.write(b.subarray(cut))
  assert.equal((await p).result.t, '设置')
})
