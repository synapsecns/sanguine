import { fireEvent, render, screen } from '@testing-library/react'

import { BridgeButton } from '@/components/BridgeButton'
import { useNativeFeeValidation } from '@/hooks/useNativeFeeValidation'
import { useValidations } from '@/hooks/useValidations'
import { useBridgeQuoteState } from '@/state/slices/bridgeQuote/hooks'
import { useWalletState } from '@/state/slices/wallet/hooks'
import { useBridgeState } from '@/state/slices/bridge/hooks'
import { Web3Context } from '@/providers/Web3Provider'

jest.mock('@/hooks/useValidations')
jest.mock('@/hooks/useNativeFeeValidation')
jest.mock('@/state/slices/bridge/hooks')
jest.mock('@/state/slices/bridgeQuote/hooks')
jest.mock('@/state/slices/wallet/hooks')
jest.mock('@/utils/actions/switchNetwork', () => ({
  switchNetwork: jest.fn(),
}))
jest.mock('@/constants/chains', () => ({
  CHAINS_BY_ID: {
    1: {
      nativeCurrency: {
        symbol: 'ETH',
      },
    },
  },
}))

const originChain = {
  id: 1,
  name: 'Ethereum',
} as any

const renderBridgeButton = (
  props: Partial<React.ComponentProps<typeof BridgeButton>> = {}
) => {
  return render(
    <Web3Context.Provider
      value={{
        web3Provider: {
          connectedAddress: '0xabc',
          networkId: 1,
          provider: {},
          signer: null,
        },
        setWeb3Provider: jest.fn() as any,
      }}
    >
      <BridgeButton
        originChain={originChain}
        isValidQuote={true}
        handleApprove={jest.fn()}
        handleBridge={jest.fn()}
        isApprovalPending={false}
        isBridgePending={false}
        isBridgePaused={false}
        {...props}
      />
    </Web3Context.Provider>
  )
}

const hoverTooltip = (container: HTMLElement) => {
  const tooltip = container.querySelector('[data-test-id="tool-tip"]')

  expect(tooltip).not.toBeNull()

  fireEvent.mouseEnter(tooltip as HTMLElement)
}

