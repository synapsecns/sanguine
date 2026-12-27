import { fetchAndStoreTokenBalances as fetchBalances } from './hooks'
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
