import {
  fetchAndStoreAllowance as fetchAllowance,
  fetchAndStoreTokenBalances as fetchBalances,
} from './hooks'
import reducer, { FetchState } from './reducer'
import type { TokenBalance } from '@/utils/actions/fetchTokenBalances'

const wallet = {
  address: '0x1111111111111111111111111111111111111111',
  chainId: 1,
  tokens: [],
  signerOrProvider: null,
}

describe('wallet balance requests', () => {
  it.each([
    { ...wallet, address: '0x2222222222222222222222222222222222222222' },
    { ...wallet, chainId: 8453 },
    wallet,
  ])('keeps only the latest balance for %p', (current) => {
    const first = reducer(undefined, fetchBalances.pending('old', wallet))
    const pending = reducer(first, fetchBalances.pending('new', current))
    const lateBalance = fetchBalances.fulfilled([], 'old', wallet)
    expect(reducer(pending, lateBalance)).toBe(pending)

    const balances = [{ balance: 1000000n } as TokenBalance]
    const settled = reducer(
      pending,
      fetchBalances.fulfilled(balances, 'new', current)
    )
    expect(settled.balanceRequest).toEqual({
      requestId: 'new',
      address: current.address,
      chainId: current.chainId,
    })
    expect(settled.balances).toEqual(balances)
    expect(settled.balancesFetchStatus).toBe(FetchState.VALID)
    expect(reducer(settled, lateBalance)).toBe(settled)
    expect(reducer(settled, fetchBalances.rejected(null, 'old', wallet))).toBe(
      settled
    )
  })
})

describe('wallet allowance requests', () => {
  const request = {
    ownerAddress: wallet.address,
    spenderAddress: '0x2222222222222222222222222222222222222222',
    chainId: 1,
    token: {
      addresses: { 1: '0xaaa', 8453: '0xbbb' },
      decimals: { 1: 6, 8453: 6 },
      symbol: 'USDC',
      name: 'USD Coin',
      swapableType: 'token',
      color: '#fff',
      priorityRank: 1,
      routeSymbol: 'USDC',
      imgUrl: '',
    },
    provider: null,
  }

  it.each([
    ['owner', { ...request, ownerAddress: '0x333' }],
    ['chain', { ...request, chainId: 8453 }],
    [
      'token',
      { ...request, token: { ...request.token, addresses: { 1: '0xccc' } } },
    ],
    ['spender', { ...request, spenderAddress: '0x444' }],
    ['request ID', request],
  ] as const)('ignores stale responses after a change of %s', (_, next) => {
    const first = reducer(undefined, fetchAllowance.pending('old', request))
    const pending = reducer(first, fetchAllowance.pending('new', next))
    const late = fetchAllowance.fulfilled('10.0', 'old', request)
    expect(reducer(pending, late)).toBe(pending)

    const current = reducer(
      pending,
      fetchAllowance.fulfilled('0.0', 'new', next)
    )
    expect(current.allowance).toBe('0.0')
    expect(current.allowancesFetchStatus).toBe(FetchState.VALID)
    expect(reducer(current, late)).toBe(current)
    expect(
      reducer(current, fetchAllowance.rejected(null, 'old', request))
    ).toBe(current)
  })

  it.each([undefined, 'Error: RPC unavailable', '-1'])(
    'treats a failed read returned as %p as unknown',
    (result) => {
      const start = reducer(undefined, fetchAllowance.pending('read', request))
      const failed = reducer(
        start,
        fetchAllowance.fulfilled(result, 'read', request)
      )
      expect(failed.allowance).toBeNull()
      expect(failed.allowancesFetchStatus).toBe(FetchState.INVALID)
    }
  )

  it('clears the last allowance during a refresh and after a failed read', () => {
    const first = reducer(undefined, fetchAllowance.pending('one', request))
    const valid = reducer(
      first,
      fetchAllowance.fulfilled('10.0', 'one', request)
    )
    const pending = reducer(valid, fetchAllowance.pending('two', request))
    expect(pending.allowance).toBeNull()
    const failed = reducer(
      pending,
      fetchAllowance.rejected(null, 'two', request)
    )
    expect(failed.allowance).toBeNull()
    expect(failed.allowancesFetchStatus).toBe(FetchState.INVALID)
  })
})
