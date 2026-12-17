import { callRpcGuard, readBoundedBody, rpcBindings } from '@/utils/rpcGuard'

export const config = { runtime: 'edge' }

const handler = async (req: Request) => {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 })
  }

  const body =
    req.method === 'POST' ? await readBoundedBody(req, 4096) : undefined
  if (body === null) return new Response('Payload too large', { status: 413 })

  // Pass through Set-Cookie, Retry-After and the guard's cache policy intact.
  return callRpcGuard(rpcBindings().SYNAPSE_RPC_GUARD, req, body)
}

export default handler
