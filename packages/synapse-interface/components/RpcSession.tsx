import { useEffect, useRef } from 'react'

type Turnstile = {
  render: (
    target: HTMLElement,
    options: {
      sitekey: string
      action: string
      appearance: 'interaction-only'
      retry: 'never'
      callback: (token: string) => void
      'error-callback': () => boolean
    }
  ) => string
  remove: (id: string) => void
}

const loadTurnstile = async () => {
  const browser = window as Window & { turnstile?: Turnstile }
  if (!browser.turnstile) {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script')
      script.src =
        'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      script.async = true
      script.onload = () => resolve()
      script.onerror = () => {
        script.remove()
        reject(new Error('Verification script unavailable'))
      }
      document.head.appendChild(script)
    })
  }
  return browser.turnstile
}

const endpoint = '/api/rpc-session'
const minute = 60_000

// Verification runs alongside the app. The wallet and SDK can use their
// fallback RPCs during startup or when a browser blocks Turnstile.
export const RpcSession = () => {
  const container = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let timer: number
    let due: number
    let removeWidget: (() => void) | undefined

    const schedule = (delay: number) => {
      if (signal.aborted) return
      window.clearTimeout(timer)
      due = Date.now() + delay
      timer = window.setTimeout(check, delay)
    }

    const redeem = async (token: string) => {
      if (signal.aborted) return
      removeWidget?.()
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
          signal,
        })
        schedule(response.status === 204 ? 20 * minute : minute)
      } catch {
        schedule(minute)
      }
    }

    const check = async () => {
      if (signal.aborted || document.hidden || Date.now() < due) return
      due = Infinity
      try {
        const response = await fetch(endpoint, { cache: 'no-store', signal })
        // A preexisting cookie may have only ten minutes left. A new one
        // lasts thirty minutes, so refresh it twenty minutes after redemption.
        if (response.status === 204) return schedule(10 * minute)
        if (response.status !== 200) return schedule(minute)
        const { sitekey } = await response.json()
        if (!sitekey || signal.aborted) return schedule(minute)

        const api = await loadTurnstile()
        if (!api || !container.current || signal.aborted)
          return schedule(minute)
        const id = api.render(container.current, {
          sitekey,
          action: 'synapse_rpc',
          appearance: 'interaction-only',
          retry: 'never',
          callback: redeem,
          'error-callback': () => {
            removeWidget?.()
            schedule(minute)
            return true
          },
        })
        removeWidget = () => {
          removeWidget = undefined
          api.remove(id)
        }
      } catch {
        schedule(minute)
      }
    }

    // Defer the initial request so React's Strict Mode setup/cleanup cycle
    // never starts two challenges. Check overdue sessions on return to a tab.
    schedule(0)
    document.addEventListener('visibilitychange', check)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
      removeWidget?.()
    }
  }, [])

  return <div ref={container} className="fixed bottom-2 right-2 z-50" />
}
