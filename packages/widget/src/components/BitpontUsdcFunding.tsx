import { ZeroAddress } from 'ethers'

import { useBridgeQuoteState } from '@/state/slices/bridgeQuote/hooks'
import { useWalletState } from '@/state/slices/wallet/hooks'
import { parseBigIntValue } from '@/utils/parseBigIntValue'

// Pin both the network and native USDC contract. Some widget assets share
// a symbol with a different token (for example, bridged USDC on Polygon).
const nativeUsdc: Record<number, { name: string; address: string }> = {
  1: {
    name: 'Ethereum',
    address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  },
  42161: {
    name: 'Arbitrum',
    address: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
  },
  8453: { name: 'Base', address: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913' },
  10: {
    name: 'Optimism',
    address: '0x0b2c639c533813f4aa9d7837caf62653d097ff85',
  },
}

export const BitpontUsdcFunding = ({
  chainId,
  tokenAddress,
  onRefresh,
}: {
  chainId: number
  tokenAddress?: string
  onRefresh?: () => void
}) => {
  const { balances } = useWalletState()
  const { bridgeQuote } = useBridgeQuoteState()
  const network = nativeUsdc[chainId]
  if (!network || tokenAddress?.toLowerCase() !== network.address) return null

  // The ETH used to pay the quoted native fee cannot also fund the swap.
  const nativeBalance = parseBigIntValue(
    balances?.find(
      (entry) => entry?.token?.addresses?.[chainId] === ZeroAddress
    )?.balance
  )
  const canSwap =
    nativeBalance !== null && nativeBalance > bridgeQuote.nativeFee
  const slug = network.name.toLowerCase()
  return (
    <details className="text-sm">
      <summary className="cursor-pointer">
        Need USDC on {network.name}? Review options on Bitpont
      </summary>
      <p>
        External service. Fees may apply. Receive USDC in your own wallet and
        keep ETH for gas and the bridge fee. Return here to refresh your balance
        and review a new bridge quote.
      </p>
      <div className="flex flex-col gap-1">
        {canSwap && (
          <a
            className="underline"
            href={`https://www.bitpont.com/swap/${slug}/eth/usdc/`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Swap ETH for USDC on {network.name} ↗
          </a>
        )}
        <a
          className="underline"
          href={`https://www.bitpont.com/bridge/solana/usdc/${slug}/usdc/`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Bridge USDC from Solana to {network.name} ↗
        </a>
        <a
          className="underline"
          href={`https://www.bitpont.com/bridge/evm-56/usdc/${slug}/usdc/`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Bridge Binance-Peg USDC from BNB Smart Chain to {network.name} ↗
        </a>
        {onRefresh && (
          <button type="button" className="underline" onClick={onRefresh}>
            Refresh balance and quote
          </button>
        )}
      </div>
    </details>
  )
}
