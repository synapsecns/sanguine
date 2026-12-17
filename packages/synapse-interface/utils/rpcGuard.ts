type RpcBindings = {
  SYNAPSE_RPC_GUARD?: { fetch: (request: Request) => Promise<Response> }
  ADMIN_RPC_BYPASS?: string
  GOLDSKY_RPC_SECRET?: string
}

// Content-Length is only a hint. Bound streamed requests before making a copy
// for the service binding and keep the original bytes for the provider.
const readBoundedBody = async (req: Request, limit: number) => {
  if (Number(req.headers.get('content-length')) > limit) return null
  if (!req.body) return new Uint8Array()

  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      void reader.cancel().catch(() => undefined)
      return null
    }
    chunks.push(value)
  }

  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

const guardUnavailable = () =>
  new Response('RPC verification unavailable', {
    status: 503,
    headers: { 'Cache-Control': 'no-store' },
  })

const callRpcGuard = async (
  guard: RpcBindings['SYNAPSE_RPC_GUARD'],
  req: Request,
  body?: Uint8Array
): Promise<Response> => {
  if (!guard) return guardUnavailable()

  // Forward only the verification inputs. Service subrequests may rewrite
  // CF-Connecting-IP, so copy its trusted ingress value into a fresh header.
  const headers = new Headers()
  for (const name of [
    'origin',
    'user-agent',
    'content-type',
    'content-encoding',
  ]) {
    const value = req.headers.get(name)
    if (value) headers.set(name, value)
  }
  headers.set('X-Synapse-Client-IP', req.headers.get('CF-Connecting-IP') || '')
  const cookie = req.headers
    .get('cookie')
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('__Host-synapse-rpc='))
  if (cookie) headers.set('cookie', cookie)

  const url = new URL(req.url)
  url.search = ''
  try {
    return await guard.fetch(
      new Request(url, {
        method: req.method,
        headers,
        body,
        redirect: 'manual',
      })
    )
  } catch {
    // Both client providers have public fallback transports.
    return guardUnavailable()
  }
}

export const handleRpcSession = async (req: Request, env: RpcBindings) => {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 })
  }

  const body =
    req.method === 'POST' ? await readBoundedBody(req, 4096) : undefined
  if (body === null) return new Response('Payload too large', { status: 413 })

  // Pass through Set-Cookie, Retry-After and the guard's cache policy intact.
  return callRpcGuard(env.SYNAPSE_RPC_GUARD, req, body)
}

export const handleRpc = async (
  req: Request,
  env: RpcBindings,
  send: typeof fetch = fetch
) => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 })
  }

  const chainId = new URL(req.url).pathname.split('/').pop()
  if (!chainId || !/^\d+$/.test(chainId)) {
    return new Response('Invalid chainId', { status: 400 })
  }

  const admin =
    env.ADMIN_RPC_BYPASS &&
    req.headers.get('x-admin-bypass') === env.ADMIN_RPC_BYPASS

  const bytes = await readBoundedBody(req, 256 * 1024)
  if (!bytes) return new Response('Payload too large', { status: 413 })

  let body: BodyInit = bytes
  if (!admin) {
    const decision = await callRpcGuard(env.SYNAPSE_RPC_GUARD, req, bytes)
    if (decision.status !== 204) {
      return decision.status >= 400 ? decision : guardUnavailable()
    }

    // Send only the JSON value the guard inspected, so a provider cannot
    // interpret e.g. duplicate method fields differently from the guard.
    try {
      body = JSON.stringify(JSON.parse(new TextDecoder().decode(bytes)))
    } catch {
      return new Response('Invalid JSON', { status: 400 })
    }
  }

  const secret = env.GOLDSKY_RPC_SECRET
  if (!secret) {
    return new Response('RPC proxy not configured', { status: 500 })
  }

  const resp = await send(`https://edge.goldsky.com/standard/evm/${chainId}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-ERPC-Secret-Token': secret,
    },
    body,
    // Never send provider credentials to a redirect target.
    redirect: 'manual',
  })
  if (resp.status >= 300 && resp.status < 400) {
    return new Response('RPC provider unavailable', { status: 502 })
  }

  return new Response(resp.body, {
    status: resp.status,
    headers: { 'Content-Type': 'application/json' },
  })
}
