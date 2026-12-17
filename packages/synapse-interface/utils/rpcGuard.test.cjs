const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const origin = 'https://synapse.hypercall.xyz'
const cookie = '__Host-synapse-rpc=signed-session'
const rpcBody = '{"jsonrpc":"2.0", "method":"eth_chainId", "params":[], "id":1}'

const request = (route, body, extraHeaders = {}) =>
  new Request(origin + route, {
    method: body == null ? 'GET' : 'POST',
    headers: {
      origin,
      referer: origin + '/?private=omit',
      'content-encoding': 'identity',
      'content-type': 'application/json',
      'cf-connecting-ip': '192.0.2.10',
      'x-synapse-client-ip': 'not-the-edge',
      cookie: `unrelated=a; ${cookie}; another=b`,
      authorization: 'unused',
      'x-admin-bypass': 'wrong',
      ...extraHeaders,
    },
    body,
    duplex: 'half',
  })

// Load the actual edge handlers with stand-ins for the two outgoing transports.
const setup = (guard, upstream = new Response('{"result":"0x1"}')) => {
  const sent = []
  const env = {
    GOLDSKY_RPC_SECRET: 'provider',
    ADMIN_RPC_BYPASS: 'operator',
    SYNAPSE_RPC_GUARD: guard && { fetch: guard },
  }
  const modules = {
    '@cloudflare/next-on-pages': { getRequestContext: () => ({ env }) },
  }
  const load = (filename) => {
    const source = fs.readFileSync(path.join(__dirname, filename), 'utf8')
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
    })
    const exports = {}
    vm.runInNewContext(outputText, {
      exports,
      require: (id) => modules[id],
      URL,
      Request,
      Response,
      Headers,
      Uint8Array,
      TextDecoder,
      fetch: async (...args) => {
        sent.push(new Request(...args))
        return upstream
      },
    })
    return exports
  }
  modules['@/utils/rpcGuard'] = load('rpcGuard.ts')
  return {
    rpc: load('../pages/api/rpc/[chainId].ts').default,
    session: load('../pages/api/rpc-session.ts').default,
    sent,
  }
}

test('only the guard sees the session, and only Goldsky gets provider credentials', async () => {
  let checked
  const { rpc, sent } = setup(async (req) => {
    checked = req
    return new Response(null, { status: 204 })
  })
  const response = await rpc(request('/api/rpc/1?extra=unused', rpcBody))
  assert.equal(response.status, 200)
  assert.equal(checked.url, origin + '/api/rpc/1')
  assert.equal(await checked.text(), rpcBody)
  assert.equal(checked.headers.get('x-synapse-client-ip'), '192.0.2.10')
  assert.equal(checked.headers.get('cookie'), cookie)
  assert.equal(checked.headers.get('origin'), origin)
  assert.equal(checked.headers.get('content-encoding'), 'identity')
  assert.equal(checked.headers.has('referer'), false)
  for (const name of [
    'authorization',
    'x-admin-bypass',
    'x-erpc-secret-token',
  ]) {
    assert.equal(checked.headers.has(name), false)
  }
  assert.equal(sent.length, 1)
  assert.equal(sent[0].url, 'https://edge.goldsky.com/standard/evm/1')
  assert.equal(sent[0].redirect, 'manual')
  assert.deepEqual(await sent[0].json(), JSON.parse(rpcBody))
  assert.equal(sent[0].headers.get('x-erpc-secret-token'), 'provider')
  assert.equal(sent[0].headers.has('cookie'), false)
  assert.equal(sent[0].headers.has('authorization'), false)
})

test('reject provider redirects without forwarding credentials to a new destination', async () => {
  const { rpc, sent } = setup(
    () => new Response(null, { status: 204 }),
    Response.redirect('https://other.example/', 307)
  )
  const response = await rpc(request('/api/rpc/1', rpcBody))
  assert.equal(response.status, 502)
  assert.equal(response.headers.has('location'), false)
  assert.equal(sent.length, 1)
})

test('fail closed for missing, failed, or unexpected guard replies and forward denials', async () => {
  for (const [guard, expected] of [
    [undefined, 503],
    [() => Promise.reject(new Error('offline')), 503],
    [() => new Response('unexpected success'), 503],
    [() => new Response('denied', { status: 403 }), 403],
    [
      () =>
        new Response(null, { status: 429, headers: { 'Retry-After': '10' } }),
      429,
    ],
  ]) {
    const { rpc, sent } = setup(guard)
    const response = await rpc(request('/api/rpc/1', rpcBody))
    assert.equal(response.status, expected)
    if (expected === 429)
      assert.equal(response.headers.get('retry-after'), '10')
    assert.equal(sent.length, 0)
  }
})

test('stream and content length limits apply before the guard and provider', async () => {
  const { rpc, session, sent } = setup(
    () => new Response(null, { status: 204 })
  )
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(256 * 1024))
      controller.enqueue(new Uint8Array(1))
      controller.close()
    },
  })
  const unsafe = request('/api/rpc/1', stream, { 'content-length': '100' })
  assert.equal((await rpc(unsafe)).status, 413)
  const declared = request('/api/rpc/1', rpcBody, {
    'content-length': '262145',
  })
  assert.equal((await rpc(declared)).status, 413)
  assert.equal(
    (await session(request('/api/rpc-session', 'x'.repeat(4097)))).status,
    413
  )
  assert.equal(sent.length, 0)
})

test('a configured admin can skip the guard but cannot send it to the upstream', async () => {
  const { rpc, sent } = setup()
  const response = await rpc(
    request('/api/rpc/1', rpcBody, { 'x-admin-bypass': 'operator' })
  )
  assert.equal(response.status, 200)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].headers.has('x-admin-bypass'), false)
})

test('session GET and POST preserve the host-only cookie and never contact Goldsky', async () => {
  const setCookie = cookie + '; Path=/; Secure; HttpOnly; SameSite=Strict'
  const { session, sent } = setup(async (req) => {
    assert.equal(req.url, origin + '/api/rpc-session')
    if (req.method === 'GET') return Response.json({ sitekey: 'public' })
    assert.deepEqual(await req.json(), { token: 'proof' })
    return new Response(null, {
      status: 204,
      headers: { 'Set-Cookie': setCookie, 'Cache-Control': 'no-store' },
    })
  })
  const challenge = await session(request('/api/rpc-session'))
  assert.deepEqual(await challenge.json(), { sitekey: 'public' })
  const result = await session(request('/api/rpc-session', '{"token":"proof"}'))
  assert.equal(result.status, 204)
  assert.equal(result.headers.get('set-cookie'), setCookie)
  assert.equal(result.headers.get('cache-control'), 'no-store')
  assert.equal(sent.length, 0)
})