describe('BridgeButton', () => {
  beforeEach(() => {
    ;(useBridgeState as jest.Mock).mockReturnValue({
      originChainId: 1,
    })
    ;(useValidations as jest.Mock).mockReturnValue({
      hasEnoughBalance: true,
      isInputValid: true,
      isApproved: false,
      onSelectedChain: true,
    })
    ;(useNativeFeeValidation as jest.Mock).mockReturnValue({
      hasEnoughNativeBalanceForQuoteFee: true,
      nativeFeeValidationMessage: null,
    })
  })

  afterEach(() => {
    jest.clearAllMocks()
  })

  describe('optional USDC funding', () => {
    const setNativeBalance = (balance: string | bigint, chainId = 8453) => {
      ;(useWalletState as jest.Mock).mockReturnValue({
        balances: [
          {
            token: {
              addresses: {
                [chainId]: '0x0000000000000000000000000000000000000000',
              },
            },
            balance,
          },
        ],
      })
    }

    const selectOrigin = (id: number, address: string) => {
      ;(useBridgeState as jest.Mock).mockReturnValue({
        originChainId: id,
        originToken: { symbol: 'USDC', addresses: { [id]: address } },
      })
    }

    beforeEach(() => {
      ;(useBridgeQuoteState as jest.Mock).mockReturnValue({
        bridgeQuote: { nativeFee: 100n },
      })
      setNativeBalance('200')
      selectOrigin(8453, '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')
      ;(useValidations as jest.Mock).mockReturnValue({
        hasEnoughBalance: false,
        isInputValid: true,
        onSelectedChain: true,
      })
    })

    it('keeps Send disabled and separates external review from approval and bridging', () => {
      const handleApprove = jest.fn()
      const handleBridge = jest.fn()
      const onRefreshFunding = jest.fn()
      renderBridgeButton({
        usdcFundingProvider: 'bitpont',
        handleApprove,
        handleBridge,
        onRefreshFunding,
      })

      expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
      fireEvent.click(screen.getByText(/Need USDC on Base/))
      expect(screen.getByText(/Fees may apply/)).toBeVisible()
      expect(screen.getByText(/keep ETH for gas/)).toBeVisible()
      const refresh = screen.getByRole('button', {
        name: 'Refresh balance and quote',
      })
      expect(refresh).toHaveAttribute('type', 'button')
      expect(onRefreshFunding).not.toHaveBeenCalled()
      fireEvent.click(refresh)
      expect(onRefreshFunding).toHaveBeenCalledTimes(1)
      const links = screen.getAllByRole('link')
      expect(links.map((link) => link.getAttribute('href'))).toEqual([
        'https://www.bitpont.com/swap/base/eth/usdc/',
        'https://www.bitpont.com/bridge/solana/usdc/base/usdc/',
        'https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/',
      ])
      links.forEach((link) => {
        expect(link).toHaveAttribute('target', '_blank')
        expect(link).toHaveAttribute('rel', 'noopener noreferrer')
      })
      expect(handleApprove).not.toHaveBeenCalled()
      expect(handleBridge).not.toHaveBeenCalled()
    })

    it.each(['0', '-1', 'not-an-amount', '99', 100n])(
      'keeps the Solana route but hides a swap without spare ETH (%s)',
      (balance) => {
        setNativeBalance(balance)
        renderBridgeButton({ usdcFundingProvider: 'bitpont' })
        fireEvent.click(screen.getByText(/Need USDC on Base/))
        expect(screen.queryByText(/Swap ETH/)).toBeNull()
        expect(screen.getByText(/Bridge USDC from Solana/)).toBeVisible()
      }
    )

    it('does not spend an ETH balance on another network', () => {
      setNativeBalance('200', 1)
      renderBridgeButton({ usdcFundingProvider: 'bitpont' })
      fireEvent.click(screen.getByText(/Need USDC on Base/))
      expect(screen.queryByText(/Swap ETH/)).toBeNull()
    })

    it('does not advertise funding by default', () => {
      renderBridgeButton()
      expect(screen.queryByText(/Bitpont/)).not.toBeInTheDocument()
    })

    it.each([
      { hasEnoughBalance: true },
      { isInputValid: false },
      { onSelectedChain: false },
    ])('requires a valid shortfall on the connected chain %p', (state) => {
      ;(useValidations as jest.Mock).mockReturnValue({
        hasEnoughBalance: false,
        isInputValid: true,
        onSelectedChain: true,
        ...state,
      })
      renderBridgeButton({ usdcFundingProvider: 'bitpont' })
      expect(screen.queryByText(/Bitpont/)).not.toBeInTheDocument()
    })

    it.each([
      { isValidQuote: false },
      { isBridgePaused: true },
      { isApprovalPending: true },
      { isBridgePending: true },
    ])('suppresses links during %p', (props) => {
      renderBridgeButton({ usdcFundingProvider: 'bitpont', ...props })
      expect(screen.queryByText(/Bitpont/)).not.toBeInTheDocument()
    })

    it.each([
      [8453, '0x0000000000000000000000000000000000000000'],
      [137, '0x2791bca1f2de4661ed88a30c99a7a9449aa84174'],
      [1, '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'],
    ] as const)(
      'checks the contract as well as chain %i',
      (chainId, address) => {
        selectOrigin(chainId, address)
        renderBridgeButton({ usdcFundingProvider: 'bitpont' })
        expect(screen.queryByText(/Bitpont/)).not.toBeInTheDocument()
      }
    )
  })

  it.each([
    { ownerAddress: '0xdef' },
    { chainId: 8453 },
    { tokenAddress: '0x456' },
    { spenderAddress: '0x789' },
  ])('blocks both actions for an old allowance %p', (previous) => {
    const token = { addresses: { 1: '0x123' }, decimals: { 1: 6 } }
    ;(useValidations as jest.Mock).mockImplementation(
      jest.requireActual('@/hooks/useValidations').useValidations
    )
    ;(useBridgeState as jest.Mock).mockReturnValue({
      originToken: token,
      originChainId: 1,
      debouncedInputAmount: '1',
    })
    ;(useBridgeQuoteState as jest.Mock).mockReturnValue({
      bridgeQuote: { routerAddress: '0xabc' },
    })
    ;(useWalletState as jest.Mock).mockReturnValue({
      balances: [{ token, balance: 1000000n }],
      balanceRequest: { address: '0xabc', chainId: 1 },
      allowance: '1.0',
      allowanceRequest: {
        ownerAddress: '0xabc',
        chainId: 1,
        tokenAddress: '0x123',
        spenderAddress: '0xabc',
        ...previous,
      },
    })
    const handleApprove = jest.fn()
    const handleBridge = jest.fn()
    renderBridgeButton({ handleApprove, handleBridge })
    const button = screen.getByRole('button')
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(handleApprove).not.toHaveBeenCalled()
    expect(handleBridge).not.toHaveBeenCalled()
  })

  it('disables Approve & Sign when an ERC20 route cannot cover the native bridge fee', () => {
    ;(useNativeFeeValidation as jest.Mock).mockReturnValue({
      hasEnoughNativeBalanceForQuoteFee: false,
      nativeFeeValidationMessage:
        'Insufficient ETH balance to complete bridge transaction',
    })

    const { container } = renderBridgeButton()
    const button = screen.getByRole('button', { name: 'Approve & Sign' })

    expect(button).toBeDisabled()

    hoverTooltip(container)

    expect(
      screen.getByText(
        'Insufficient ETH balance to complete bridge transaction'
      )
    ).toBeInTheDocument()
  })

  it('disables Send when a native route cannot cover amount plus native bridge fee', () => {
    ;(useValidations as jest.Mock).mockReturnValue({
      hasEnoughBalance: true,
      isInputValid: true,
      isApproved: true,
      onSelectedChain: true,
    })
    ;(useNativeFeeValidation as jest.Mock).mockReturnValue({
      hasEnoughNativeBalanceForQuoteFee: false,
      nativeFeeValidationMessage:
        'Insufficient ETH balance to complete bridge transaction',
    })

    const { container } = renderBridgeButton()
    const button = screen.getByRole('button', { name: 'Send' })

    expect(button).toBeDisabled()

    hoverTooltip(container)

    expect(
      screen.getByText(
        'Insufficient ETH balance to complete bridge transaction'
      )
    ).toBeInTheDocument()
  })

  it('keeps the existing amount-balance tooltip ahead of the native-fee validation', () => {
    ;(useValidations as jest.Mock).mockReturnValue({
      hasEnoughBalance: false,
      isInputValid: true,
      isApproved: true,
      onSelectedChain: true,
    })
    ;(useNativeFeeValidation as jest.Mock).mockReturnValue({
      hasEnoughNativeBalanceForQuoteFee: false,
      nativeFeeValidationMessage:
        'Insufficient ETH balance to complete bridge transaction',
    })

    const { container } = renderBridgeButton()
    const button = screen.getByRole('button', { name: 'Send' })

    expect(button).toBeDisabled()

    hoverTooltip(container)

    expect(
      screen.getByText('Amount may not exceed available balance')
    ).toBeInTheDocument()
    expect(
      screen.queryByText(
        'Insufficient ETH balance to complete bridge transaction'
      )
    ).not.toBeInTheDocument()
  })
})
