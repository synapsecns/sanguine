import { createSlice, PayloadAction } from '@reduxjs/toolkit'

import { fetchAndStoreTokenBalances, fetchAndStoreAllowance } from './hooks'
import { TokenBalance } from '@/utils/actions/fetchTokenBalances'

export enum FetchState {
  IDLE = 'idle',
  LOADING = 'loading',
  VALID = 'valid',
  INVALID = 'invalid',
}

export interface WalletState {
  balances: TokenBalance[]
  balanceRequest?: { requestId: string; address: string; chainId: number }
  balancesFetchStatus: FetchState
  balancesFetchError?: any
  allowance: string | null
  allowanceRequest?: {
    requestId: string
    ownerAddress: string
    chainId: number
    tokenAddress: string
    spenderAddress: string
  }
  allowancesFetchStatus: FetchState
  allowancesFetchError?: any
  isWalletPending: boolean
}

const initialState: WalletState = {
  balances: [],
  balancesFetchStatus: FetchState.IDLE,
  balancesFetchError: null,
  allowance: null,
  allowancesFetchStatus: FetchState.IDLE,
  allowancesFetchError: null,
  isWalletPending: false,
}

export const walletSlice = createSlice({
  name: 'wallet',
  initialState,
  reducers: {
    setIsWalletPending: (state, action: PayloadAction<boolean>) => {
      state.isWalletPending = action.payload
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchAndStoreTokenBalances.pending, (state, action) => {
        const { requestId, arg } = action.meta
        // A previous wallet or network may still have a balance call in flight.
        state.balanceRequest = {
          requestId,
          address: arg.address,
          chainId: arg.chainId,
        }
        state.balances = []
        state.balancesFetchStatus = FetchState.LOADING
        state.balancesFetchError = null
      })
      .addCase(fetchAndStoreTokenBalances.fulfilled, (state, action) => {
        if (state.balanceRequest?.requestId !== action.meta.requestId) return
        state.balances = action.payload
        state.balancesFetchStatus = FetchState.VALID
        state.balancesFetchError = null
      })
      .addCase(fetchAndStoreTokenBalances.rejected, (state, action) => {
        if (state.balanceRequest?.requestId !== action.meta.requestId) return
        state.balancesFetchError = action.payload
        state.balancesFetchStatus = FetchState.INVALID
      })
      .addCase(fetchAndStoreAllowance.pending, (state, action) => {
        const { requestId, arg } = action.meta
        state.allowanceRequest = {
          requestId,
          ownerAddress: arg.ownerAddress,
          chainId: arg.chainId,
          tokenAddress: arg.token?.addresses[arg.chainId],
          spenderAddress: arg.spenderAddress,
        }
        state.allowance = null
        state.allowancesFetchStatus = FetchState.LOADING
        state.allowancesFetchError = null
      })
      .addCase(fetchAndStoreAllowance.fulfilled, (state, action) => {
        if (state.allowanceRequest?.requestId !== action.meta.requestId) return
        // An RPC error can also arrive as an empty or unparseable result.
        if (
          typeof action.payload !== 'string' ||
          !/^\d+(?:\.\d+)?$/.test(action.payload)
        ) {
          state.allowance = null
          state.allowancesFetchStatus = FetchState.INVALID
          return
        }
        state.allowance = action.payload
        state.allowancesFetchStatus = FetchState.VALID
        state.allowancesFetchError = null
      })
      .addCase(fetchAndStoreAllowance.rejected, (state, action) => {
        if (state.allowanceRequest?.requestId !== action.meta.requestId) return
        state.allowance = null
        state.allowancesFetchError = action.payload
        state.allowancesFetchStatus = FetchState.INVALID
      })
  },
})

export const { setIsWalletPending } = walletSlice.actions

export default walletSlice.reducer
