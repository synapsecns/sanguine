import {
  callRpcGuard,
  guardUnavailable,
  readBoundedBody,
  rpcBindings,
} from '@/utils/rpcGuard'

export const config = { runtime: 'edge' }

const handler = async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 })
  }

  const chainId = new URL(req.url).pathname.split('/').pop()
  if (!chainId || !/^\d+$/.test(chainId)) {
    return new Response('Invalid chainId', { status: 400 })
  }

  const env = rpcBindings()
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

  const resp = await fetch(`https://edge.goldsky.com/standard/evm/${chainId}`, {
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

export default handler
