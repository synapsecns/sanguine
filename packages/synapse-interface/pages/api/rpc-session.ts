// @ts-ignore - Next's node resolution does not read the package's ESM exports.
import { getRequestContext } from '@cloudflare/next-on-pages'

import { handleRpcSession } from '@/utils/rpcGuard'

export const config = { runtime: 'edge' }

const handler = (req: Request) => handleRpcSession(req, getRequestContext().env)

export default handler
