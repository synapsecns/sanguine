import { useContext, useMemo } from 'react'
import { ZeroAddress } from 'ethers'
import { Web3Context } from 'providers/Web3Provider'

import { useBridgeState } from '@/state/slices/bridge/hooks'
import { useBridgeQuoteState } from '@/state/slices/bridgeQuote/hooks'
import { checkExists } from '@/utils/checkExists'
import { useCurrentTokenBalance } from '@/hooks/useCurrentTokenBalance'
import { stringToBigInt } from '@/utils/stringToBigInt'
import { isOnlyZeroes } from '@/utils/isOnlyZeroes'
import { useWalletState } from '@/state/slices/wallet/hooks'

export const useValidations = (): {
  hasValidSelections: boolean
  hasEnoughBalance: boolean
  isInputValid: boolean
  isApproved: boolean | undefined
  onSelectedChain: boolean
} => {
  const {
    debouncedInputAmount,
    originChainId,
    originToken,
    destinationChainId,
    destinationToken,
  } = useBridgeState()

  const { allowance, allowanceRequest } = useWalletState()
  const { bridgeQuote } = useBridgeQuoteState()

  const currentTokenBalance = useCurrentTokenBalance()

  const web3Context = useContext(Web3Context)
  const { networkId, connectedAddress } = web3Context.web3Provider

  const hasValidSelections: boolean = useMemo(() => {
    return Boolean(
      originChainId && originToken && destinationChainId && destinationToken
    )
  }, [originChainId, originToken, destinationChainId, destinationToken])

  const hasEnoughBalance: boolean = useMemo(() => {
    if (
      !checkExists(debouncedInputAmount) ||
      !checkExists(currentTokenBalance.rawBalance)
    ) {
      return false
    } else {
      const formattedInput = stringToBigInt(
        debouncedInputAmount,
        currentTokenBalance.decimals
      )
      return Boolean(BigInt(currentTokenBalance.rawBalance) >= formattedInput)
    }
  }, [currentTokenBalance, debouncedInputAmount])

  const isInputValid: boolean = useMemo(() => {
    if (debouncedInputAmount === '') return false
    if (isOnlyZeroes(debouncedInputAmount)) return false
    return true
  }, [debouncedInputAmount])

  const onSelectedChain: boolean = useMemo(() => {
    return networkId === originChainId
  }, [originChainId, networkId])

  const tokenAddress = originToken?.addresses[originChainId]
  const decimals = originToken?.decimals[originChainId]
  const spenderAddress = bridgeQuote?.routerAddress
  const isApproved = useMemo(() => {
    if (tokenAddress === ZeroAddress) return true

    // The selection can change before the effect starts the next read.
    // Unknown allowance must enable neither Send nor Approve.
    if (
      !connectedAddress ||
      !tokenAddress ||
      !spenderAddress ||
      !allowanceRequest ||
      allowanceRequest.ownerAddress?.toLowerCase() !==
        connectedAddress.toLowerCase() ||
      allowanceRequest.chainId !== originChainId ||
      allowanceRequest.tokenAddress?.toLowerCase() !==
        tokenAddress.toLowerCase() ||
      allowanceRequest.spenderAddress?.toLowerCase() !==
        spenderAddress.toLowerCase() ||
      !checkExists(allowance)
    )
      return undefined

    const amount = stringToBigInt(debouncedInputAmount, decimals)
    if (!amount || amount < 0n) return undefined
    return amount <= stringToBigInt(allowance, decimals)
  }, [
    allowance,
    allowanceRequest,
    connectedAddress,
    debouncedInputAmount,
    decimals,
    originChainId,
    spenderAddress,
    tokenAddress,
  ])

  return {
    hasValidSelections,
    hasEnoughBalance,
    isInputValid,
    isApproved,
    onSelectedChain,
  }
}
