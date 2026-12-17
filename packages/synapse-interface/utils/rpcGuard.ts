// @ts-ignore - Next's node resolution does not read the package's ESM exports.
import { getRequestContext } from '@cloudflare/next-on-pages'

type RpcBindings = {
  SYNAPSE_RPC_GUARD?: { fetch: (request: Request) => Promise<Response> }
  ADMIN_RPC_BYPASS?: string
  GOLDSKY_RPC_SECRET?: string
}

export const rpcBindings = (): RpcBindings => getRequestContext().env

// Content-Length is only a hint. Bound streamed requests before making a copy
// for the service binding and keep the original bytes for the provider.
export const readBoundedBody = async (req: Request, limit: number) => {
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

export const guardUnavailable = () =>
  new Response('RPC verification unavailable', {
    status: 503,
    headers: { 'Cache-Control': 'no-store' },
  })

export const callRpcGuard = async (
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
    'referer',
    'user-agent',
    'sec-fetch-site',
    'content-type',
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
